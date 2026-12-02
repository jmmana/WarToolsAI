using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace WarlockCode.WarToolsAI
{
    public sealed class KvRecord
    {
        [JsonPropertyName("value")]
        public object? Value { get; set; }

        [JsonPropertyName("updatedAt")]
        public string UpdatedAt { get; set; } = string.Empty;

        [JsonPropertyName("expiresAtMs")]
        public long? ExpiresAtMs { get; set; }
    }

    public sealed class ScratchpadStep
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;

        [JsonPropertyName("title")]
        public string Title { get; set; } = string.Empty;

        [JsonPropertyName("status")]
        public string Status { get; set; } = "pending";

        [JsonPropertyName("resultSummary")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? ResultSummary { get; set; }
    }

    public sealed class ScratchpadNote
    {
        [JsonPropertyName("noteId")]
        public string NoteId { get; set; } = string.Empty;

        [JsonPropertyName("tag")]
        public string Tag { get; set; } = "general";

        [JsonPropertyName("content")]
        public string Content { get; set; } = string.Empty;

        [JsonPropertyName("createdAt")]
        public string CreatedAt { get; set; } = string.Empty;
    }

    public sealed class ScratchpadState
    {
        [JsonPropertyName("goal")]
        public string Goal { get; set; } = string.Empty;

        [JsonPropertyName("steps")]
        public List<ScratchpadStep> Steps { get; set; } = new List<ScratchpadStep>();

        [JsonPropertyName("notes")]
        public List<ScratchpadNote> Notes { get; set; } = new List<ScratchpadNote>();
    }

    public sealed class SessionKvItem
    {
        [JsonPropertyName("namespace")]
        public string Namespace { get; set; } = "default";

        [JsonPropertyName("key")]
        public string Key { get; set; } = string.Empty;

        [JsonPropertyName("entry")]
        public KvRecord Entry { get; set; } = new KvRecord();
    }

    public sealed class CheckpointRecord
    {
        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("timestamp")]
        public string Timestamp { get; set; } = string.Empty;

        [JsonPropertyName("kv")]
        public List<SessionKvItem> Kv { get; set; } = new List<SessionKvItem>();

        [JsonPropertyName("scratchpad")]
        public ScratchpadState Scratchpad { get; set; } = new ScratchpadState();
    }

    public sealed class TraceEvent
    {
        [JsonPropertyName("timestamp")]
        public string Timestamp { get; set; } = string.Empty;

        [JsonPropertyName("level")]
        public string Level { get; set; } = "info";

        [JsonPropertyName("step")]
        public string Step { get; set; } = string.Empty;

        [JsonPropertyName("message")]
        public string Message { get; set; } = string.Empty;

        [JsonPropertyName("metadata")]
        public object? Metadata { get; set; }
    }

    public interface IKvStore
    {
        KvRecord? Get(string sessionId, string ns, string key);
        void Set(string sessionId, string ns, string key, KvRecord record);
        bool Delete(string sessionId, string ns, string key);
        List<string> List(string sessionId, string ns, string prefix = "");
        List<SessionKvItem> ListAllSessionKv(string sessionId);
        void ReplaceSessionKv(string sessionId, List<SessionKvItem> entries);
        ScratchpadState GetScratchpad(string sessionId);
        void SaveScratchpad(string sessionId, ScratchpadState state);
        void SaveCheckpoint(string sessionId, CheckpointRecord checkpoint);
        CheckpointRecord? LoadCheckpoint(string sessionId, string name);
        List<string> ListCheckpointNames(string sessionId);
        void ClearSession(string sessionId);
    }

    internal sealed class PersistedDataSchema
    {
        [JsonPropertyName("kv")]
        public Dictionary<string, Dictionary<string, Dictionary<string, KvRecord>>> Kv { get; set; } =
            new Dictionary<string, Dictionary<string, Dictionary<string, KvRecord>>>();

        [JsonPropertyName("scratchpad")]
        public Dictionary<string, ScratchpadState> Scratchpad { get; set; } =
            new Dictionary<string, ScratchpadState>();

        [JsonPropertyName("checkpoints")]
        public Dictionary<string, Dictionary<string, CheckpointRecord>> Checkpoints { get; set; } =
            new Dictionary<string, Dictionary<string, CheckpointRecord>>();
    }

    public sealed class MemoryKvStore : IKvStore
    {
        internal PersistedDataSchema Data = new PersistedDataSchema();

        private static long NowMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        public KvRecord? Get(string sessionId, string ns, string key)
        {
            if (!Data.Kv.TryGetValue(sessionId, out var sess)) return null;
            if (!sess.TryGetValue(ns, out var bucket)) return null;
            if (!bucket.TryGetValue(key, out var rec)) return null;
            if (rec.ExpiresAtMs.HasValue && rec.ExpiresAtMs.Value <= NowMs())
            {
                bucket.Remove(key);
                return null;
            }
            return rec;
        }

        public void Set(string sessionId, string ns, string key, KvRecord record)
        {
            if (!Data.Kv.TryGetValue(sessionId, out var sess))
            {
                sess = new Dictionary<string, Dictionary<string, KvRecord>>();
                Data.Kv[sessionId] = sess;
            }
            if (!sess.TryGetValue(ns, out var bucket))
            {
                bucket = new Dictionary<string, KvRecord>();
                sess[ns] = bucket;
            }
            bucket[key] = record;
        }

        public bool Delete(string sessionId, string ns, string key)
        {
            if (!Data.Kv.TryGetValue(sessionId, out var sess)) return false;
            if (!sess.TryGetValue(ns, out var bucket)) return false;
            return bucket.Remove(key);
        }

        public List<string> List(string sessionId, string ns, string prefix = "")
        {
            var result = new List<string>();
            if (!Data.Kv.TryGetValue(sessionId, out var sess)) return result;
            if (!sess.TryGetValue(ns, out var bucket)) return result;
            var now = NowMs();
            foreach (var key in bucket.Keys.ToList())
            {
                var rec = bucket[key];
                if (rec.ExpiresAtMs.HasValue && rec.ExpiresAtMs.Value <= now)
                {
                    bucket.Remove(key);
                    continue;
                }
                if (string.IsNullOrEmpty(prefix) || key.StartsWith(prefix, StringComparison.Ordinal))
                {
                    result.Add(key);
                }
            }
            return result;
        }

        public List<SessionKvItem> ListAllSessionKv(string sessionId)
        {
            var result = new List<SessionKvItem>();
            if (!Data.Kv.TryGetValue(sessionId, out var sess)) return result;
            var now = NowMs();
            foreach (var nsPair in sess)
            {
                foreach (var key in nsPair.Value.Keys.ToList())
                {
                    var rec = nsPair.Value[key];
                    if (rec.ExpiresAtMs.HasValue && rec.ExpiresAtMs.Value <= now)
                    {
                        nsPair.Value.Remove(key);
                        continue;
                    }
                    result.Add(new SessionKvItem
                    {
                        Namespace = nsPair.Key,
                        Key = key,
                        Entry = new KvRecord
                        {
                            Value = rec.Value,
                            UpdatedAt = rec.UpdatedAt,
                            ExpiresAtMs = rec.ExpiresAtMs
                        }
                    });
                }
            }
            return result;
        }

        public void ReplaceSessionKv(string sessionId, List<SessionKvItem> entries)
        {
            Data.Kv[sessionId] = new Dictionary<string, Dictionary<string, KvRecord>>();
            foreach (var item in entries)
            {
                Set(sessionId, item.Namespace, item.Key, new KvRecord
                {
                    Value = item.Entry.Value,
                    UpdatedAt = item.Entry.UpdatedAt,
                    ExpiresAtMs = item.Entry.ExpiresAtMs
                });
            }
        }

        public ScratchpadState GetScratchpad(string sessionId)
        {
            if (!Data.Scratchpad.TryGetValue(sessionId, out var sp)) return new ScratchpadState();
            return new ScratchpadState
            {
                Goal = sp.Goal,
                Steps = sp.Steps.Select(s => new ScratchpadStep { Id = s.Id, Title = s.Title, Status = s.Status, ResultSummary = s.ResultSummary }).ToList(),
                Notes = sp.Notes.Select(n => new ScratchpadNote { NoteId = n.NoteId, Tag = n.Tag, Content = n.Content, CreatedAt = n.CreatedAt }).ToList()
            };
        }

        public void SaveScratchpad(string sessionId, ScratchpadState state)
        {
            Data.Scratchpad[sessionId] = new ScratchpadState
            {
                Goal = state.Goal,
                Steps = state.Steps.Select(s => new ScratchpadStep { Id = s.Id, Title = s.Title, Status = s.Status, ResultSummary = s.ResultSummary }).ToList(),
                Notes = state.Notes.Select(n => new ScratchpadNote { NoteId = n.NoteId, Tag = n.Tag, Content = n.Content, CreatedAt = n.CreatedAt }).ToList()
            };
        }

        public void SaveCheckpoint(string sessionId, CheckpointRecord checkpoint)
        {
            if (!Data.Checkpoints.TryGetValue(sessionId, out var map))
            {
                map = new Dictionary<string, CheckpointRecord>();
                Data.Checkpoints[sessionId] = map;
            }
            map[checkpoint.Name] = checkpoint;
        }

        public CheckpointRecord? LoadCheckpoint(string sessionId, string name)
        {
            if (!Data.Checkpoints.TryGetValue(sessionId, out var map)) return null;
            return map.TryGetValue(name, out var cp) ? cp : null;
        }

        public List<string> ListCheckpointNames(string sessionId)
        {
            if (!Data.Checkpoints.TryGetValue(sessionId, out var map)) return new List<string>();
            return map.Values.Select(c => c.Name).ToList();
        }

        public void ClearSession(string sessionId)
        {
            Data.Kv.Remove(sessionId);
            Data.Scratchpad.Remove(sessionId);
            Data.Checkpoints.Remove(sessionId);
        }
    }

    public sealed class JsonFileKvStore : IKvStore
    {
        private readonly string _filePath;
        private MemoryKvStore _mem = new MemoryKvStore();

        public JsonFileKvStore(string filePath)
        {
            _filePath = Path.GetFullPath(filePath);
            Reload();
        }

        private void Reload()
        {
            if (!File.Exists(_filePath)) return;
            try
            {
                var json = File.ReadAllText(_filePath, Encoding.UTF8);
                var loaded = JsonSerializer.Deserialize<PersistedDataSchema>(json);
                if (loaded != null) _mem.Data = loaded;
            }
            catch
            {
                _mem = new MemoryKvStore();
            }
        }

        private void Persist()
        {
            var dir = Path.GetDirectoryName(_filePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var json = JsonSerializer.Serialize(_mem.Data, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(_filePath, json, Encoding.UTF8);
        }

        public KvRecord? Get(string sessionId, string ns, string key) => _mem.Get(sessionId, ns, key);

        public void Set(string sessionId, string ns, string key, KvRecord record)
        {
            _mem.Set(sessionId, ns, key, record);
            Persist();
        }

        public bool Delete(string sessionId, string ns, string key)
        {
            var ok = _mem.Delete(sessionId, ns, key);
            if (ok) Persist();
            return ok;
        }

        public List<string> List(string sessionId, string ns, string prefix = "") => _mem.List(sessionId, ns, prefix);
        public List<SessionKvItem> ListAllSessionKv(string sessionId) => _mem.ListAllSessionKv(sessionId);

        public void ReplaceSessionKv(string sessionId, List<SessionKvItem> entries)
        {
            _mem.ReplaceSessionKv(sessionId, entries);
            Persist();
        }

        public ScratchpadState GetScratchpad(string sessionId) => _mem.GetScratchpad(sessionId);

        public void SaveScratchpad(string sessionId, ScratchpadState state)
        {
            _mem.SaveScratchpad(sessionId, state);
            Persist();
        }

        public void SaveCheckpoint(string sessionId, CheckpointRecord checkpoint)
        {
            _mem.SaveCheckpoint(sessionId, checkpoint);
            Persist();
        }

        public CheckpointRecord? LoadCheckpoint(string sessionId, string name) => _mem.LoadCheckpoint(sessionId, name);
        public List<string> ListCheckpointNames(string sessionId) => _mem.ListCheckpointNames(sessionId);

        public void ClearSession(string sessionId)
        {
            _mem.ClearSession(sessionId);
            Persist();
        }
    }

    public interface ITraceSink
    {
        int Record(string sessionId, TraceEvent traceEvent);
        List<TraceEvent> Export(string sessionId);
        void Clear(string sessionId);
    }

    public sealed class MemoryTraceSink : ITraceSink
    {
        private readonly Dictionary<string, List<TraceEvent>> _events = new Dictionary<string, List<TraceEvent>>();

        public int Record(string sessionId, TraceEvent traceEvent)
        {
            if (!_events.TryGetValue(sessionId, out var list))
            {
                list = new List<TraceEvent>();
                _events[sessionId] = list;
            }
            list.Add(traceEvent);
            return list.Count;
        }

        public List<TraceEvent> Export(string sessionId) =>
            _events.TryGetValue(sessionId, out var list) ? new List<TraceEvent>(list) : new List<TraceEvent>();

        public void Clear(string sessionId) => _events.Remove(sessionId);
    }

    public sealed class FileTraceSink : ITraceSink
    {
        private readonly string _filePath;
        private readonly MemoryTraceSink _inner = new MemoryTraceSink();

        public FileTraceSink(string filePath)
        {
            _filePath = Path.GetFullPath(filePath);
        }

        public int Record(string sessionId, TraceEvent traceEvent)
        {
            var count = _inner.Record(sessionId, traceEvent);
            var dir = Path.GetDirectoryName(_filePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var line = JsonSerializer.Serialize(new { sessionId, traceEvent.Timestamp, traceEvent.Level, traceEvent.Step, traceEvent.Message, traceEvent.Metadata });
            File.AppendAllText(_filePath, line + Environment.NewLine, Encoding.UTF8);
            return count;
        }

        public List<TraceEvent> Export(string sessionId) => _inner.Export(sessionId);
        public void Clear(string sessionId) => _inner.Clear(sessionId);
    }
}
