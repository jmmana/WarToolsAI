using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace WarlockCode.WarToolsAI.Sqlite
{
    /// <summary>
    /// SQLite-backed <see cref="IKvStore"/>. Schema (version 1) is shared with the Node and Python SqliteKvStore.
    /// </summary>
    public sealed class SqliteKvStore : IKvStore, IDisposable
    {
        public const int SchemaVersion = 1;

        private const string Ddl = @"
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (
  session_id TEXT NOT NULL, namespace TEXT NOT NULL, key TEXT NOT NULL,
  value_json TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at_ms INTEGER,
  PRIMARY KEY (session_id, namespace, key));
CREATE TABLE IF NOT EXISTS scratchpad (session_id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (
  session_id TEXT NOT NULL, name TEXT NOT NULL, timestamp TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (session_id, name));";

        private readonly SqliteConnection _db;
        private readonly object _lock = new object();

        /// <summary>False when SQLite was built without FTS5; callers then fall back to scan + BM25.</summary>
        public bool FtsAvailable { get; }

        public SqliteKvStore(string filePath = ":memory:")
        {
            if (filePath != ":memory:")
            {
                filePath = Path.GetFullPath(filePath);
                var dir = Path.GetDirectoryName(filePath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            }
            _db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = filePath, Pooling = false }.ToString());
            _db.Open();
            Exec("PRAGMA journal_mode=WAL");
            Exec(Ddl);
            var version = Scalar("SELECT value FROM meta WHERE key='schema_version'");
            if (version == null)
            {
                Exec("INSERT INTO meta(key,value) VALUES('schema_version', $v)", ("$v", SchemaVersion.ToString()));
            }
            else if (long.Parse(version) > SchemaVersion)
            {
                _db.Dispose();
                throw new InvalidOperationException("Unsupported SqliteKvStore schema version " + version + " (max " + SchemaVersion + ")");
            }
            try
            {
                Exec("CREATE VIRTUAL TABLE IF NOT EXISTS kv_fts USING fts5(text, session_id UNINDEXED, namespace UNINDEXED, key UNINDEXED)");
                FtsAvailable = true;
            }
            catch (SqliteException)
            {
                FtsAvailable = false;
            }
            PurgeExpired();
        }

        private static long NowMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        private static object Val(object? v) => v ?? DBNull.Value;

        private SqliteCommand Cmd(string sql, params (string, object?)[] args)
        {
            var cmd = _db.CreateCommand();
            cmd.CommandText = sql;
            foreach (var (name, value) in args) cmd.Parameters.AddWithValue(name, Val(value));
            return cmd;
        }

        private int Exec(string sql, params (string, object?)[] args)
        {
            using (var cmd = Cmd(sql, args)) return cmd.ExecuteNonQuery();
        }

        private string? Scalar(string sql, params (string, object?)[] args)
        {
            using (var cmd = Cmd(sql, args))
            {
                var o = cmd.ExecuteScalar();
                return o == null || o is DBNull ? null : Convert.ToString(o);
            }
        }

        private static string FtsText(object? value)
        {
            var json = JsonSerializer.Serialize(value);
            if (value is string s) return s;
            if (value is JsonElement { ValueKind: JsonValueKind.String } je) return je.GetString() ?? string.Empty;
            return json;
        }

        private void FtsDelete(string sessionId, string? ns = null, string? key = null)
        {
            if (!FtsAvailable) return;
            var sql = "DELETE FROM kv_fts WHERE session_id=$s";
            var args = new List<(string, object?)> { ("$s", sessionId) };
            if (ns != null) { sql += " AND namespace=$n"; args.Add(("$n", ns)); }
            if (key != null) { sql += " AND key=$k"; args.Add(("$k", key)); }
            Exec(sql, args.ToArray());
        }

        private void Put(string sessionId, string ns, string key, KvRecord record)
        {
            Exec(
                "INSERT INTO kv(session_id,namespace,key,value_json,updated_at,expires_at_ms) VALUES($s,$n,$k,$v,$u,$e) " +
                "ON CONFLICT(session_id,namespace,key) DO UPDATE SET value_json=excluded.value_json, " +
                "updated_at=excluded.updated_at, expires_at_ms=excluded.expires_at_ms",
                ("$s", sessionId), ("$n", ns), ("$k", key), ("$v", JsonSerializer.Serialize(record.Value)),
                ("$u", record.UpdatedAt ?? string.Empty), ("$e", record.ExpiresAtMs));
            if (FtsAvailable)
            {
                FtsDelete(sessionId, ns, key);
                Exec("INSERT INTO kv_fts(text,session_id,namespace,key) VALUES($t,$s,$n,$k)",
                    ("$t", FtsText(record.Value)), ("$s", sessionId), ("$n", ns), ("$k", key));
            }
        }

        private static KvRecord ReadRecord(SqliteDataReader r, int offset)
        {
            return new KvRecord
            {
                Value = JsonSerializer.Deserialize<object>(r.GetString(offset)),
                UpdatedAt = r.GetString(offset + 1),
                ExpiresAtMs = r.IsDBNull(offset + 2) ? (long?)null : r.GetInt64(offset + 2),
            };
        }

        private void InTransaction(Action action)
        {
            Exec("BEGIN");
            try
            {
                action();
                Exec("COMMIT");
            }
            catch
            {
                Exec("ROLLBACK");
                throw;
            }
        }

        /// <summary>Removes expired entries (also run on open and before list operations).</summary>
        public int PurgeExpired()
        {
            lock (_lock)
            {
                var now = NowMs();
                if (FtsAvailable)
                {
                    Exec("DELETE FROM kv_fts WHERE rowid IN (SELECT f.rowid FROM kv_fts f JOIN kv k ON k.session_id=f.session_id " +
                         "AND k.namespace=f.namespace AND k.key=f.key WHERE k.expires_at_ms IS NOT NULL AND k.expires_at_ms<=$n)", ("$n", now));
                }
                return Exec("DELETE FROM kv WHERE expires_at_ms IS NOT NULL AND expires_at_ms<=$n", ("$n", now));
            }
        }

        /// <summary>Candidate keys via FTS5, or null if FTS5 is unavailable (caller scans).</summary>
        public List<string>? FtsPrefilter(string sessionId, string ns, string query, int limit = 50)
        {
            if (!FtsAvailable) return null;
            var terms = new List<string>();
            foreach (var t in query.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
                terms.Add("\"" + t.Replace("\"", "\"\"") + "\"");
            var result = new List<string>();
            if (terms.Count == 0) return result;
            lock (_lock)
            {
                PurgeExpired();
                using (var cmd = Cmd("SELECT key FROM kv_fts WHERE kv_fts MATCH $q AND session_id=$s AND namespace=$n ORDER BY rank LIMIT $l",
                    ("$q", string.Join(" OR ", terms)), ("$s", sessionId), ("$n", ns), ("$l", (long)limit)))
                using (var r = cmd.ExecuteReader())
                {
                    while (r.Read()) result.Add(r.GetString(0));
                }
            }
            return result;
        }

        public KvRecord? Get(string sessionId, string ns, string key)
        {
            lock (_lock)
            {
                KvRecord? rec = null;
                using (var cmd = Cmd("SELECT value_json,updated_at,expires_at_ms FROM kv WHERE session_id=$s AND namespace=$n AND key=$k",
                    ("$s", sessionId), ("$n", ns), ("$k", key)))
                using (var r = cmd.ExecuteReader())
                {
                    if (r.Read()) rec = ReadRecord(r, 0);
                }
                if (rec == null) return null;
                if (rec.ExpiresAtMs.HasValue && rec.ExpiresAtMs.Value <= NowMs())
                {
                    Delete(sessionId, ns, key);
                    return null;
                }
                return rec;
            }
        }

        public void Set(string sessionId, string ns, string key, KvRecord record)
        {
            lock (_lock) Put(sessionId, ns, key, record);
        }

        public bool Delete(string sessionId, string ns, string key)
        {
            lock (_lock)
            {
                var n = Exec("DELETE FROM kv WHERE session_id=$s AND namespace=$n AND key=$k", ("$s", sessionId), ("$n", ns), ("$k", key));
                FtsDelete(sessionId, ns, key);
                return n > 0;
            }
        }

        public List<string> List(string sessionId, string ns, string prefix = "")
        {
            var keys = new List<string>();
            lock (_lock)
            {
                PurgeExpired();
                using (var cmd = Cmd("SELECT key FROM kv WHERE session_id=$s AND namespace=$n ORDER BY rowid", ("$s", sessionId), ("$n", ns)))
                using (var r = cmd.ExecuteReader())
                {
                    while (r.Read())
                    {
                        var k = r.GetString(0);
                        if (string.IsNullOrEmpty(prefix) || k.StartsWith(prefix, StringComparison.Ordinal)) keys.Add(k);
                    }
                }
            }
            return keys;
        }

        public List<SessionKvItem> ListAllSessionKv(string sessionId)
        {
            var items = new List<SessionKvItem>();
            lock (_lock)
            {
                PurgeExpired();
                using (var cmd = Cmd("SELECT value_json,updated_at,expires_at_ms,namespace,key FROM kv WHERE session_id=$s ORDER BY rowid", ("$s", sessionId)))
                using (var r = cmd.ExecuteReader())
                {
                    while (r.Read())
                        items.Add(new SessionKvItem { Namespace = r.GetString(3), Key = r.GetString(4), Entry = ReadRecord(r, 0) });
                }
            }
            return items;
        }

        public void ReplaceSessionKv(string sessionId, List<SessionKvItem> entries)
        {
            lock (_lock)
            {
                InTransaction(() =>
                {
                    Exec("DELETE FROM kv WHERE session_id=$s", ("$s", sessionId));
                    FtsDelete(sessionId);
                    foreach (var item in entries) Put(sessionId, item.Namespace, item.Key, item.Entry);
                });
            }
        }

        public ScratchpadState GetScratchpad(string sessionId)
        {
            lock (_lock)
            {
                var json = Scalar("SELECT state_json FROM scratchpad WHERE session_id=$s", ("$s", sessionId));
                return json == null ? new ScratchpadState() : JsonSerializer.Deserialize<ScratchpadState>(json) ?? new ScratchpadState();
            }
        }

        public void SaveScratchpad(string sessionId, ScratchpadState state)
        {
            lock (_lock)
                Exec("INSERT INTO scratchpad(session_id,state_json) VALUES($s,$j) ON CONFLICT(session_id) DO UPDATE SET state_json=excluded.state_json",
                    ("$s", sessionId), ("$j", JsonSerializer.Serialize(state)));
        }

        public void SaveCheckpoint(string sessionId, CheckpointRecord checkpoint)
        {
            lock (_lock)
                Exec("INSERT INTO checkpoints(session_id,name,timestamp,data_json) VALUES($s,$n,$t,$j) " +
                     "ON CONFLICT(session_id,name) DO UPDATE SET timestamp=excluded.timestamp, data_json=excluded.data_json",
                    ("$s", sessionId), ("$n", checkpoint.Name), ("$t", checkpoint.Timestamp), ("$j", JsonSerializer.Serialize(checkpoint)));
        }

        public CheckpointRecord? LoadCheckpoint(string sessionId, string name)
        {
            lock (_lock)
            {
                var json = Scalar("SELECT data_json FROM checkpoints WHERE session_id=$s AND name=$n", ("$s", sessionId), ("$n", name));
                return json == null ? null : JsonSerializer.Deserialize<CheckpointRecord>(json);
            }
        }

        public List<string> ListCheckpointNames(string sessionId)
        {
            var names = new List<string>();
            lock (_lock)
            {
                using (var cmd = Cmd("SELECT name FROM checkpoints WHERE session_id=$s ORDER BY rowid", ("$s", sessionId)))
                using (var r = cmd.ExecuteReader())
                {
                    while (r.Read()) names.Add(r.GetString(0));
                }
            }
            return names;
        }

        public void ClearSession(string sessionId)
        {
            lock (_lock)
            {
                InTransaction(() =>
                {
                    Exec("DELETE FROM kv WHERE session_id=$s", ("$s", sessionId));
                    Exec("DELETE FROM scratchpad WHERE session_id=$s", ("$s", sessionId));
                    Exec("DELETE FROM checkpoints WHERE session_id=$s", ("$s", sessionId));
                    FtsDelete(sessionId);
                });
            }
        }

        public void Dispose() => _db.Dispose();
    }
}
