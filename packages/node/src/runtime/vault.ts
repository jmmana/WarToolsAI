import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ToolExecutionError } from './errors.js';

// Canonical placeholders only (no leading zeros): <SECRET_01> is not an alias of <SECRET_1>.
export const PLACEHOLDER_RE = /<SECRET_([1-9][0-9]{0,5})>/g;
export const PLACEHOLDER_PREFIX = '<SECRET_';

/** Calls whose result depends on (or mutates) the vault: never served from or saved to the idempotency cache. */
export function touchesVault(toolName: string, input: Record<string, unknown>): boolean {
  return (
    toolName === 'security.restore_secrets' ||
    toolName === 'security.vault_clear' ||
    (toolName === 'security.redact_secrets' && input.vault === true)
  );
}

interface Vault {
  id: string;
  expiresAt: number;
  byValue: Map<string, number>;
  byIndex: Map<number, string>;
}

export interface SecretVaultOptions {
  ttlMs?: number;
  maxEntries?: number;
  /** Max concurrent session vaults; past it the vault closest to expiry is evicted (default 1000). */
  maxSessions?: number;
  now?: () => number;
}

/**
 * In-memory, per-session secret vault with TTL (A7). Never serialized: toJSON / toString / inspect expose only a count.
 * It is not part of the KvStore, so snapshots, checkpoints and exported traces cannot contain it.
 */
export class SecretVault {
  private readonly vaults = new Map<string, Vault>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly maxSessions: number;
  private readonly now: () => number;

  constructor(options: SecretVaultOptions = {}) {
    this.ttlMs = options.ttlMs ?? 15 * 60_000;
    this.maxEntries = options.maxEntries ?? 1000;
    this.maxSessions = options.maxSessions ?? 1000;
    this.now = options.now ?? Date.now;
  }

  private live(sessionId: string): Vault | undefined {
    const v = this.vaults.get(sessionId);
    if (v && v.expiresAt <= this.now()) {
      this.vaults.delete(sessionId);
      return undefined;
    }
    return v;
  }

  /** Opens (or refreshes) the vault of a session and returns its id. */
  open(sessionId: string): string {
    let v = this.live(sessionId);
    if (!v) {
      // Expired vaults are dropped eagerly; past maxSessions the vault closest to expiry is evicted.
      for (const s of [...this.vaults.keys()]) this.live(s);
      while (this.vaults.size > 0 && this.vaults.size >= this.maxSessions) {
        let oldest: string | undefined;
        let at = Infinity;
        for (const [s, x] of this.vaults) if (x.expiresAt < at) [oldest, at] = [s, x.expiresAt];
        this.vaults.delete(oldest as string);
      }
      v = { id: randomBytes(16).toString('hex'), expiresAt: 0, byValue: new Map(), byIndex: new Map() };
      this.vaults.set(sessionId, v);
    }
    v.expiresAt = this.now() + this.ttlMs;
    return v.id;
  }

  /** Stores a value (deduplicated) and returns its `<SECRET_n>` placeholder. Call open() first. */
  add(sessionId: string, value: string): string {
    const v = this.live(sessionId);
    if (!v) throw new ToolExecutionError('INVALID_INPUT', 'Vault is not open.');
    let n = v.byValue.get(value);
    if (n === undefined) {
      if (v.byValue.size >= this.maxEntries) throw new ToolExecutionError('INVALID_INPUT', `Vault is full (${this.maxEntries} entries).`);
      n = v.byValue.size + 1;
      v.byValue.set(value, n);
      v.byIndex.set(n, value);
    }
    return `<SECRET_${n}>`;
  }

  /** Replaces known placeholders in one non-recursive pass. Unknown placeholders are left untouched. */
  restore(sessionId: string, vaultId: string | undefined, text: string): string {
    const v = this.live(sessionId);
    if (!v || (vaultId !== undefined && !SecretVault.sameId(v.id, vaultId))) {
      throw new ToolExecutionError('INVALID_INPUT', 'Unknown or expired vault.');
    }
    return text.replace(PLACEHOLDER_RE, (m, d: string) => v.byIndex.get(Number(d)) ?? m);
  }

  private static sameId(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }

  /** Values to mask in traces, longest first. */
  values(sessionId: string): string[] {
    const v = this.live(sessionId);
    return v ? [...v.byValue.keys()].sort((a, b) => b.length - a.length) : [];
  }

  /** Every live value of every session (traces are per session but a value must never be recorded anywhere). */
  allValues(): string[] {
    const out: string[] = [];
    for (const s of [...this.vaults.keys()]) out.push(...this.values(s));
    return out.sort((a, b) => b.length - a.length);
  }

  size(sessionId: string): number {
    return this.live(sessionId)?.byValue.size ?? 0;
  }

  clear(sessionId: string): number {
    const n = this.size(sessionId);
    this.vaults.delete(sessionId);
    return n;
  }

  private total(): number {
    let n = 0;
    for (const s of [...this.vaults.keys()]) n += this.size(s);
    return n;
  }

  toJSON(): string {
    return this.toString();
  }

  toString(): string {
    return `[SecretVault ${this.total()} entries]`;
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString();
  }
}
