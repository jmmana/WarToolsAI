using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI
{
    /// <summary>ITraceSink decorator: redacts secrets from step, message and metadata. Never alters event counts.</summary>
    public sealed class RedactingTraceSink : ITraceSink
    {
        private static readonly Regex SensitiveKey = new Regex(PatternEngine.Ci("pass|pwd|secret|token|api[_-]?key|authorization|private[_-]?key|credential|cookie"),
            RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));
        private const int MaxDepth = 6;
        private const string RedactedField = "[REDACTED_FIELD]";
        private readonly ITraceSink _inner;

        public RedactingTraceSink(ITraceSink inner) => _inner = inner;

        private static bool IsScalar(object v) =>
            v.GetType().IsPrimitive || v is decimal || v is DateTime || v is DateTimeOffset || v is Guid || v is TimeSpan || v is Enum;

        /// <summary>Every string under a sensitive key (at any depth) is masked; everything else goes through the PatternEngine.
        /// Any metadata shape is accepted: JsonElement, any IDictionary, key/value sequences, lists and POCOs (via JSON).</summary>
        private static object? Scrub(object? v, int depth, bool sensitive)
        {
            switch (v)
            {
                case null: return null;
                case string s: return sensitive ? RedactedField : PatternEngine.RedactTruncating(s);
                case JsonElement je: return Scrub(JsonInput.ElementToObject(je), depth, sensitive);
            }
            if (IsScalar(v)) return v;
            if (depth >= MaxDepth) return "[REDACTED_DEPTH]";
            if (v is IDictionary d)
            {
                var o = new Dictionary<string, object?>(StringComparer.Ordinal);
                foreach (DictionaryEntry kv in d)
                {
                    var key = Convert.ToString(kv.Key, CultureInfo.InvariantCulture) ?? "";
                    o[PatternEngine.RedactTruncating(key)] = Scrub(kv.Value, depth + 1, sensitive || SensitiveKey.IsMatch(key));
                }
                return o;
            }
            if (v is IEnumerable<KeyValuePair<string, object?>> pairs)
            {
                var o = new Dictionary<string, object?>(StringComparer.Ordinal);
                foreach (var kv in pairs)
                    o[PatternEngine.RedactTruncating(kv.Key ?? "")] = Scrub(kv.Value, depth + 1, sensitive || SensitiveKey.IsMatch(kv.Key ?? ""));
                return o;
            }
            if (v is IEnumerable e)
            {
                var l = new List<object?>();
                foreach (var x in e) l.Add(Scrub(x, depth + 1, sensitive));
                return l;
            }
            // POCOs / anonymous objects: normalize through JSON so nothing reaches the sink unscrubbed.
            try
            {
                return Scrub(JsonInput.ElementToObject(JsonSerializer.SerializeToElement(v, v.GetType())), depth, sensitive);
            }
            catch (Exception)
            {
                return "[REDACTED_UNSERIALIZABLE]";
            }
        }

        public int Record(string sessionId, TraceEvent traceEvent)
        {
            var safe = new TraceEvent
            {
                Timestamp = traceEvent.Timestamp,
                Level = traceEvent.Level,
                Step = (string)Scrub(traceEvent.Step, 0, false)!,
                Message = (string)Scrub(traceEvent.Message, 0, false)!,
                Metadata = Scrub(traceEvent.Metadata, 0, false),
            };
            return _inner.Record(sessionId, safe);
        }

        public List<TraceEvent> Export(string sessionId) => _inner.Export(sessionId);
        public void Clear(string sessionId) => _inner.Clear(sessionId);
    }
}
