/** Policy state (approvals, later budget/cache). Deliberately separate from KvStore: never in snapshots, checkpoints or traces. */
export interface PolicyStateStore {
  get(scope: string, key: string): unknown | undefined;
  set(scope: string, key: string, value: unknown, ttlMs?: number): void;
  delete(scope: string, key: string): boolean;
  /** Atomic get + delete. */
  take(scope: string, key: string): unknown | undefined;
}

export class MemoryPolicyStateStore implements PolicyStateStore {
  private readonly map = new Map<string, { value: unknown; expiresAtMs: number | null }>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private k(scope: string, key: string): string {
    return JSON.stringify([scope, key]);
  }

  private purge(): void {
    const t = this.now();
    for (const [k, e] of this.map) {
      if (e.expiresAtMs !== null && e.expiresAtMs <= t) this.map.delete(k);
    }
  }

  get(scope: string, key: string): unknown | undefined {
    const k = this.k(scope, key);
    const e = this.map.get(k);
    if (!e) return undefined;
    if (e.expiresAtMs !== null && e.expiresAtMs <= this.now()) {
      this.map.delete(k);
      return undefined;
    }
    return e.value;
  }

  set(scope: string, key: string, value: unknown, ttlMs?: number): void {
    this.purge();
    this.map.set(this.k(scope, key), {
      value,
      expiresAtMs: typeof ttlMs === 'number' && ttlMs > 0 ? this.now() + ttlMs : null,
    });
  }

  delete(scope: string, key: string): boolean {
    return this.map.delete(this.k(scope, key));
  }

  take(scope: string, key: string): unknown | undefined {
    const v = this.get(scope, key);
    if (v !== undefined) this.map.delete(this.k(scope, key));
    return v;
  }
}
