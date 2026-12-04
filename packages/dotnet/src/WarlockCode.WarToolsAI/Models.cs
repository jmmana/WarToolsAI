using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace WarlockCode.WarToolsAI
{
    public sealed class WarToolsSecurityConfig
    {
        [JsonPropertyName("fsRoot")]
        public string FsRoot { get; set; } = "./workspace";

        [JsonPropertyName("httpAllowDomains")]
        public List<string> HttpAllowDomains { get; set; } = new List<string>();

        [JsonPropertyName("httpBlockDomains")]
        public List<string> HttpBlockDomains { get; set; } = new List<string>();

        [JsonPropertyName("allowPrivateTestLoopback")]
        public bool AllowPrivateTestLoopback { get; set; }

        [JsonPropertyName("maxOutputChars")]
        public int MaxOutputChars { get; set; } = 16000;

        [JsonPropertyName("timeoutMs")]
        public int TimeoutMs { get; set; } = 10000;
    }

    public sealed class WarToolsOptions
    {
        public string Preset { get; set; } = "none";
        public IEnumerable<string> Enable { get; set; } = Array.Empty<string>();
        public WarToolsSecurityConfig? Security { get; set; }
        public IKvStore? Store { get; set; }
        public ITraceSink? TraceSink { get; set; }
        public RuntimeOptions? Runtime { get; set; }
        public string? ManifestPath { get; set; }
    }

    public sealed class WarToolError
    {
        [JsonPropertyName("code")]
        public string Code { get; set; } = string.Empty;

        [JsonPropertyName("message")]
        public string Message { get; set; } = string.Empty;

        [JsonPropertyName("recoverable")]
        public bool Recoverable { get; set; } = true;
    }

    public sealed class WarToolMeta
    {
        [JsonPropertyName("durationMs")]
        public long DurationMs { get; set; }

        [JsonPropertyName("truncated")]
        public bool Truncated { get; set; }

        [JsonPropertyName("approvalId")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? ApprovalId { get; set; }

        [JsonPropertyName("approvalExpiresAt")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? ApprovalExpiresAt { get; set; }

        [JsonPropertyName("callsUsed")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public long? CallsUsed { get; set; }

        [JsonPropertyName("callsRemaining")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public long? CallsRemaining { get; set; }

        [JsonPropertyName("cacheHit")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public bool? CacheHit { get; set; }

        [JsonPropertyName("attempts")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public int? Attempts { get; set; }
    }

    public sealed class WarToolEnvelope
    {
        [JsonPropertyName("ok")]
        public bool Ok { get; set; }

        [JsonPropertyName("tool")]
        public string Tool { get; set; } = string.Empty;

        [JsonPropertyName("data")]
        public object? Data { get; set; }

        [JsonPropertyName("error")]
        public WarToolError? Error { get; set; }

        [JsonPropertyName("meta")]
        public WarToolMeta Meta { get; set; } = new WarToolMeta();
    }

    public sealed class ToolDescriptor
    {
        [JsonPropertyName("issueNumber")]
        public int IssueNumber { get; set; }

        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("domain")]
        public string Domain { get; set; } = string.Empty;

        [JsonPropertyName("priority")]
        public string Priority { get; set; } = "P0";

        [JsonPropertyName("summary")]
        public string Summary { get; set; } = string.Empty;

        [JsonPropertyName("requiresApproval")]
        public bool RequiresApproval { get; set; }

        [JsonPropertyName("sideEffects")]
        public bool SideEffects { get; set; }

        [JsonPropertyName("inputSchema")]
        public Dictionary<string, object?> InputSchema { get; set; } = new Dictionary<string, object?>();
    }

    public sealed class PresetDescriptor
    {
        [JsonPropertyName("name")]
        public string Name { get; set; } = "none";

        [JsonPropertyName("selectors")]
        public List<string> Selectors { get; set; } = new List<string>();
    }

    public sealed class RegistryManifest
    {
        [JsonPropertyName("schemaVersion")]
        public string SchemaVersion { get; set; } = "1.0.0";

        [JsonPropertyName("totalTools")]
        public int TotalTools { get; set; }

        [JsonPropertyName("presets")]
        public List<PresetDescriptor> Presets { get; set; } = new List<PresetDescriptor>();

        [JsonPropertyName("tools")]
        public List<ToolDescriptor> Tools { get; set; } = new List<ToolDescriptor>();
    }

    public sealed class ToolExecutionException : Exception
    {
        public string Code { get; }
        public bool Recoverable { get; }
        /// <summary>True for failures worth retrying (network, rate limit, 5xx); only these are retried by runtime.retry.</summary>
        public bool Transient { get; }

        public ToolExecutionException(string code, string message, bool recoverable = true, bool transient = false)
            : base(message)
        {
            Code = code;
            Recoverable = recoverable;
            Transient = transient;
        }
    }
}
