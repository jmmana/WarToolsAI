using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI
{
    /// <summary>runtime.retry: opt-in per tool; only transient errors are retried.</summary>
    public sealed class RetryOptions
    {
        /// <summary>Opt-in selectors: exact names, "domain.*" or "*".</summary>
        public List<string>? Tools { get; set; }
        /// <summary>Total attempts including the first (1..10, default 3).</summary>
        public int? MaxAttempts { get; set; }
        public int? BaseDelayMs { get; set; }
        public int? MaxDelayMs { get; set; }
        /// <summary>0..1; delay *= (1 - jitter * random()). Default 0.5.</summary>
        public double? Jitter { get; set; }
        public bool AllowSideEffects { get; set; }
        /// <summary>Host-only hooks.</summary>
        public Func<int, Task>? Sleep { get; set; }
        public Func<double>? Random { get; set; }
    }

    public sealed class IdempotencyOptions
    {
        public List<string>? Tools { get; set; }
        /// <summary>Default 60000.</summary>
        public long? TtlMs { get; set; }
        public bool AllowSideEffects { get; set; }
    }

    internal static class PolicySelect
    {
        public static List<string> Selectors(List<string>? v, string name)
        {
            if (v == null || v.Count == 0 || v.Any(string.IsNullOrEmpty))
                throw new ArgumentException($"Invalid {name}.tools: must be a non-empty array of tool selectors");
            return v;
        }

        public static int IntIn(long v, string name, int lo, int hi)
        {
            if (v < lo || v > hi) throw new ArgumentException($"Invalid {name}: must be an integer between {lo} and {hi}");
            return (int)v;
        }

        public static bool Selects(List<string> sel, bool allowSideEffects, ToolDescriptor d)
        {
            if (d.SideEffects && !allowSideEffects) return false;
            return sel.Any(s => s == "*" || s == d.Name || (s.EndsWith(".*", StringComparison.Ordinal) && s.Substring(0, s.Length - 2) == d.Domain));
        }
    }

    internal sealed class RetryPolicy
    {
        private readonly int _base = 200, _cap = 5000;
        private readonly double _jitter = 0.5;
        private readonly List<string> _sel = new List<string>();
        private readonly bool _side;
        private readonly Func<int, Task> _sleep = ms => Task.Delay(ms);
        private static readonly Random SharedRandom = new Random();
        private readonly Func<double> _random = () => { lock (SharedRandom) return SharedRandom.NextDouble(); };
        public bool Active { get; }
        public int MaxAttempts { get; } = 1;

        public RetryPolicy(RuntimeOptions? rt)
        {
            var o = rt?.Retry;
            if (o == null) return;
            _sel = PolicySelect.Selectors(o.Tools, "retry");
            MaxAttempts = o.MaxAttempts.HasValue ? PolicySelect.IntIn(o.MaxAttempts.Value, "retry.maxAttempts", 1, 10) : 3;
            _base = o.BaseDelayMs.HasValue ? PolicySelect.IntIn(o.BaseDelayMs.Value, "retry.baseDelayMs", 0, 600000) : 200;
            _cap = o.MaxDelayMs.HasValue ? PolicySelect.IntIn(o.MaxDelayMs.Value, "retry.maxDelayMs", 0, 600000) : 5000;
            if (o.Jitter.HasValue && !(o.Jitter.Value >= 0 && o.Jitter.Value <= 1)) throw new ArgumentException("Invalid retry.jitter: must be a number between 0 and 1");
            _jitter = o.Jitter ?? 0.5;
            _side = o.AllowSideEffects;
            if (o.Sleep != null) _sleep = o.Sleep;
            if (o.Random != null) _random = o.Random;
            Active = true;
        }

        public bool Applies(ToolDescriptor d) => Active && PolicySelect.Selects(_sel, _side, d);

        /// <summary>floor(min(cap, base*2^(n-1)) * (1 - jitter*random())), n = failed attempt (1-based).</summary>
        public int DelayMs(int attempt)
        {
            var raw = Math.Min((double)_cap, _base * Math.Pow(2, attempt - 1));
            var r = _jitter > 0 ? Math.Min(1.0, Math.Max(0.0, _random())) : 0.0;
            return (int)Math.Floor(raw * (1 - _jitter * r));
        }

        public Task SleepAsync(int ms) => ms > 0 ? _sleep(ms) : Task.CompletedTask;
    }

    /// <summary>Cache keyed by (session, tool, argsHash) in the policy store (memory by default); values are JSON strings.</summary>
    internal sealed class IdempotencyCache
    {
        private readonly IPolicyStateStore _store;
        private readonly string _scope;
        private readonly long _ttl = 60000;
        private readonly List<string> _sel = new List<string>();
        private readonly bool _side;
        public bool Active { get; }

        public IdempotencyCache(RuntimeOptions? rt)
        {
            var now = rt?.Now ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            _store = rt?.PolicyStore ?? new MemoryPolicyStateStore(now);
            _scope = rt?.PolicyScope ?? Guid.NewGuid().ToString();
            var o = rt?.Idempotency;
            if (o == null) return;
            _sel = PolicySelect.Selectors(o.Tools, "idempotency");
            if (o.TtlMs.HasValue)
            {
                if (o.TtlMs.Value < 1 || o.TtlMs.Value > 86_400_000) throw new ArgumentException("Invalid idempotency.ttlMs: must be an integer between 1 and 86400000");
                _ttl = o.TtlMs.Value;
            }
            _side = o.AllowSideEffects;
            Active = true;
        }

        public bool Applies(ToolDescriptor d) => Active && PolicySelect.Selects(_sel, _side, d);

        private static string? Key(string tool, string sessionId, Dictionary<string, JsonElement> input)
        {
            try { return $"cache:{sessionId}:{tool}:{CanonicalJson.ArgsHash(input)}"; }
            catch (Exception) { return null; }
        }

        public JsonElement? Lookup(string tool, string sessionId, Dictionary<string, JsonElement> input)
        {
            var k = Key(tool, sessionId, input);
            if (k == null) return null;
            if (_store.Get(_scope, k) is string s)
            {
                using var doc = JsonDocument.Parse(s);
                return doc.RootElement.Clone();
            }
            return null;
        }

        public void Save(string tool, string sessionId, Dictionary<string, JsonElement> input, object? data)
        {
            var k = Key(tool, sessionId, input);
            if (k != null) _store.Set(_scope, k, JsonSerializer.Serialize(data), _ttl);
        }
    }
}
