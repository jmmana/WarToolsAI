import { randomBytes, randomUUID } from 'node:crypto';
import { argsHash } from '../lib/canonical.js';
import { MemoryPolicyStateStore, type PolicyStateStore } from './policy-store.js';

const DEFAULT_TTL_MS = 300_000;
const GRACE_MS = 60_000;

/** Appended to the tool description in tools/list when the gate applies, so the model knows the retry protocol. */
export const APPROVAL_HINT =
  ' Requires host approval: the first call fails with APPROVAL_REQUIRED and returns meta.approvalId; once a human approves it out of band, repeat the call with identical arguments plus approvalId (single use).';

export const APPROVAL_ID_SCHEMA = {
  type: 'string',
  description:
    'Single-use id from meta.approvalId of an APPROVAL_REQUIRED response; only valid after host approval and only for identical arguments.',
} as const;

export function withApprovalIdSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const props = (schema.properties && typeof schema.properties === 'object' ? schema.properties : {}) as Record<string, unknown>;
  return { ...schema, properties: { ...props, approvalId: { ...APPROVAL_ID_SCHEMA } } };
}

export interface ApprovalRequest {
  approvalId: string;
  tool: string;
  argsHash: string;
  expiresAt: string;
}

export interface ApprovalOptions {
  mode?: 'required' | 'off';
  ttlMs?: number;
  onRequest?: (req: ApprovalRequest) => boolean | Promise<boolean>;
}

export interface RuntimeOptions {
  approval?: ApprovalOptions;
  policyStore?: PolicyStateStore;
  policyScope?: string;
  now?: () => number;
}

export interface GateSuccess {
  ok: true;
  input: Record<string, unknown>;
}
export interface GateFailure {
  ok: false;
  error: { code: string; message: string; recoverable: boolean };
  meta?: { approvalId?: string; approvalExpiresAt?: string };
}
export type GateResult = GateSuccess | GateFailure;

interface ApprovalRecord {
  tool: string;
  argsHash: string;
  sessionId: string;
  status: 'pending' | 'approved' | 'denied';
  expiresAtMs: number;
}

function fail(code: string, message: string, recoverable = true, meta?: GateFailure['meta']): GateFailure {
  return { ok: false, error: { code, message, recoverable }, ...(meta ? { meta } : {}) };
}

function withoutApprovalId(input: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...input };
  delete copy.approvalId;
  return copy;
}

export class ApprovalGate {
  private readonly mode: 'required' | 'off';
  private readonly ttlMs: number;
  private readonly onRequest?: ApprovalOptions['onRequest'];
  private readonly store: PolicyStateStore;
  private readonly scope: string;
  private readonly now: () => number;

  constructor(runtime: RuntimeOptions = {}) {
    const a = runtime.approval ?? {};
    const mode = a.mode ?? 'required';
    if (mode !== 'required' && mode !== 'off') throw new Error(`Invalid approval mode: ${String(mode)}`);
    this.mode = mode;
    this.ttlMs = typeof a.ttlMs === 'number' && a.ttlMs > 0 ? a.ttlMs : DEFAULT_TTL_MS;
    this.onRequest = a.onRequest;
    this.now = runtime.now ?? Date.now;
    this.store = runtime.policyStore ?? new MemoryPolicyStateStore(this.now);
    this.scope = runtime.policyScope ?? randomUUID();
  }

  /** True when calls to requiresApproval tools are gated. */
  get enabled(): boolean {
    return this.mode !== 'off';
  }

  private key(id: string): string {
    return `approval:${id}`;
  }

  private static iso(ms: number): string {
    return new Date(ms).toISOString();
  }

  async check(tool: string, input: Record<string, unknown>, sessionId: string, requires: boolean): Promise<GateResult> {
    if (!requires || this.mode === 'off') return { ok: true, input };
    let hash: string;
    try {
      hash = argsHash(input);
    } catch {
      return fail('INVALID_INPUT', 'Arguments cannot be canonicalized.', false);
    }
    const raw = input.approvalId;
    const id = typeof raw === 'string' && raw ? raw : '';

    if (id) {
      const rec = this.store.get(this.scope, this.key(id)) as ApprovalRecord | undefined;
      if (!rec || rec.sessionId !== sessionId) {
        return fail('APPROVAL_INVALID', 'Approval id is unknown or already used.', false);
      }
      if (this.now() >= rec.expiresAtMs) {
        this.store.delete(this.scope, this.key(id));
        return fail('APPROVAL_EXPIRED', 'Approval expired.', true);
      }
      if (rec.tool !== tool || rec.argsHash !== hash) {
        return fail('APPROVAL_MISMATCH', 'Approval does not match this tool call.', false);
      }
      if (rec.status === 'pending') {
        return fail('APPROVAL_PENDING', 'Approval is still pending.', true, {
          approvalId: id,
          approvalExpiresAt: ApprovalGate.iso(rec.expiresAtMs),
        });
      }
      if (rec.status === 'denied') {
        this.store.delete(this.scope, this.key(id));
        return fail('APPROVAL_DENIED', 'Approval was denied.', false);
      }
      const taken = this.store.take(this.scope, this.key(id));
      if (!taken) return fail('APPROVAL_INVALID', 'Approval id is unknown or already used.', false);
      return { ok: true, input: withoutApprovalId(input) };
    }

    const approvalId = 'apr_' + randomBytes(16).toString('hex');
    const expiresAtMs = this.now() + this.ttlMs;

    if (this.onRequest) {
      let allowed = false;
      try {
        allowed = (await this.onRequest({ approvalId, tool, argsHash: hash, expiresAt: ApprovalGate.iso(expiresAtMs) })) === true;
      } catch {
        allowed = false;
      }
      if (!allowed) return fail('APPROVAL_DENIED', 'Approval was denied.', false);
      return { ok: true, input: withoutApprovalId(input) };
    }

    const rec: ApprovalRecord = { tool, argsHash: hash, sessionId, status: 'pending', expiresAtMs };
    this.store.set(this.scope, this.key(approvalId), rec, this.ttlMs + GRACE_MS);
    return fail('APPROVAL_REQUIRED', 'This tool requires out-of-band approval before it can run.', true, {
      approvalId,
      approvalExpiresAt: ApprovalGate.iso(expiresAtMs),
    });
  }

  approve(id: string): boolean {
    return this.transition(id, 'approved');
  }

  deny(id: string): boolean {
    return this.transition(id, 'denied');
  }

  private transition(id: string, status: 'approved' | 'denied'): boolean {
    const key = this.key(id);
    const rec = this.store.get(this.scope, key) as ApprovalRecord | undefined;
    if (!rec || rec.status !== 'pending') return false;
    const t = this.now();
    if (t >= rec.expiresAtMs) return false;
    this.store.set(this.scope, key, { ...rec, status }, rec.expiresAtMs - t + GRACE_MS);
    return true;
  }
}
