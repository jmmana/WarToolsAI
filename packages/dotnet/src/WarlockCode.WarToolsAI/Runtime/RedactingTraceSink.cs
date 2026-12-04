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
        private readonly SecretVault? _vault;

        public RedactingTraceSink(ITraceSink inner) => _inner = inner;
        internal RedactingTraceSink(ITraceSink inner, SecretVault vault) { _inner = inner; _vault = vault; }

        private static bool IsScalar(object v) =>
            v.GetType().IsPrimitive || v is decimal || v is DateTime || v is DateTimeOffset || v is Guid || v is TimeSpan || v is Enum;

        /// <summary>Every string under a sensitive key (at any depth) is masked; everything else goes through the PatternEngine.
        /// Any metadata shape is accepted: JsonElement, any IDictionary, key/value sequences, lists and POCOs (via JSON).</summary>
        private static object? Scrub(object? v, int depth, bool sensitive, Func<string, string> mask)
        {
            switch (v)
            {
                case null: return null;
                case string s: return sensitive ? RedactedField : PatternEngine.RedactTruncating(mask(s));
                case JsonElement je: return Scrub(JsonInput.ElementToObject(je), depth, sensitive, mask);
            }
            if (IsScalar(v)) return v;
            if (depth >= MaxDepth) return "[REDACTED_DEPTH]";
            if (v is IDictionary d)
            {
                var o = new Dictionary<string, object?>(StringComparer.Ordinal);
                foreach (DictionaryEntry kv in d)
                {
                    var key = Convert.ToString(kv.Key, CultureInfo.InvariantCulture) ?? "";
                    o[PatternEngine.RedactTruncating(mask(key))] = Scrub(kv.Value, depth + 1, sensitive || SensitiveKey.IsMatch(key), mask);
                }
                return o;
            }
            if (v is IEnumerable<KeyValuePair<string, object?>> pairs)
            {
                var o = new Dictionary<string, object?>(StringComparer.Ordinal);
                foreach (var kv in pairs)
                    o[PatternEngine.RedactTruncating(mask(kv.Key ?? ""))] = Scrub(kv.Value, depth + 1, sensitive || SensitiveKey.IsMatch(kv.Key ?? ""), mask);
                return o;
            }
            if (v is IEnumerable e)
            {
                var l = new List<object?>();
                foreach (var x in e) l.Add(Scrub(x, depth + 1, sensitive, mask));
                return l;
            }
            // POCOs / anonymous objects: normalize through JSON so nothing reaches the sink unscrubbed.
            try
            {
                return Scrub(JsonInput.ElementToObject(JsonSerializer.SerializeToElement(v, v.GetType())), depth, sensitive, mask);
            }
            catch (Exception)
            {
                return "[REDACTED_UNSERIALIZABLE]";
            }
        }

        public int Record(string sessionId, TraceEvent traceEvent)
        {
            var values = _vault?.AllValues() ?? new List<string>();
            string Mask(string s)
            {
                foreach (var v in values) if (v.Length > 0 && s.Contains(v, StringComparison.Ordinal)) s = s.Replace(v, "[REDACTED_VAULT]", StringComparison.Ordinal);
                return s;
            }
            var safe = new TraceEvent
            {
                Timestamp = traceEvent.Timestamp,
                Level = traceEvent.Level,
                Step = (string)Scrub(traceEvent.Step, 0, false, Mask)!,
                Message = (string)Scrub(traceEvent.Message, 0, false, Mask)!,
                Metadata = Scrub(traceEvent.Metadata, 0, false, Mask),
            };
            return _inner.Record(sessionId, safe);
        }

        public List<TraceEvent> Export(string sessionId) => _inner.Export(sessionId);
        public void Clear(string sessionId) => _inner.Clear(sessionId);
    }
}
