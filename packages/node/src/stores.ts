import fs from 'node:fs';
import path from 'node:path';
import type { CheckpointRecord, KvRecord, ScratchpadState, TraceEvent } from './types.js';

export interface KvStore {
  get(sessionId: string, namespace: string, key: string): KvRecord | null;
  set(sessionId: string, namespace: string, key: string, record: KvRecord): void;
  delete(sessionId: string, namespace: string, key: string): boolean;
  list(sessionId: string, namespace: string, prefix?: string): string[];
  listAllSessionKv(sessionId: string): Array<{ namespace: string; key: string; entry: KvRecord }>;
  replaceSessionKv(sessionId: string, entries: Array<{ namespace: string; key: string; entry: KvRecord }>): void;
  getScratchpad(sessionId: string): ScratchpadState;
  saveScratchpad(sessionId: string, state: ScratchpadState): void;
  saveCheckpoint(sessionId: string, checkpoint: CheckpointRecord): void;
  loadCheckpoint(sessionId: string, name: string): CheckpointRecord | null;
  listCheckpoints(sessionId: string): Array<{ name: string; timestamp: string }>;
  clearSession(sessionId: string): void;
}

interface PersistedFileSchema {
  kv: Record<string, Record<string, Record<string, KvRecord>>>;
  scratchpad: Record<string, ScratchpadState>;
  checkpoints: Record<string, Record<string, CheckpointRecord>>;
}

function emptyScratchpad(): ScratchpadState {
  return { goal: '', steps: [], notes: [] };
}

export class MemoryKvStore implements KvStore {
  private data: PersistedFileSchema = { kv: {}, scratchpad: {}, checkpoints: {} };

  get(sessionId: string, namespace: string, key: string): KvRecord | null {
    const rec = this.data.kv[sessionId]?.[namespace]?.[key];
    if (!rec) return null;
    if (rec.expiresAtMs !== null && rec.expiresAtMs <= Date.now()) {
      delete this.data.kv[sessionId][namespace][key];
      return null;
    }
    return rec;
  }

  set(sessionId: string, namespace: string, key: string, record: KvRecord): void {
    this.data.kv[sessionId] ??= {};
    this.data.kv[sessionId][namespace] ??= {};
    this.data.kv[sessionId][namespace][key] = record;
  }

  delete(sessionId: string, namespace: string, key: string): boolean {
    const ns = this.data.kv[sessionId]?.[namespace];
    if (!ns || !(key in ns)) return false;
    delete ns[key];
    return true;
  }

  list(sessionId: string, namespace: string, prefix = ''): string[] {
    const ns = this.data.kv[sessionId]?.[namespace];
    if (!ns) return [];
    const now = Date.now();
    const out: string[] = [];
    for (const [k, rec] of Object.entries(ns)) {
      if (rec.expiresAtMs !== null && rec.expiresAtMs <= now) {
        delete ns[k];
        continue;
      }
      if (!prefix || k.startsWith(prefix)) out.push(k);
    }
    return out;
  }

  listAllSessionKv(sessionId: string): Array<{ namespace: string; key: string; entry: KvRecord }> {
    const sess = this.data.kv[sessionId];
    if (!sess) return [];
    const now = Date.now();
    const out: Array<{ namespace: string; key: string; entry: KvRecord }> = [];
    for (const [namespace, ns] of Object.entries(sess)) {
      for (const [key, entry] of Object.entries(ns)) {
        if (entry.expiresAtMs !== null && entry.expiresAtMs <= now) {
          delete ns[key];
          continue;
        }
        out.push({ namespace, key, entry: { ...entry } });
      }
    }
    return out;
  }

  replaceSessionKv(sessionId: string, entries: Array<{ namespace: string; key: string; entry: KvRecord }>): void {
    this.data.kv[sessionId] = {};
    for (const item of entries) {
      this.set(sessionId, item.namespace, item.key, { ...item.entry });
    }
  }

  getScratchpad(sessionId: string): ScratchpadState {
    const sp = this.data.scratchpad[sessionId];
    if (!sp) return emptyScratchpad();
    return {
      goal: sp.goal,
      steps: sp.steps.map((s) => ({ ...s })),
      notes: sp.notes.map((n) => ({ ...n })),
    };
  }

  saveScratchpad(sessionId: string, state: ScratchpadState): void {
    this.data.scratchpad[sessionId] = {
      goal: state.goal,
      steps: state.steps.map((s) => ({ ...s })),
      notes: state.notes.map((n) => ({ ...n })),
    };
  }

  saveCheckpoint(sessionId: string, checkpoint: CheckpointRecord): void {
    this.data.checkpoints[sessionId] ??= {};
    this.data.checkpoints[sessionId][checkpoint.name] = checkpoint;
  }

  loadCheckpoint(sessionId: string, name: string): CheckpointRecord | null {
    return this.data.checkpoints[sessionId]?.[name] ?? null;
  }

  listCheckpoints(sessionId: string): Array<{ name: string; timestamp: string }> {
    const map = this.data.checkpoints[sessionId];
    if (!map) return [];
    return Object.values(map).map((c) => ({ name: c.name, timestamp: c.timestamp }));
  }

  clearSession(sessionId: string): void {
    delete this.data.kv[sessionId];
    delete this.data.scratchpad[sessionId];
    delete this.data.checkpoints[sessionId];
  }
}

