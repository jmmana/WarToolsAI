using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI.Tools;

namespace WarlockCode.WarToolsAI
{
    public sealed class WarTools
    {
        public WarToolsSecurityConfig Security { get; }
        public IKvStore Store { get; }
        public ITraceSink TraceSink { get; }
        private readonly SecretVault _vault = new SecretVault();
        public IReadOnlyList<ToolDescriptor> Catalog { get; }
        public IReadOnlyList<PresetDescriptor> Presets { get; }
        private readonly HashSet<string> _activeTools;
        private readonly ApprovalGate _gate;
        private readonly BudgetGuard _budget;
        private readonly RetryPolicy _retry;
        private readonly IdempotencyCache _cache;

        private static readonly JsonSerializerOptions JsonOptions = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        };

        public WarTools(WarToolsOptions? options = null)
        {
            var opts = options ?? new WarToolsOptions();
            var manifest = LoadManifest(opts.ManifestPath);
            Catalog = manifest.Tools;
            Presets = manifest.Presets;
            Security = opts.Security ?? new WarToolsSecurityConfig();
            Store = opts.Store ?? new MemoryKvStore();
            TraceSink = new RedactingTraceSink(opts.TraceSink ?? new MemoryTraceSink(), _vault);
            _activeTools = ResolveSelectors(Catalog, Presets, opts.Preset, opts.Enable);
            _gate = new ApprovalGate(opts.Runtime);
            _budget = new BudgetGuard(opts.Runtime);
            _retry = new RetryPolicy(opts.Runtime);
            _cache = new IdempotencyCache(opts.Runtime);
        }

        public static WarTools Create(WarToolsOptions? options = null) => new WarTools(options);

