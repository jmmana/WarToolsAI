using System;
using System.Collections.Generic;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI
{
    public sealed class ApprovalRequest
    {
        public string ApprovalId { get; set; } = string.Empty;
        public string Tool { get; set; } = string.Empty;
        public string ArgsHash { get; set; } = string.Empty;
        public string ExpiresAt { get; set; } = string.Empty;
    }

    public sealed class ApprovalOptions
    {
        /// <summary>"required" (default) or "off".</summary>
        public string Mode { get; set; } = "required";
        public long TtlMs { get; set; } = 300000;
        public Func<ApprovalRequest, Task<bool>>? OnRequest { get; set; }
    }

    public sealed class RuntimeOptions
    {
        public ApprovalOptions? Approval { get; set; }
        public IPolicyStateStore? PolicyStore { get; set; }
        public string? PolicyScope { get; set; }
        public Func<long>? Now { get; set; }
    }

    internal sealed class GateResult
    {
        public bool Ok { get; set; }
        public Dictionary<string, JsonElement>? Input { get; set; }
        public WarToolError? Error { get; set; }
        public string? ApprovalId { get; set; }
        public string? ApprovalExpiresAt { get; set; }
    }

    /// <summary>Approval stage: resolve -> enabled -> approval -> dispatch.</summary>
    internal sealed class ApprovalGate
    {
        private sealed class Rec
        {
            public string Tool = "";
            public string ArgsHash = "";
            public string SessionId = "";
            public string Status = "pending";
            public long ExpiresAtMs;
        }

        private const long DefaultTtl = 300000;
        private const long Grace = 60000;
        private readonly bool _required;
        private readonly long _ttl;
        private readonly Func<ApprovalRequest, Task<bool>>? _onRequest;
        private readonly IPolicyStateStore _store;
        private readonly string _scope;
        private readonly Func<long> _now;

        public ApprovalGate(RuntimeOptions? rt)
        {
            var a = rt?.Approval;
            var mode = a?.Mode ?? "required";
            if (mode != "required" && mode != "off") throw new ArgumentException("Invalid approval mode: " + mode);
            _required = mode == "required";
            _ttl = a != null && a.TtlMs > 0 ? a.TtlMs : DefaultTtl;
            _onRequest = a?.OnRequest;
            _now = rt?.Now ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            _store = rt?.PolicyStore ?? new MemoryPolicyStateStore(_now);
            _scope = rt?.PolicyScope ?? Guid.NewGuid().ToString();
        }

        private static string Key(string id) => "approval:" + id;

        private static string Iso(long ms) =>
            DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

        private static GateResult Fail(string code, string message, bool recoverable, string? id = null, string? exp = null) =>
            new GateResult
            {
                Ok = false,
                Error = new WarToolError { Code = code, Message = message, Recoverable = recoverable },
                ApprovalId = id,
                ApprovalExpiresAt = exp
            };

        private static Dictionary<string, JsonElement> Strip(Dictionary<string, JsonElement> input)
        {
            var copy = new Dictionary<string, JsonElement>(input, StringComparer.Ordinal);
            copy.Remove("approvalId");
            return copy;
        }

        public async Task<GateResult> CheckAsync(string tool, Dictionary<string, JsonElement> input, bool requires)
        {
            if (!requires || !_required) return new GateResult { Ok = true, Input = input };
            var sessionId = input.TryGetValue("sessionId", out var sEl) && sEl.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(sEl.GetString())
                ? sEl.GetString()!
                : "default";
            string hash;
            try { hash = CanonicalJson.ArgsHash(input); }
            catch (Exception) { return Fail("INVALID_INPUT", "Arguments cannot be canonicalized.", false); }

            var id = input.TryGetValue("approvalId", out var idEl) && idEl.ValueKind == JsonValueKind.String ? (idEl.GetString() ?? "") : "";

            if (id.Length > 0)
            {
                var rec = _store.Get(_scope, Key(id)) as Rec;
                if (rec == null || rec.SessionId != sessionId)
                    return Fail("APPROVAL_INVALID", "Approval id is unknown or already used.", false);
                if (_now() >= rec.ExpiresAtMs)
                {
                    _store.Delete(_scope, Key(id));
                    return Fail("APPROVAL_EXPIRED", "Approval expired.", true);
                }
                if (rec.Tool != tool || rec.ArgsHash != hash)
                    return Fail("APPROVAL_MISMATCH", "Approval does not match this tool call.", false);
                if (rec.Status == "pending")
                    return Fail("APPROVAL_PENDING", "Approval is still pending.", true, id, Iso(rec.ExpiresAtMs));
                if (rec.Status == "denied")
                {
                    _store.Delete(_scope, Key(id));
                    return Fail("APPROVAL_DENIED", "Approval was denied.", false);
                }
                if (_store.Take(_scope, Key(id)) == null)
                    return Fail("APPROVAL_INVALID", "Approval id is unknown or already used.", false);
                return new GateResult { Ok = true, Input = Strip(input) };
            }

            var buf = new byte[16];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(buf);
            var approvalId = "apr_" + BitConverter.ToString(buf).Replace("-", "").ToLowerInvariant();
            var expires = _now() + _ttl;

            if (_onRequest != null)
            {
                var allowed = false;
                try
                {
                    allowed = await _onRequest(new ApprovalRequest { ApprovalId = approvalId, Tool = tool, ArgsHash = hash, ExpiresAt = Iso(expires) }).ConfigureAwait(false);
                }
                catch (Exception) { allowed = false; }
                if (!allowed) return Fail("APPROVAL_DENIED", "Approval was denied.", false);
                return new GateResult { Ok = true, Input = Strip(input) };
            }

            _store.Set(_scope, Key(approvalId), new Rec { Tool = tool, ArgsHash = hash, SessionId = sessionId, Status = "pending", ExpiresAtMs = expires }, _ttl + Grace);
            return Fail("APPROVAL_REQUIRED", "This tool requires out-of-band approval before it can run.", true, approvalId, Iso(expires));
        }

        public bool Approve(string id) => Transition(id, "approved");
        public bool Deny(string id) => Transition(id, "denied");

        private bool Transition(string id, string status)
        {
            var rec = _store.Get(_scope, Key(id)) as Rec;
            if (rec == null || rec.Status != "pending") return false;
            var now = _now();
            if (now >= rec.ExpiresAtMs) return false;
            _store.Set(_scope, Key(id), new Rec { Tool = rec.Tool, ArgsHash = rec.ArgsHash, SessionId = rec.SessionId, Status = status, ExpiresAtMs = rec.ExpiresAtMs }, rec.ExpiresAtMs - now + Grace);
            return true;
        }
    }
}
