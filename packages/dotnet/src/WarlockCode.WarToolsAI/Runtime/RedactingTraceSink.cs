using System;
using System.Collections;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI
{
    /// <summary>ITraceSink decorator: redacts secrets from step, message and metadata. Never alters event counts.</summary>
    public sealed class RedactingTraceSink : ITraceSink
    {
        private static readonly Regex SensitiveKey = new Regex(@"pass(?:word|wd)?|secret|token|api[_-]?key|authorization|private[_-]?key|credential",
            RegexOptions.IgnoreCase | RegexOptions.ECMAScript, TimeSpan.FromSeconds(2));
        private const int MaxDepth = 6;
        private readonly ITraceSink _inner;

        public RedactingTraceSink(ITraceSink inner) => _inner = inner;

        private static string ScrubString(string s) =>
            s.Length <= PatternEngine.MaxInputChars
                ? PatternEngine.RedactSecrets(s).Text
                : PatternEngine.RedactSecrets(s.Substring(0, PatternEngine.MaxInputChars)).Text + "[TRUNCATED]";

        private static object? Scrub(object? v, int depth)
        {
            if (v is string s) return ScrubString(s);
            if (v is null) return null;
            var isContainer = v is IDictionary || (v is IEnumerable && !(v is string));
            if (depth >= MaxDepth) return isContainer ? "[REDACTED_DEPTH]" : v;
            if (v is IDictionary<string, object?> d)
            {
                var o = new Dictionary<string, object?>();
                foreach (var kv in d) o[kv.Key] = kv.Value is string && SensitiveKey.IsMatch(kv.Key) ? "[REDACTED_FIELD]" : Scrub(kv.Value, depth + 1);
                return o;
            }
            if (v is IEnumerable e && !(v is IDictionary))
            {
                var l = new List<object?>();
                foreach (var x in e) l.Add(Scrub(x, depth + 1));
                return l;
            }
            return v;
        }

        public int Record(string sessionId, TraceEvent traceEvent)
        {
            var safe = new TraceEvent
            {
                Timestamp = traceEvent.Timestamp,
                Level = traceEvent.Level,
                Step = ScrubString(traceEvent.Step),
                Message = ScrubString(traceEvent.Message),
                Metadata = Scrub(traceEvent.Metadata, 0),
            };
            return _inner.Record(sessionId, safe);
        }

        public List<TraceEvent> Export(string sessionId) => _inner.Export(sessionId);
        public void Clear(string sessionId) => _inner.Clear(sessionId);
    }
}
