/**
 * SQLite-backed KvStore using the built-in `node:sqlite` (Node >= 22.5, no native deps to compile).
 * Loaded lazily from the `@warlockcode/wartools-ai/sqlite` subpath so the core never touches it.
 * The schema (version 1) is shared with the Python and .NET SqliteKvStore.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { KvStore } from './stores.js';
import type { CheckpointRecord, KvRecord, ScratchpadState } from './types.js';

export const SQLITE_SCHEMA_VERSION = 1;

interface Stmt {
  run(...args: unknown[]): { changes: number | bigint };
  get(...args: unknown[]): Record<string, unknown> | undefined;
  all(...args: unknown[]): Array<Record<string, unknown>>;
}
interface Db {
  exec(sql: string): void;
  prepare(sql: string): Stmt;
  close(): void;
}

const DDL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (
  session_id TEXT NOT NULL, namespace TEXT NOT NULL, key TEXT NOT NULL,
  value_json TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at_ms INTEGER,
  PRIMARY KEY (session_id, namespace, key));
CREATE TABLE IF NOT EXISTS scratchpad (session_id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (
  session_id TEXT NOT NULL, name TEXT NOT NULL, timestamp TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (session_id, name));
`;

function loadDatabaseSync(): new (file: string) => Db {
  const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  let mod: { DatabaseSync?: new (file: string) => Db } | undefined;
  try {
    mod = getBuiltin?.('node:sqlite') as typeof mod;
  } catch {
    mod = undefined;
  }
  if (!mod?.DatabaseSync) {
    throw new Error(
      'SqliteKvStore requires Node >= 22.5 with the built-in node:sqlite module (on 22.5-22.12 start node with --experimental-sqlite).',
    );
  }
  return mod.DatabaseSync;
}

const ftsText = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));
const emptyScratchpad = (): ScratchpadState => ({ goal: '', steps: [], notes: [] });

export class SqliteKvStore implements KvStore {
  private readonly db: Db;
  /** False when SQLite was built without FTS5; callers then fall back to scan + BM25. */
  readonly ftsAvailable: boolean;

  constructor(filePath = ':memory:') {
    const Database = loadDatabaseSync();
    if (filePath !== ':memory:') {
      filePath = path.resolve(filePath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.db = new Database(filePath);
    this.db.exec('PRAGMA journal_mode=WAL');
    this.db.exec(DDL);
    const row = this.db.prepare("SELECT value FROM meta WHERE key='schema_version'").get();
    if (!row) {
      this.db.prepare("INSERT INTO meta(key,value) VALUES('schema_version', ?)").run(String(SQLITE_SCHEMA_VERSION));
    } else if (Number(row.value) > SQLITE_SCHEMA_VERSION) {
      this.db.close();
      throw new Error(`Unsupported SqliteKvStore schema version ${String(row.value)} (max ${SQLITE_SCHEMA_VERSION})`);
    }
    let fts = false;
    try {
      this.db.exec(
        'CREATE VIRTUAL TABLE IF NOT EXISTS kv_fts USING fts5(text, session_id UNINDEXED, namespace UNINDEXED, key UNINDEXED)',
      );
      fts = true;
    } catch {
      fts = false;
    }
    this.ftsAvailable = fts;
    this.purgeExpired();
  }

  private ftsDelete(sessionId: string, namespace?: string, key?: string): void {
    if (!this.ftsAvailable) return;
    let sql = 'DELETE FROM kv_fts WHERE session_id=?';
    const args: string[] = [sessionId];
    if (namespace !== undefined) {
      sql += ' AND namespace=?';
      args.push(namespace);
    }
    if (key !== undefined) {
      sql += ' AND key=?';
      args.push(key);
    }
    this.db.prepare(sql).run(...args);
  }

  private put(sessionId: string, namespace: string, key: string, record: KvRecord): void {
    this.db
      .prepare(
        'INSERT INTO kv(session_id,namespace,key,value_json,updated_at,expires_at_ms) VALUES(?,?,?,?,?,?) ' +
          'ON CONFLICT(session_id,namespace,key) DO UPDATE SET value_json=excluded.value_json, ' +
          'updated_at=excluded.updated_at, expires_at_ms=excluded.expires_at_ms',
      )
      .run(sessionId, namespace, key, JSON.stringify(record.value ?? null), record.updatedAt ?? '', record.expiresAtMs ?? null);
    if (this.ftsAvailable) {
      this.ftsDelete(sessionId, namespace, key);
      this.db
        .prepare('INSERT INTO kv_fts(text,session_id,namespace,key) VALUES(?,?,?,?)')
        .run(ftsText(record.value ?? null), sessionId, namespace, key);
    }
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private static toRecord(row: Record<string, unknown>): KvRecord {
    return {
      value: JSON.parse(String(row.value_json)),
      updatedAt: String(row.updated_at),
      expiresAtMs: row.expires_at_ms === null || row.expires_at_ms === undefined ? null : Number(row.expires_at_ms),
    };
  }

  /** Removes expired entries (also run on open and before list operations). Returns the number removed. */
  purgeExpired(): number {
    const now = Date.now();
    if (this.ftsAvailable) {
      this.db
        .prepare(
          'DELETE FROM kv_fts WHERE rowid IN (SELECT f.rowid FROM kv_fts f JOIN kv k ON k.session_id=f.session_id ' +
            'AND k.namespace=f.namespace AND k.key=f.key WHERE k.expires_at_ms IS NOT NULL AND k.expires_at_ms<=?)',
        )
        .run(now);
    }
    return Number(this.db.prepare('DELETE FROM kv WHERE expires_at_ms IS NOT NULL AND expires_at_ms<=?').run(now).changes);
  }

  /** Candidate keys via FTS5, or null if FTS5 is unavailable (caller scans). */
  ftsPrefilter(sessionId: string, namespace: string, query: string, limit = 50): string[] | null {
    if (!this.ftsAvailable) return null;
    const terms = query
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => `"${t.replace(/"/g, '""')}"`);
    if (terms.length === 0) return [];
    this.purgeExpired();
    return this.db
      .prepare('SELECT key FROM kv_fts WHERE kv_fts MATCH ? AND session_id=? AND namespace=? ORDER BY rank LIMIT ?')
      .all(terms.join(' OR '), sessionId, namespace, limit)
      .map((r) => String(r.key));
  }

  close(): void {
    this.db.close();
  }

  get(sessionId: string, namespace: string, key: string): KvRecord | null {
    const row = this.db
      .prepare('SELECT value_json,updated_at,expires_at_ms FROM kv WHERE session_id=? AND namespace=? AND key=?')
      .get(sessionId, namespace, key);
    if (!row) return null;
    const rec = SqliteKvStore.toRecord(row);
    if (rec.expiresAtMs !== null && rec.expiresAtMs <= Date.now()) {
      this.delete(sessionId, namespace, key);
      return null;
    }
    return rec;
  }

  set(sessionId: string, namespace: string, key: string, record: KvRecord): void {
    this.put(sessionId, namespace, key, record);
  }

  delete(sessionId: string, namespace: string, key: string): boolean {
    const n = Number(
      this.db.prepare('DELETE FROM kv WHERE session_id=? AND namespace=? AND key=?').run(sessionId, namespace, key).changes,
    );
    this.ftsDelete(sessionId, namespace, key);
    return n > 0;
  }

  list(sessionId: string, namespace: string, prefix = ''): string[] {
    this.purgeExpired();
    return this.db
      .prepare('SELECT key FROM kv WHERE session_id=? AND namespace=? ORDER BY rowid')
      .all(sessionId, namespace)
      .map((r) => String(r.key))
      .filter((k) => !prefix || k.startsWith(prefix));
  }

  listAllSessionKv(sessionId: string): Array<{ namespace: string; key: string; entry: KvRecord }> {
    this.purgeExpired();
    return this.db
      .prepare('SELECT namespace,key,value_json,updated_at,expires_at_ms FROM kv WHERE session_id=? ORDER BY rowid')
      .all(sessionId)
      .map((r) => ({ namespace: String(r.namespace), key: String(r.key), entry: SqliteKvStore.toRecord(r) }));
  }

  replaceSessionKv(sessionId: string, entries: Array<{ namespace: string; key: string; entry: KvRecord }>): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM kv WHERE session_id=?').run(sessionId);
      this.ftsDelete(sessionId);
      for (const item of entries) this.put(sessionId, item.namespace, item.key, item.entry);
    });
  }

  getScratchpad(sessionId: string): ScratchpadState {
    const row = this.db.prepare('SELECT state_json FROM scratchpad WHERE session_id=?').get(sessionId);
    return row ? (JSON.parse(String(row.state_json)) as ScratchpadState) : emptyScratchpad();
  }

  saveScratchpad(sessionId: string, state: ScratchpadState): void {
    this.db
      .prepare(
        'INSERT INTO scratchpad(session_id,state_json) VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET state_json=excluded.state_json',
      )
      .run(sessionId, JSON.stringify(state));
  }

  saveCheckpoint(sessionId: string, checkpoint: CheckpointRecord): void {
    this.db
      .prepare(
        'INSERT INTO checkpoints(session_id,name,timestamp,data_json) VALUES(?,?,?,?) ' +
          'ON CONFLICT(session_id,name) DO UPDATE SET timestamp=excluded.timestamp, data_json=excluded.data_json',
      )
      .run(sessionId, checkpoint.name, checkpoint.timestamp, JSON.stringify(checkpoint));
  }

  loadCheckpoint(sessionId: string, name: string): CheckpointRecord | null {
    const row = this.db.prepare('SELECT data_json FROM checkpoints WHERE session_id=? AND name=?').get(sessionId, name);
    return row ? (JSON.parse(String(row.data_json)) as CheckpointRecord) : null;
  }

  listCheckpoints(sessionId: string): Array<{ name: string; timestamp: string }> {
    return this.db
      .prepare('SELECT name,timestamp FROM checkpoints WHERE session_id=? ORDER BY rowid')
      .all(sessionId)
      .map((r) => ({ name: String(r.name), timestamp: String(r.timestamp) }));
  }

  clearSession(sessionId: string): void {
    this.tx(() => {
      for (const table of ['kv', 'scratchpad', 'checkpoints']) {
        this.db.prepare(`DELETE FROM ${table} WHERE session_id=?`).run(sessionId);
      }
      this.ftsDelete(sessionId);
    });
  }
}