export class JsonFileKvStore implements KvStore {
  private readonly filePath: string;
  private mem = new MemoryKvStore();

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    this.reload();
  }

  private reload(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as PersistedFileSchema;
      const fresh = new MemoryKvStore();
      if (raw.kv) {
        for (const [sid, namespaces] of Object.entries(raw.kv)) {
          const items: Array<{ namespace: string; key: string; entry: KvRecord }> = [];
          for (const [ns, keys] of Object.entries(namespaces)) {
            for (const [k, rec] of Object.entries(keys)) {
              items.push({ namespace: ns, key: k, entry: rec });
            }
          }
          fresh.replaceSessionKv(sid, items);
        }
      }
      if (raw.scratchpad) {
        for (const [sid, sp] of Object.entries(raw.scratchpad)) {
          fresh.saveScratchpad(sid, sp);
        }
      }
      if (raw.checkpoints) {
        for (const [sid, cps] of Object.entries(raw.checkpoints)) {
          for (const cp of Object.values(cps)) {
            fresh.saveCheckpoint(sid, cp);
          }
        }
      }
      this.mem = fresh;
    } catch {
      this.mem = new MemoryKvStore();
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    let existing: PersistedFileSchema = { kv: {}, scratchpad: {}, checkpoints: {} };
    if (fs.existsSync(this.filePath)) {
      try {
        existing = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as PersistedFileSchema;
      } catch {
        existing = { kv: {}, scratchpad: {}, checkpoints: {} };
      }
    }
    const internal = (this.mem as unknown as { data: PersistedFileSchema }).data;
    const merged: PersistedFileSchema = {
      kv: { ...existing.kv, ...internal.kv },
      scratchpad: { ...existing.scratchpad, ...internal.scratchpad },
      checkpoints: { ...existing.checkpoints, ...internal.checkpoints },
    };
    fs.writeFileSync(this.filePath, JSON.stringify(merged, null, 2), 'utf-8');
  }

  get(sessionId: string, namespace: string, key: string): KvRecord | null {
    const val = this.mem.get(sessionId, namespace, key);
    return val;
  }

  set(sessionId: string, namespace: string, key: string, record: KvRecord): void {
    this.mem.set(sessionId, namespace, key, record);
    this.persist();
  }

  delete(sessionId: string, namespace: string, key: string): boolean {
    const ok = this.mem.delete(sessionId, namespace, key);
    if (ok) this.persist();
    return ok;
  }

  list(sessionId: string, namespace: string, prefix?: string): string[] {
    return this.mem.list(sessionId, namespace, prefix);
  }

  listAllSessionKv(sessionId: string): Array<{ namespace: string; key: string; entry: KvRecord }> {
    return this.mem.listAllSessionKv(sessionId);
  }

  replaceSessionKv(sessionId: string, entries: Array<{ namespace: string; key: string; entry: KvRecord }>): void {
    this.mem.replaceSessionKv(sessionId, entries);
    this.persist();
  }

  getScratchpad(sessionId: string): ScratchpadState {
    return this.mem.getScratchpad(sessionId);
  }

  saveScratchpad(sessionId: string, state: ScratchpadState): void {
    this.mem.saveScratchpad(sessionId, state);
    this.persist();
  }

  saveCheckpoint(sessionId: string, checkpoint: CheckpointRecord): void {
    this.mem.saveCheckpoint(sessionId, checkpoint);
    this.persist();
  }

  loadCheckpoint(sessionId: string, name: string): CheckpointRecord | null {
    return this.mem.loadCheckpoint(sessionId, name);
  }

  listCheckpoints(sessionId: string): Array<{ name: string; timestamp: string }> {
    return this.mem.listCheckpoints(sessionId);
  }

  clearSession(sessionId: string): void {
    this.mem.clearSession(sessionId);
    this.persist();
  }
}

export interface TraceSink {
  record(sessionId: string, event: TraceEvent): number;
  export(sessionId: string): TraceEvent[];
  clear(sessionId: string): void;
}

export class MemoryTraceSink implements TraceSink {
  private events = new Map<string, TraceEvent[]>();

  record(sessionId: string, event: TraceEvent): number {
    const list = this.events.get(sessionId) ?? [];
    list.push(event);
    this.events.set(sessionId, list);
    return list.length;
  }

  export(sessionId: string): TraceEvent[] {
    return [...(this.events.get(sessionId) ?? [])];
  }

  clear(sessionId: string): void {
    this.events.delete(sessionId);
  }
}

export class FileTraceSink implements TraceSink {
  private readonly filePath: string;
  private readonly inner = new MemoryTraceSink();
  private readonly onEvent?: (sessionId: string, event: TraceEvent) => void;

  constructor(filePath: string, onEvent?: (sessionId: string, event: TraceEvent) => void) {
    this.filePath = path.resolve(filePath);
    this.onEvent = onEvent;
  }

  record(sessionId: string, event: TraceEvent): number {
    const count = this.inner.record(sessionId, event);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.appendFileSync(this.filePath, JSON.stringify({ sessionId, ...event }) + '\n', 'utf-8');
    if (this.onEvent) this.onEvent(sessionId, event);
    return count;
  }

  export(sessionId: string): TraceEvent[] {
    return this.inner.export(sessionId);
  }

  clear(sessionId: string): void {
    this.inner.clear(sessionId);
  }
}