        public static RegistryManifest LoadManifest(string? explicitPath = null)
        {
            if (string.IsNullOrEmpty(explicitPath))
            {
                // The manifest ships inside the assembly, so the NuGet package works in any app.
                using var embedded = typeof(WarTools).Assembly.GetManifestResourceStream("registry-manifest.json");
                if (embedded != null)
                {
                    using var reader = new StreamReader(embedded, Encoding.UTF8);
                    var fromAssembly = JsonSerializer.Deserialize<RegistryManifest>(reader.ReadToEnd(), JsonOptions);
                    if (fromAssembly != null) return fromAssembly;
                }
            }

            var candidates = new List<string>();
            if (!string.IsNullOrEmpty(explicitPath)) candidates.Add(explicitPath!);
            var baseDir = AppContext.BaseDirectory;
            candidates.Add(Path.Combine(baseDir, "registry-manifest.json"));
            candidates.Add(Path.Combine(baseDir, "spec", "registry-manifest.json"));
            candidates.Add(Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "spec", "registry-manifest.json")));

            var probe = new DirectoryInfo(baseDir);
            for (var i = 0; i < 8 && probe != null; i++)
            {
                candidates.Add(Path.Combine(probe.FullName, "spec", "registry-manifest.json"));
                probe = probe.Parent;
            }

            foreach (var c in candidates)
            {
                if (File.Exists(c))
                {
                    var text = File.ReadAllText(c, Encoding.UTF8);
                    var parsed = JsonSerializer.Deserialize<RegistryManifest>(text, JsonOptions);
                    if (parsed != null) return parsed;
                }
            }

            throw new FileNotFoundException("Could not locate spec/registry-manifest.json");
        }

        public static HashSet<string> ResolveSelectors(
            IReadOnlyList<ToolDescriptor> catalog,
            IReadOnlyList<PresetDescriptor> presets,
            string preset,
            IEnumerable<string> explicitEnable)
        {
            var active = new HashSet<string>(StringComparer.Ordinal);
            var selectors = new List<string>();
            var presetObj = presets.FirstOrDefault(p => string.Equals(p.Name, preset, StringComparison.Ordinal));
            // Presets are frozen explicit tool-name lists: exact names only, never glob-expanded.
            if (explicitEnable != null)
            {
                foreach (var s in explicitEnable)
                {
                    if (!string.IsNullOrWhiteSpace(s)) selectors.Add(s.Trim());
                }
            }

            var known = new HashSet<string>(catalog.Select(t => t.Name), StringComparer.Ordinal);
            if (presetObj != null)
            {
                foreach (var n in presetObj.Selectors)
                {
                    if (known.Contains(n)) active.Add(n);
                }
            }
            foreach (var sel in selectors)
            {
                if (sel == "*")
                {
                    foreach (var n in known) active.Add(n);
                }
                else if (sel.EndsWith(".*", StringComparison.Ordinal))
                {
                    var domain = sel.Substring(0, sel.Length - 2);
                    foreach (var t in catalog)
                    {
                        if (string.Equals(t.Domain, domain, StringComparison.Ordinal)) active.Add(t.Name);
                    }
                }
                else if (known.Contains(sel))
                {
                    active.Add(sel);
                }
            }
            return active;
        }

        public IReadOnlyCollection<string> GetActiveToolNames() => _activeTools.OrderBy(x => x, StringComparer.Ordinal).ToList();
        public bool IsEnabled(string toolName) => _activeTools.Contains(toolName);

        /// <summary>Host-side approval of a pending approvalId. Never exposed as an LLM tool.</summary>
        public BudgetUsageInfo BudgetUsage() => _budget.Usage();

        public bool Approve(string approvalId) => !string.IsNullOrEmpty(approvalId) && _gate.Approve(approvalId);
        public bool Deny(string approvalId) => !string.IsNullOrEmpty(approvalId) && _gate.Deny(approvalId);
        public List<TraceEvent> ExportTraces(string sessionId = "default") => TraceSink.Export(sessionId);

        public async Task<WarToolEnvelope> ExecuteAsync(string toolName, object? input = null)
        {
            var sw = Stopwatch.StartNew();
            var descriptor = Catalog.FirstOrDefault(t => string.Equals(t.Name, toolName, StringComparison.Ordinal));
            if (descriptor == null)
            {
                return new WarToolEnvelope
                {
                    Ok = false,
                    Tool = toolName,
                    Error = new WarToolError
                    {
                        Code = "TOOL_NOT_FOUND",
                        Message = $"Tool \"{toolName}\" is not registered in the WarToolsAI catalog.",
                        Recoverable = false
                    },
                    Meta = new WarToolMeta { DurationMs = Math.Max(1, sw.ElapsedMilliseconds), Truncated = false }
                };
            }

            if (!_activeTools.Contains(toolName))
            {
                return new WarToolEnvelope
                {
                    Ok = false,
                    Tool = toolName,
                    Error = new WarToolError
                    {
                        Code = "TOOL_DISABLED",
                        Message = $"Tool \"{toolName}\" is disabled under the active Default-Off policy.",
                        Recoverable = true
                    },
                    Meta = new WarToolMeta { DurationMs = Math.Max(1, sw.ElapsedMilliseconds), Truncated = false }
                };
            }

            var cacheOn = false;
            int? attempts = null;
            WarToolMeta PolicyMeta(WarToolMeta m)
            {
                if (cacheOn) m.CacheHit = false;
                if (attempts.HasValue) m.Attempts = attempts;
                return m;
            }
            try
            {
                var inputMap = ToInputDictionary(input);
                var gate = await _gate.CheckAsync(toolName, inputMap, descriptor.RequiresApproval).ConfigureAwait(false);
                if (!gate.Ok)
                {
                    return new WarToolEnvelope
                    {
                        Ok = false,
                        Tool = toolName,
                        Error = gate.Error,
                        Meta = new WarToolMeta
                        {
                            DurationMs = Math.Max(1, sw.ElapsedMilliseconds),
                            Truncated = false,
                            ApprovalId = gate.ApprovalId,
                            ApprovalExpiresAt = gate.ApprovalExpiresAt
                        }
                    };
                }
                inputMap = gate.Input!;
                var sessionId = inputMap.TryGetValue("sessionId", out var sidEl) && sidEl.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(sidEl.GetString()) ? sidEl.GetString()! : "default";
                // Vault calls are never cached: a hit would return plaintext after vault_clear/TTL or skip filling the vault.
                cacheOn = _cache.Applies(descriptor) && !SecretVault.TouchesVault(toolName, inputMap);
                if (cacheOn)
                {
                    var hit = _cache.Lookup(toolName, sessionId, inputMap);
                    if (hit.HasValue)
                    {
                        var hu = _budget.Active ? _budget.Usage() : null;
                        return new WarToolEnvelope
                        {
                            Ok = true,
                            Tool = toolName,
                            Data = hit.Value,
                            Error = null,
                            Meta = new WarToolMeta
                            {
                                DurationMs = Math.Max(1, sw.ElapsedMilliseconds),
                                Truncated = hit.Value.GetRawText().Length > Security.MaxOutputChars,
                                CallsUsed = hu?.CallsUsed,
                                CallsRemaining = hu?.CallsRemaining,
                                CacheHit = true
                            }
                        };
                    }
                }
                BudgetResult? token = null;
                if (_budget.Active)
                {
                    token = _budget.Reserve(toolName, inputMap);
                    if (!token.Ok)
                    {
                        return new WarToolEnvelope
                        {
                            Ok = false,
                            Tool = toolName,
                            Error = token.Error,
                            Meta = new WarToolMeta
                            {
                                DurationMs = Math.Max(1, sw.ElapsedMilliseconds),
                                Truncated = false,
                                CallsUsed = token.CallsUsed,
                                CallsRemaining = token.CallsRemaining
                            }
                        };
                    }
                }
                object? data;
                try
                {
                    if (_retry.Applies(descriptor))
                    {
                        attempts = 0;
                        while (true)
                        {
                            attempts++;
                            try
                            {
                                data = await ToolRegistry.DispatchAsync(toolName, new ToolContext(inputMap, Security, Store, TraceSink, Catalog, _activeTools, _vault)).ConfigureAwait(false);
                                break;
                            }
                            catch (ToolExecutionException e) when (e.Transient && attempts < _retry.MaxAttempts)
                            {
                                await _retry.SleepAsync(_retry.DelayMs(attempts.Value)).ConfigureAwait(false);
                            }
                        }
                    }
                    else
                    {
                        data = await ToolRegistry.DispatchAsync(toolName, new ToolContext(inputMap, Security, Store, TraceSink, Catalog, _activeTools, _vault)).ConfigureAwait(false);
                    }
                }
                finally
                {
                    if (token != null) _budget.Commit(token);
                }
                var usage = token != null ? _budget.Usage() : null;
                var serialized = JsonSerializer.Serialize(data);
                var truncated = serialized.Length > Security.MaxOutputChars;
                if (cacheOn) _cache.Save(toolName, sessionId, inputMap, data);
                return new WarToolEnvelope
                {
                    Ok = true,
                    Tool = toolName,
                    Data = data,
                    Error = null,
                    Meta = PolicyMeta(new WarToolMeta { DurationMs = Math.Max(1, sw.ElapsedMilliseconds), Truncated = truncated, CallsUsed = usage?.CallsUsed, CallsRemaining = usage?.CallsRemaining })
                };
            }
            catch (ToolExecutionException ex)
            {
                return new WarToolEnvelope
                {
                    Ok = false,
                    Tool = toolName,
                    Error = new WarToolError { Code = ex.Code, Message = ex.Message, Recoverable = ex.Recoverable },
                    Meta = PolicyMeta(new WarToolMeta { DurationMs = Math.Max(1, sw.ElapsedMilliseconds), Truncated = false })
                };
            }
            catch (Exception ex)
            {
                return new WarToolEnvelope
                {
                    Ok = false,
                    Tool = toolName,
                    Error = new WarToolError { Code = "EXECUTION_ERROR", Message = ex.Message, Recoverable = true },
                    Meta = PolicyMeta(new WarToolMeta { DurationMs = Math.Max(1, sw.ElapsedMilliseconds), Truncated = false })
                };
            }
        }

        private static Dictionary<string, JsonElement> ToInputDictionary(object? input)
        {
            if (input == null) return new Dictionary<string, JsonElement>(StringComparer.Ordinal);
            if (input is JsonElement elem && elem.ValueKind == JsonValueKind.Object)
            {
                var dict = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
                foreach (var prop in elem.EnumerateObject()) dict[prop.Name] = prop.Value.Clone();
                return dict;
            }
            var json = JsonSerializer.Serialize(input);
            using var doc = JsonDocument.Parse(json);
            var outMap = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
            if (doc.RootElement.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in doc.RootElement.EnumerateObject()) outMap[prop.Name] = prop.Value.Clone();
            }
            return outMap;
        }
    }
}
