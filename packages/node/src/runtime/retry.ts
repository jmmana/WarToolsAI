import { randomUUID } from 'node:crypto';
import { argsHash } from '../lib/canonical.js';
import type { ToolDescriptor } from '../types.js';
import { MemoryPolicyStateStore, type PolicyStateStore } from './policy-store.js';
import { ToolExecutionError } from './errors.js';
import type { RuntimeOptions } from './pipeline.js';

export interface RetryOptions {
  /** Total attempts including the first one (1..10, default 3). */
  maxAttempts?: number;
  /** Delay before the 2nd attempt in ms (default 200); doubles on every retry. */
  baseDelayMs?: number;
  /** Cap for the exponential delay in ms (default 5000). */
  maxDelayMs?: number;
  /** 0..1: the delay is multiplied by (1 - jitter * random()). 0 = deterministic (default 0.5). */
  jitter?: number;
  /** Opt-in selectors: exact names, "domain.*" or "*". Nothing is retried unless listed. */
  tools?: string[];
  /** Also retry tools flagged sideEffects (default false). */
  allowSideEffects?: boolean;
  /** Host-only hooks, never from JSON. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export interface IdempotencyOptions {
  /** Cache TTL in ms (default 60000). */
  ttlMs?: number;
  /** Opt-in selectors: exact names, "domain.*" or "*". Nothing is cached unless listed. */
  tools?: string[];
  /** Also cache tools flagged sideEffects (default false). */
  allowSideEffects?: boolean;
}

function selectors(v: unknown, name: string): string[] {
  if (!Array.isArray(v) || v.length === 0 || v.some((s) => typeof s !== 'string' || !s)) {
    throw new Error(`Invalid ${name}.tools: must be a non-empty array of tool selectors`);
  }
  return v as string[];
}

function intIn(v: unknown, name: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`Invalid ${name}: must be an integer between ${min} and ${max}`);
  }
  return v;
}

function selects(sel: string[], allowSideEffects: boolean, d: ToolDescriptor): boolean {
  if (d.sideEffects === true && !allowSideEffects) return false;
  return sel.some((s) => s === '*' || s === d.name || (s.endsWith('.*') && s.slice(0, -2) === d.domain));
}

export function isTransient(err: unknown): boolean {
  return err instanceof ToolExecutionError && err.transient === true;
}

export class RetryPolicy {
  readonly maxAttempts: number = 1;
  private readonly base: number = 200;
  private readonly cap: number = 5000;
  private readonly jitter: number = 0.5;
  private readonly sel: string[] = [];
  private readonly side: boolean = false;
  private readonly sleepFn: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms));
  private readonly random: () => number = Math.random;
  readonly active: boolean = false;

  constructor(runtime: RuntimeOptions = {}) {
    const o = runtime.retry;
    if (!o) return;
    this.sel = selectors(o.tools, 'retry');
    this.maxAttempts = o.maxAttempts === undefined ? 3 : intIn(o.maxAttempts, 'retry.maxAttempts', 1, 10);
    this.base = o.baseDelayMs === undefined ? 200 : intIn(o.baseDelayMs, 'retry.baseDelayMs', 0, 600000);
    this.cap = o.maxDelayMs === undefined ? 5000 : intIn(o.maxDelayMs, 'retry.maxDelayMs', 0, 600000);
    if (o.jitter !== undefined && (typeof o.jitter !== 'number' || !(o.jitter >= 0 && o.jitter <= 1))) {
      throw new Error('Invalid retry.jitter: must be a number between 0 and 1');
    }
    this.jitter = o.jitter ?? 0.5;
    this.side = o.allowSideEffects === true;
    if (o.sleep) this.sleepFn = o.sleep;
    if (o.random) this.random = o.random;
    this.active = true;
  }

  applies(d: ToolDescriptor): boolean {
    return this.active && selects(this.sel, this.side, d);
  }

  /** Delay in ms after failed attempt n (1-based): floor(min(cap, base*2^(n-1)) * (1 - jitter*random())). */
  delayMs(attempt: number): number {
    const raw = Math.min(this.cap, this.base * 2 ** (attempt - 1));
    const r = this.jitter > 0 ? this.random() : 0;
    return Math.floor(raw * (1 - this.jitter * Math.min(1, Math.max(0, r))));
  }

  sleep(ms: number): Promise<void> {
    return ms > 0 ? this.sleepFn(ms) : Promise.resolve();
  }
}

/** Idempotency cache keyed by (session, tool, argsHash). Values live only in the PolicyStateStore (memory by default). */
export class IdempotencyCache {
  private readonly ttlMs: number = 60000;
  private readonly sel: string[] = [];
  private readonly side: boolean = false;
  private readonly store: PolicyStateStore;
  private readonly scope: string;
  readonly active: boolean = false;

  constructor(runtime: RuntimeOptions = {}, store?: PolicyStateStore, scope?: string) {
    this.store = store ?? runtime.policyStore ?? new MemoryPolicyStateStore(runtime.now ?? Date.now);
    this.scope = scope ?? runtime.policyScope ?? randomUUID();
    const o = runtime.idempotency;
    if (!o) return;
    this.sel = selectors(o.tools, 'idempotency');
    this.ttlMs = o.ttlMs === undefined ? 60000 : intIn(o.ttlMs, 'idempotency.ttlMs', 1, 86_400_000);
    this.side = o.allowSideEffects === true;
    this.active = true;
  }

  applies(d: ToolDescriptor): boolean {
    return this.active && selects(this.sel, this.side, d);
  }

  private key(tool: string, sessionId: string, input: Record<string, unknown>): string | undefined {
    try {
      return `cache:${sessionId}:${tool}:${argsHash(input)}`;
    } catch {
      return undefined;
    }
  }

  lookup(tool: string, sessionId: string, input: Record<string, unknown>): { data: unknown } | undefined {
    const k = this.key(tool, sessionId, input);
    if (!k) return undefined;
    const v = this.store.get(this.scope, k);
    return typeof v === 'string' ? { data: JSON.parse(v) } : undefined;
  }

  save(tool: string, sessionId: string, input: Record<string, unknown>, data: unknown): void {
    const k = this.key(tool, sessionId, input);
    if (!k) return;
    const s = JSON.stringify(data);
    if (s !== undefined) this.store.set(this.scope, k, s, this.ttlMs);
  }
}
