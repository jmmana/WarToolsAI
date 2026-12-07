using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class KvTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("kv.set", ToolRegistry.Sync(Set));
            map.Add("kv.get", ToolRegistry.Sync(Get));
            map.Add("kv.delete", ToolRegistry.Sync(Delete));
            map.Add("kv.list", ToolRegistry.Sync(List));
            map.Add("kv.incr", ToolRegistry.Sync(Incr));
            map.Add("kv.search", ToolRegistry.Sync(Search));
        }

        private static string Ns(Dictionary<string, JsonElement> input)
        {
            var ns = GetString(input, "namespace", "default");
            return string.IsNullOrEmpty(ns) ? "default" : ns;
        }

        private static object Set(ToolContext c)
        {
            var input = c.Input; var store = c.Store; var sessionId = c.SessionId; var ns = Ns(input);
            var key = GetString(input, "key");
            if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
            var ttl = GetDouble(input, "ttlSeconds");
            long? expMs = ttl.HasValue && ttl.Value > 0 ? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + (long)(ttl.Value * 1000) : null;
            object? val = input.TryGetValue("value", out var vEl) ? ElementToObject(vEl) : null;
            store.Set(sessionId, ns, key, new KvRecord
            {
                Value = val,
                UpdatedAt = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture),
                ExpiresAtMs = expMs
            });
            return new
            {
                key,
                @namespace = ns,
                expiresAt = expMs.HasValue ? DateTimeOffset.FromUnixTimeMilliseconds(expMs.Value).ToString("o", CultureInfo.InvariantCulture) : null,
                stored = true
            };
        }

        private static object Get(ToolContext c)
        {
            var input = c.Input; var ns = Ns(input);
            var key = GetString(input, "key");
            if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
            var rec = c.Store.Get(c.SessionId, ns, key);
            if (rec == null) return new { found = false, key, value = (object?)null, updatedAt = (string?)null };
            return new { found = true, key, value = rec.Value, updatedAt = rec.UpdatedAt };
        }

        private static object Delete(ToolContext c)
        {
            var input = c.Input; var ns = Ns(input);
            var key = GetString(input, "key");
            if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
            return new { deleted = c.Store.Delete(c.SessionId, ns, key), key };
        }

        private static object List(ToolContext c)
        {
            var input = c.Input; var ns = Ns(input);
            bool BadType(string name, JsonValueKind kind) =>
                input.TryGetValue(name, out var el) && el.ValueKind != JsonValueKind.Null && el.ValueKind != kind;
            if (BadType("limit", JsonValueKind.Number) || BadType("namespace", JsonValueKind.String) || BadType("prefix", JsonValueKind.String))
                throw new ToolExecutionException("INVALID_INPUT", "namespace and prefix must be strings and limit a number.");
            var prefix = GetString(input, "prefix");
            var limit = Math.Max(1, Math.Min((int)(GetDouble(input, "limit") ?? 100), 500));
            var keys = c.Store.List(c.SessionId, ns, prefix).Take(limit).ToList();
            return new { keys, count = keys.Count };
        }

        private static object Incr(ToolContext c)
        {
            var input = c.Input; var store = c.Store; var sessionId = c.SessionId; var ns = Ns(input);
            var key = GetString(input, "key");
            if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
            var delta = GetDouble(input, "delta") ?? 1;
            var existing = store.Get(sessionId, ns, key);
            var current = existing?.Value switch
            {
                long or int or double or float or decimal => Convert.ToDouble(existing.Value, CultureInfo.InvariantCulture),
                JsonElement { ValueKind: JsonValueKind.Number } je => je.GetDouble(),
                _ => 0d
            };
            var next = current + delta;
            object boxed = Math.Abs(next % 1) < 1e-9 ? (object)(long)next : next;
            store.Set(sessionId, ns, key, new KvRecord
            {
                Value = boxed,
                UpdatedAt = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture),
                ExpiresAtMs = existing?.ExpiresAtMs
            });
            return new { key, value = boxed };
        }

        private static object Search(ToolContext c)
        {
            var input = c.Input; var ns = Ns(input);
            bool BadType(string name, JsonValueKind kind) =>
                input.TryGetValue(name, out var el) && el.ValueKind != JsonValueKind.Null && el.ValueKind != kind;
            var query = GetString(input, "query");
            if (string.IsNullOrWhiteSpace(query) || BadType("query", JsonValueKind.String) || BadType("namespace", JsonValueKind.String) || BadType("limit", JsonValueKind.Number))
                throw new ToolExecutionException("INVALID_INPUT", "query is required (non-empty string); namespace must be a string and limit a number.");
            var limit = Math.Max(1, Math.Min((int)(GetDouble(input, "limit") ?? 10), 50));
            var terms = query.ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Distinct().ToList();
            var found = new List<(string Key, int Score, string Snippet)>();
            foreach (var key in c.Store.List(c.SessionId, ns, ""))
            {
                var rec = c.Store.Get(c.SessionId, ns, key);
                if (rec == null) continue;
                var text = rec.Value is string sv ? sv : JsonSerializer.Serialize(rec.Value, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
                var lowKey = key.ToLowerInvariant(); var lowText = text.ToLowerInvariant();
                int score = 0, first = -1; bool ok = true;
                foreach (var term in terms)
                {
                    var inKey = lowKey.Contains(term, StringComparison.Ordinal);
                    var at = lowText.IndexOf(term, StringComparison.Ordinal);
                    if (!inKey && at < 0) { ok = false; break; }
                    score += (inKey ? 2 : 0) + (at >= 0 ? 1 : 0);
                    if (at >= 0 && (first < 0 || at < first)) first = at;
                }
                if (!ok) continue;
                var start = Math.Max(0, first < 0 ? 0 : first - 30);
                var end = Math.Min(text.Length, start + 80);
                found.Add((key, score, (start > 0 ? "…" : "") + text.Substring(start, end - start) + (end < text.Length ? "…" : "")));
            }
            var matches = found.OrderByDescending(m => m.Score).ThenBy(m => m.Key, StringComparer.Ordinal).Take(limit)
                .Select(m => new { key = m.Key, score = m.Score, snippet = m.Snippet }).ToList();
            return new { matches, count = matches.Count };
        }
    }
}
