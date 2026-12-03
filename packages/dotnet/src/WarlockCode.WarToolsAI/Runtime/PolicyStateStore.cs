using System;
using System.Collections.Generic;
using System.Linq;

namespace WarlockCode.WarToolsAI
{
    /// <summary>Policy state (approvals, later budget/cache). Separate from IKvStore: never in snapshots/checkpoints/traces.</summary>
    public interface IPolicyStateStore
    {
        object? Get(string scope, string key);
        void Set(string scope, string key, object value, long? ttlMs = null);
        bool Delete(string scope, string key);
        /// <summary>Atomic get + delete.</summary>
        object? Take(string scope, string key);
    }

    public sealed class MemoryPolicyStateStore : IPolicyStateStore
    {
        private readonly Dictionary<(string, string), (object Value, long? ExpiresAtMs)> _map = new Dictionary<(string, string), (object, long?)>();
        private readonly object _lock = new object();
        private readonly Func<long> _now;

        public MemoryPolicyStateStore(Func<long>? now = null)
        {
            _now = now ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        }

        private object? GetLocked(string scope, string key)
        {
            if (!_map.TryGetValue((scope, key), out var e)) return null;
            if (e.ExpiresAtMs.HasValue && e.ExpiresAtMs.Value <= _now())
            {
                _map.Remove((scope, key));
                return null;
            }
            return e.Value;
        }

        public object? Get(string scope, string key)
        {
            lock (_lock) return GetLocked(scope, key);
        }

        public void Set(string scope, string key, object value, long? ttlMs = null)
        {
            lock (_lock)
            {
                var t = _now();
                foreach (var k in _map.Where(p => p.Value.ExpiresAtMs.HasValue && p.Value.ExpiresAtMs.Value <= t).Select(p => p.Key).ToList())
                    _map.Remove(k);
                _map[(scope, key)] = (value, ttlMs.HasValue && ttlMs.Value > 0 ? t + ttlMs.Value : (long?)null);
            }
        }

        public bool Delete(string scope, string key)
        {
            lock (_lock) return _map.Remove((scope, key));
        }

        public object? Take(string scope, string key)
        {
            lock (_lock)
            {
                var v = GetLocked(scope, key);
                if (v != null) _map.Remove((scope, key));
                return v;
            }
        }
    }
}
