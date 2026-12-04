"""SQLite-backed KvStore (stdlib ``sqlite3``, lazy import, no extra dependencies).

The on-disk schema (version 1) is shared with the Node and .NET SqliteKvStore
implementations, so one database file can be opened from any SDK.
"""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from .stores import KvStore, _empty_scratchpad

SCHEMA_VERSION = 1

_DDL = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (
  session_id TEXT NOT NULL, namespace TEXT NOT NULL, key TEXT NOT NULL,
  value_json TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at_ms INTEGER,
  PRIMARY KEY (session_id, namespace, key));
CREATE TABLE IF NOT EXISTS scratchpad (session_id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (
  session_id TEXT NOT NULL, name TEXT NOT NULL, timestamp TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (session_id, name));
"""


def _now_ms() -> int:
    return int(time.time() * 1000)


def _fts_text(value: Any) -> str:
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class SqliteKvStore(KvStore):
    """Persistent KvStore on SQLite with TTL expiry and an optional FTS5 index."""

    def __init__(self, file_path: str = ":memory:") -> None:
        import sqlite3  # lazy: the core never imports sqlite unless this store is used

        if file_path != ":memory:":
            p = Path(file_path).resolve()
            p.parent.mkdir(parents=True, exist_ok=True)
            file_path = str(p)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(file_path, check_same_thread=False, isolation_level=None)
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.executescript(_DDL)
        row = self._db.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
        if row is None:
            self._db.execute("INSERT INTO meta(key,value) VALUES('schema_version', ?)", (str(SCHEMA_VERSION),))
        elif int(row[0]) > SCHEMA_VERSION:
            self._db.close()
            raise RuntimeError(f"Unsupported SqliteKvStore schema version {row[0]} (max {SCHEMA_VERSION})")
        self.fts_available = False
        try:
            self._db.execute(
                "CREATE VIRTUAL TABLE IF NOT EXISTS kv_fts USING fts5("
                "text, session_id UNINDEXED, namespace UNINDEXED, key UNINDEXED)"
            )
            self.fts_available = True
        except sqlite3.OperationalError:
            self.fts_available = False  # FTS5 not compiled in: callers fall back to scan + BM25
        self.purge_expired()

    # ---- helpers -------------------------------------------------------
    def _fts_delete(self, session_id: str, namespace: Optional[str] = None, key: Optional[str] = None) -> None:
        if not self.fts_available:
            return
        sql, args = "DELETE FROM kv_fts WHERE session_id=?", [session_id]
        if namespace is not None:
            sql += " AND namespace=?"
            args.append(namespace)
        if key is not None:
            sql += " AND key=?"
            args.append(key)
        self._db.execute(sql, args)

    def _put(self, session_id: str, namespace: str, key: str, record: Dict[str, Any]) -> None:
        value = record.get("value")
        self._db.execute(
            "INSERT INTO kv(session_id,namespace,key,value_json,updated_at,expires_at_ms) VALUES(?,?,?,?,?,?) "
            "ON CONFLICT(session_id,namespace,key) DO UPDATE SET value_json=excluded.value_json, "
            "updated_at=excluded.updated_at, expires_at_ms=excluded.expires_at_ms",
            (session_id, namespace, key, json.dumps(value, ensure_ascii=False),
             record.get("updatedAt", ""), record.get("expiresAtMs")),
        )
        if self.fts_available:
            self._fts_delete(session_id, namespace, key)
            self._db.execute(
                "INSERT INTO kv_fts(text,session_id,namespace,key) VALUES(?,?,?,?)",
                (_fts_text(value), session_id, namespace, key),
            )

    @staticmethod
    def _to_record(row: Any) -> Dict[str, Any]:
        return {"value": json.loads(row[0]), "updatedAt": row[1], "expiresAtMs": row[2]}

    def purge_expired(self) -> int:
        with self._lock:
            now = _now_ms()
            if self.fts_available:
                self._db.execute(
                    "DELETE FROM kv_fts WHERE rowid IN (SELECT f.rowid FROM kv_fts f JOIN kv k "
                    "ON k.session_id=f.session_id AND k.namespace=f.namespace AND k.key=f.key "
                    "WHERE k.expires_at_ms IS NOT NULL AND k.expires_at_ms<=?)",
                    (now,),
                )
            return self._db.execute(
                "DELETE FROM kv WHERE expires_at_ms IS NOT NULL AND expires_at_ms<=?", (now,)
            ).rowcount

    def fts_prefilter(self, session_id: str, namespace: str, query: str, limit: int = 50) -> Optional[List[str]]:
        """Candidate keys matching ``query`` via FTS5, or None if FTS5 is unavailable (caller scans)."""
        if not self.fts_available:
            return None
        terms = ['"' + t.replace('"', '""') + '"' for t in query.split() if t]
        if not terms:
            return []
        with self._lock:
            self.purge_expired()
            rows = self._db.execute(
                "SELECT key FROM kv_fts WHERE kv_fts MATCH ? AND session_id=? AND namespace=? ORDER BY rank LIMIT ?",
                (" OR ".join(terms), session_id, namespace, limit),
            ).fetchall()
        return [r[0] for r in rows]

    def close(self) -> None:
        with self._lock:
            self._db.close()

    # ---- KvStore -------------------------------------------------------
    def get(self, session_id: str, namespace: str, key: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._db.execute(
                "SELECT value_json,updated_at,expires_at_ms FROM kv WHERE session_id=? AND namespace=? AND key=?",
                (session_id, namespace, key),
            ).fetchone()
            if row is None:
                return None
            if row[2] is not None and row[2] <= _now_ms():
                self.delete(session_id, namespace, key)
                return None
            return self._to_record(row)

    def set(self, session_id: str, namespace: str, key: str, record: Dict[str, Any]) -> None:
        with self._lock:
            self._put(session_id, namespace, key, record)

    def delete(self, session_id: str, namespace: str, key: str) -> bool:
        with self._lock:
            n = self._db.execute(
                "DELETE FROM kv WHERE session_id=? AND namespace=? AND key=?", (session_id, namespace, key)
            ).rowcount
            self._fts_delete(session_id, namespace, key)
            return n > 0

    def list(self, session_id: str, namespace: str, prefix: str = "") -> List[str]:
        with self._lock:
            self.purge_expired()
            rows = self._db.execute(
                "SELECT key FROM kv WHERE session_id=? AND namespace=? ORDER BY rowid", (session_id, namespace)
            ).fetchall()
        return [r[0] for r in rows if not prefix or r[0].startswith(prefix)]

    def list_all_session_kv(self, session_id: str) -> List[Dict[str, Any]]:
        with self._lock:
            self.purge_expired()
            rows = self._db.execute(
                "SELECT namespace,key,value_json,updated_at,expires_at_ms FROM kv WHERE session_id=? ORDER BY rowid",
                (session_id,),
            ).fetchall()
        return [{"namespace": r[0], "key": r[1], "entry": self._to_record(r[2:])} for r in rows]

    def replace_session_kv(self, session_id: str, entries: List[Dict[str, Any]]) -> None:
        with self._lock:
            self._db.execute("BEGIN")
            try:
                self._db.execute("DELETE FROM kv WHERE session_id=?", (session_id,))
                self._fts_delete(session_id)
                for item in entries:
                    self._put(session_id, item["namespace"], item["key"], item["entry"])
                self._db.execute("COMMIT")
            except BaseException:
                self._db.execute("ROLLBACK")
                raise

    def get_scratchpad(self, session_id: str) -> Dict[str, Any]:
        with self._lock:
            row = self._db.execute("SELECT state_json FROM scratchpad WHERE session_id=?", (session_id,)).fetchone()
        return json.loads(row[0]) if row else _empty_scratchpad()

    def save_scratchpad(self, session_id: str, state: Dict[str, Any]) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO scratchpad(session_id,state_json) VALUES(?,?) "
                "ON CONFLICT(session_id) DO UPDATE SET state_json=excluded.state_json",
                (session_id, json.dumps(state, ensure_ascii=False)),
            )

    def save_checkpoint(self, session_id: str, checkpoint: Dict[str, Any]) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO checkpoints(session_id,name,timestamp,data_json) VALUES(?,?,?,?) "
                "ON CONFLICT(session_id,name) DO UPDATE SET timestamp=excluded.timestamp, data_json=excluded.data_json",
                (session_id, checkpoint["name"], checkpoint["timestamp"], json.dumps(checkpoint, ensure_ascii=False)),
            )

    def load_checkpoint(self, session_id: str, name: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._db.execute(
                "SELECT data_json FROM checkpoints WHERE session_id=? AND name=?", (session_id, name)
            ).fetchone()
        return json.loads(row[0]) if row else None

    def list_checkpoints(self, session_id: str) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._db.execute(
                "SELECT name,timestamp FROM checkpoints WHERE session_id=? ORDER BY rowid", (session_id,)
            ).fetchall()
        return [{"name": r[0], "timestamp": r[1]} for r in rows]

    def clear_session(self, session_id: str) -> None:
        with self._lock:
            for table in ("kv", "scratchpad", "checkpoints"):
                self._db.execute(f"DELETE FROM {table} WHERE session_id=?", (session_id,))
            self._fts_delete(session_id)
