using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI
{
    /// <summary>
    /// In-memory, per-session secret vault with TTL (A7). Never serialized: ToString exposes only a count.
    /// It is not part of the KvStore, so snapshots, checkpoints and exported traces cannot contain it.
    /// </summary>
    public sealed class SecretVault
    {
        internal const string PlaceholderPrefix = "<SECRET_";
        // Canonical placeholders only (no leading zeros): <SECRET_01> is not an alias of <SECRET_1>.
        private static readonly Regex PlaceholderRe = new Regex("<SECRET_([1-9][0-9]{0,5})>", RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

        /// <summary>Calls whose result depends on (or mutates) the vault: never served from or saved to the idempotency cache.</summary>
        internal static bool TouchesVault(string toolName, IReadOnlyDictionary<string, JsonElement> input) =>
            toolName == "security.restore_secrets" || toolName == "security.vault_clear" ||
            (toolName == "security.redact_secrets" && input.TryGetValue("vault", out var v) && v.ValueKind == JsonValueKind.True);

        private sealed class Vault
        {
            public string Id = "";
            public DateTime ExpiresAt;
            public readonly Dictionary<string, int> ByValue = new Dictionary<string, int>(StringComparer.Ordinal);
            public readonly Dictionary<int, string> ByIndex = new Dictionary<int, string>();
        }

        private readonly object _lock = new object();
        private readonly Dictionary<string, Vault> _vaults = new Dictionary<string, Vault>(StringComparer.Ordinal);
        private readonly TimeSpan _ttl;
        private readonly int _maxEntries;
        private readonly int _maxSessions;
        private readonly Func<DateTime> _now;

        /// <param name="maxSessions">Max concurrent session vaults; past it the vault closest to expiry is evicted.</param>
        public SecretVault(TimeSpan? ttl = null, int maxEntries = 1000, Func<DateTime>? now = null, int maxSessions = 1000)
        {
            _ttl = ttl ?? TimeSpan.FromMinutes(15);
            _maxEntries = maxEntries;
            _maxSessions = maxSessions;
            _now = now ?? (() => DateTime.UtcNow);
        }

        private Vault? Live(string sessionId)
        {
            if (_vaults.TryGetValue(sessionId, out var v))
            {
                if (v.ExpiresAt <= _now()) { _vaults.Remove(sessionId); return null; }
                return v;
            }
            return null;
        }

        internal string Open(string sessionId)
        {
            lock (_lock)
            {
                var v = Live(sessionId);
                if (v == null)
                {
                    // Expired vaults are dropped eagerly; past maxSessions the vault closest to expiry is evicted.
                    foreach (var s in _vaults.Keys.ToList()) Live(s);
                    while (_vaults.Count > 0 && _vaults.Count >= _maxSessions)
                        _vaults.Remove(_vaults.OrderBy(kv => kv.Value.ExpiresAt).First().Key);
                    var b = new byte[16];
                    using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(b);
                    v = new Vault { Id = string.Concat(b.Select(x => x.ToString("x2", System.Globalization.CultureInfo.InvariantCulture))) };
                    _vaults[sessionId] = v;
                }
                v.ExpiresAt = _now() + _ttl;
                return v.Id;
            }
        }

        internal string Add(string sessionId, string value)
        {
            lock (_lock)
            {
                var v = Live(sessionId) ?? throw new ToolExecutionException("INVALID_INPUT", "Vault is not open.");
                if (!v.ByValue.TryGetValue(value, out var n))
                {
                    if (v.ByValue.Count >= _maxEntries) throw new ToolExecutionException("INVALID_INPUT", $"Vault is full ({_maxEntries} entries).");
                    n = v.ByValue.Count + 1;
                    v.ByValue[value] = n;
                    v.ByIndex[n] = value;
                }
                return "<SECRET_" + n.ToString(System.Globalization.CultureInfo.InvariantCulture) + ">";
            }
        }

        // Vault ids have a fixed, public length, so only the content comparison needs to be constant time.
        private static bool FixedTimeEquals(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            var diff = 0;
            for (var i = 0; i < a.Length; i++) diff |= a[i] ^ b[i];
            return diff == 0;
        }

        internal string Restore(string sessionId, string? vaultId, string text)
        {
            lock (_lock)
            {
                var v = Live(sessionId);
                if (v == null || (vaultId != null && !FixedTimeEquals(Encoding.UTF8.GetBytes(v.Id), Encoding.UTF8.GetBytes(vaultId))))
                    throw new ToolExecutionException("INVALID_INPUT", "Unknown or expired vault.");
                return PlaceholderRe.Replace(text, m =>
                    int.TryParse(m.Groups[1].Value, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var n) && v.ByIndex.TryGetValue(n, out var val) ? val : m.Value);
            }
        }

        /// <summary>Every live value of every session, longest first (traces must never record any of them).</summary>
        internal List<string> AllValues()
        {
            lock (_lock)
            {
                var all = new List<string>();
                foreach (var s in _vaults.Keys.ToList()) { var v = Live(s); if (v != null) all.AddRange(v.ByValue.Keys); }
                return all.OrderByDescending(x => x.Length).ToList();
            }
        }

        internal int Clear(string sessionId)
        {
            lock (_lock)
            {
                var v = Live(sessionId);
                _vaults.Remove(sessionId);
                return v?.ByValue.Count ?? 0;
            }
        }

        public override string ToString()
        {
            lock (_lock)
            {
                var n = 0;
                foreach (var s in _vaults.Keys.ToList()) n += Live(s)?.ByValue.Count ?? 0;
                return "[SecretVault " + n.ToString(System.Globalization.CultureInfo.InvariantCulture) + " entries]";
            }
        }
    }
}
