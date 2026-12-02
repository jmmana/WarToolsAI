using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class ToolDispatcher
    {
        public static async Task<object> DispatchAsync(
            string toolName,
            Dictionary<string, JsonElement> input,
            WarToolsSecurityConfig security,
            IKvStore store,
            ITraceSink traceSink,
            IReadOnlyList<ToolDescriptor> catalog,
            HashSet<string> activeTools)
        {
            var sessionId = GetString(input, "sessionId");
            if (string.IsNullOrEmpty(sessionId)) sessionId = "default";

            switch (toolName)
            {
                case "time.now":
                case "time.diff":
                case "time.add":
                case "time.convert_tz":
                    return TimeTools.Execute(toolName, input);

                case "kv.set":
                case "kv.get":
                case "kv.delete":
                case "kv.list":
                case "kv.incr":
                    return KvTools.Execute(toolName, input, store, sessionId);

                case "scratchpad.set_plan":
                case "scratchpad.update_step":
                case "scratchpad.add_note":
                case "scratchpad.get_workspace":
                    return ScratchpadTools.Execute(toolName, input, store, sessionId);

                case "web.fetch_markdown":
                case "web.fetch_json":
                case "web.extract_links":
                case "web.extract_metadata":
                    return await WebTools.ExecuteAsync(toolName, input, security).ConfigureAwait(false);

                case "json.query":
                case "json.repair":
                case "json.validate":
                case "json.diff":
                case "json.flatten":
                    return JsonTools.Execute(toolName, input);

                case "text.chunk":
                case "text.regex_extract":
                case "text.count_tokens_approx":
                case "text.diff":
                case "text.redact_pii":
                case "text.template_render":
                    return TextTools.Execute(toolName, input);

                case "math.eval":
                case "math.stats":
                case "math.convert_unit":
                    return MathTools.Execute(toolName, input);

                case "csv.parse":
                case "csv.summarize":
                case "csv.filter_aggregate":
                    return CsvTools.Execute(toolName, input);

                case "fs.list_dir":
                case "fs.read_file":
                case "fs.write_file":
                case "fs.search_text":
                    return FsTools.Execute(toolName, input, security);

                case "crypto.hash":
                case "crypto.uuid":
                case "encoding.base64":
                case "encoding.jwt_inspect":
                    return CryptoEncodingTools.Execute(toolName, input);

                case "security.scan_prompt_injection":
                case "security.url_inspect":
                case "validate.batch_rules":
                case "state.checkpoint":
                case "catalog.search":
                case "doc.extract_tables":
                case "doc.to_markdown_report":
                case "trace.log_event":
                    return GovernanceTools.Execute(toolName, input, store, traceSink, catalog, activeTools, sessionId);

                default:
                    throw new ToolExecutionException("NOT_IMPLEMENTED", $"Handler for \"{toolName}\" is not wired.");
            }
        }

        internal static string GetString(Dictionary<string, JsonElement> input, string key, string fallback = "")
        {
            if (input.TryGetValue(key, out var val) && val.ValueKind == JsonValueKind.String)
                return val.GetString() ?? fallback;
            return fallback;
        }

        internal static double? GetDouble(Dictionary<string, JsonElement> input, string key)
        {
            if (input.TryGetValue(key, out var val) && val.ValueKind == JsonValueKind.Number && val.TryGetDouble(out var d))
                return d;
            return null;
        }

        internal static bool GetBool(Dictionary<string, JsonElement> input, string key, bool fallback = false)
        {
            if (input.TryGetValue(key, out var val))
            {
                if (val.ValueKind == JsonValueKind.True) return true;
                if (val.ValueKind == JsonValueKind.False) return false;
            }
            return fallback;
        }

        internal static object? ElementToObject(JsonElement el)
        {
            switch (el.ValueKind)
            {
                case JsonValueKind.Null:
                case JsonValueKind.Undefined:
                    return null;
                case JsonValueKind.True:
                    return true;
                case JsonValueKind.False:
                    return false;
                case JsonValueKind.Number:
                    if (el.TryGetInt64(out var l)) return l;
                    return el.GetDouble();
                case JsonValueKind.String:
                    return el.GetString();
                case JsonValueKind.Array:
                    return el.EnumerateArray().Select(ElementToObject).ToList();
                case JsonValueKind.Object:
                    var d = new Dictionary<string, object?>(StringComparer.Ordinal);
                    foreach (var p in el.EnumerateObject()) d[p.Name] = ElementToObject(p.Value);
                    return d;
                default:
                    return el.ToString();
            }
        }
    }

    internal static class TimeTools
    {
        private static readonly Dictionary<string, string> WindowsTzFallback = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["UTC"] = "UTC",
            ["America/Bogota"] = "SA Pacific Standard Time",
            ["America/New_York"] = "Eastern Standard Time",
            ["Europe/London"] = "GMT Standard Time",
            ["Europe/Madrid"] = "Romance Standard Time"
        };

        private static TimeZoneInfo ResolveTz(string tz)
        {
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById(tz);
            }
            catch
            {
                if (WindowsTzFallback.TryGetValue(tz, out var mapped))
                {
                    try { return TimeZoneInfo.FindSystemTimeZoneById(mapped); } catch { }
                }
                throw new ToolExecutionException("INVALID_TIMEZONE", $"Unknown IANA timezone \"{tz}\".");
            }
        }

        // Offsets are minute-precision; pre-standard-time (LMT) sub-minute offsets are not normalized across runtimes.
        private static string FormatOffset(TimeSpan offset)
        {
            if (offset == TimeSpan.Zero) return "Z";
            var sign = offset < TimeSpan.Zero ? "-" : "+";
            var abs = offset.Duration();
            return $"{sign}{abs.Hours:D2}:{abs.Minutes:D2}";
        }

        public static object Execute(string toolName, Dictionary<string, JsonElement> input)
        {
            switch (toolName)
            {
                case "time.now":
                {
                    var tz = ToolDispatcher.GetString(input, "timezone", "UTC");
                    if (string.IsNullOrEmpty(tz)) tz = "UTC";
                    var tzInfo = ResolveTz(tz);
                    var now = DateTimeOffset.UtcNow;
                    var local = TimeZoneInfo.ConvertTime(now, tzInfo);
                    return new
                    {
                        iso = local.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture) + FormatOffset(local.Offset),
                        unixMs = now.ToUnixTimeMilliseconds(),
                        date = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                        time = local.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
                        weekday = local.ToString("dddd", CultureInfo.InvariantCulture),
                        timezone = tz
                    };
                }
                case "time.diff":
                {
                    var startStr = ToolDispatcher.GetString(input, "start");
                    var endStr = ToolDispatcher.GetString(input, "end");
                    if (!DateTimeOffset.TryParse(startStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var startDt) ||
                        !DateTimeOffset.TryParse(endStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var endDt))
                    {
                        throw new ToolExecutionException("INVALID_INPUT", "start and end must be valid ISO-8601 strings.");
                    }
                    var span = endDt - startDt;
                    var totalSeconds = (long)Math.Round(span.TotalSeconds);
                    var absSec = Math.Abs(totalSeconds);
                    return new
                    {
                        totalSeconds,
                        totalHours = Math.Round(span.TotalHours, 4),
                        totalDays = Math.Round(span.TotalDays, 4),
                        humanReadable = $"{(totalSeconds < 0 ? "-" : "")}{absSec / 86400}d {(absSec % 86400) / 3600}h {(absSec % 3600) / 60}m {absSec % 60}s"
                    };
                }
                case "time.add":
                {
                    var amount = ToolDispatcher.GetDouble(input, "amount") ?? throw new ToolExecutionException("INVALID_INPUT", "amount must be a number.");
                    var unit = ToolDispatcher.GetString(input, "unit");
                    var baseStr = ToolDispatcher.GetString(input, "baseDate");
                    DateTimeOffset baseDt = DateTimeOffset.UtcNow;
                    if (!string.IsNullOrEmpty(baseStr) && !DateTimeOffset.TryParse(baseStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out baseDt))
                        throw new ToolExecutionException("INVALID_INPUT", "baseDate is invalid.");
                    var res = unit switch
                    {
                        "minutes" => baseDt.AddMinutes(amount),
                        "hours" => baseDt.AddHours(amount),
                        "days" => baseDt.AddDays(amount),
                        "weeks" => baseDt.AddDays(amount * 7),
                        "months" => baseDt.AddMonths((int)amount),
                        _ => throw new ToolExecutionException("INVALID_INPUT", "unit must be minutes, hours, days, weeks, or months.")
                    };
                    var tz = ToolDispatcher.GetString(input, "timezone", "UTC");
                    if (string.IsNullOrEmpty(tz)) tz = "UTC";
                    var local = TimeZoneInfo.ConvertTime(res, ResolveTz(tz));
                    return new
                    {
                        resultIso = local.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture) + FormatOffset(local.Offset),
                        resultDate = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                        weekday = local.ToString("dddd", CultureInfo.InvariantCulture)
                    };
                }
                default:
                {
                    var dtRaw = ToolDispatcher.GetString(input, "dateTime");
                    var fromTz = ToolDispatcher.GetString(input, "fromTimezone", "UTC");
                    var toTz = ToolDispatcher.GetString(input, "toTimezone", "UTC");
                    if (string.IsNullOrEmpty(dtRaw)) throw new ToolExecutionException("INVALID_INPUT", "dateTime is required.");
                    DateTimeOffset instant;
                    if (!DateTime.TryParse(dtRaw, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed))
                        throw new ToolExecutionException("INVALID_INPUT", "Invalid dateTime.");
                    if (parsed.Kind != DateTimeKind.Unspecified)
                    {
                        // Explicit offset or Z: keep the stated offset instead of converting to host-local time.
                        if (!DateTimeOffset.TryParse(dtRaw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out instant))
                            throw new ToolExecutionException("INVALID_INPUT", "Invalid dateTime.");
                    }
                    else
                    {
                        var srcZone = ResolveTz(fromTz);
                        TimeSpan offset;
                        if (srcZone.IsInvalidTime(parsed))
                            offset = srcZone.GetUtcOffset(parsed.AddDays(-1)); // DST gap: pre-transition offset
                        else if (srcZone.IsAmbiguousTime(parsed))
                            offset = srcZone.GetAmbiguousTimeOffsets(parsed).Max(); // fall-back: first (DST) occurrence
                        else
                            offset = srcZone.GetUtcOffset(parsed);
                        instant = new DateTimeOffset(parsed, offset);
                    }
                    var fromLocal = TimeZoneInfo.ConvertTime(instant, ResolveTz(fromTz));
                    var toLocal = TimeZoneInfo.ConvertTime(instant, ResolveTz(toTz));
                    return new
                    {
                        convertedIso = toLocal.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture) + FormatOffset(toLocal.Offset),
                        offsetChange = $"{FormatOffset(fromLocal.Offset)} -> {FormatOffset(toLocal.Offset)}"
                    };
                }
            }
        }
    }

    internal static class KvTools
    {
        public static object Execute(string toolName, Dictionary<string, JsonElement> input, IKvStore store, string sessionId)
        {
            var ns = ToolDispatcher.GetString(input, "namespace", "default");
            if (string.IsNullOrEmpty(ns)) ns = "default";
            switch (toolName)
            {
                case "kv.set":
                {
                    var key = ToolDispatcher.GetString(input, "key");
                    if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
                    var ttl = ToolDispatcher.GetDouble(input, "ttlSeconds");
                    long? expMs = ttl.HasValue && ttl.Value > 0 ? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + (long)(ttl.Value * 1000) : null;
                    object? val = input.TryGetValue("value", out var vEl) ? ToolDispatcher.ElementToObject(vEl) : null;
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
                case "kv.get":
                {
                    var key = ToolDispatcher.GetString(input, "key");
                    if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
                    var rec = store.Get(sessionId, ns, key);
                    if (rec == null) return new { found = false, key, value = (object?)null, updatedAt = (string?)null };
                    return new { found = true, key, value = rec.Value, updatedAt = rec.UpdatedAt };
                }
                case "kv.delete":
                {
                    var key = ToolDispatcher.GetString(input, "key");
                    if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
                    return new { deleted = store.Delete(sessionId, ns, key), key };
                }
                case "kv.list":
                {
                    bool BadType(string name, JsonValueKind kind) =>
                        input.TryGetValue(name, out var el) && el.ValueKind != JsonValueKind.Null && el.ValueKind != kind;
                    if (BadType("limit", JsonValueKind.Number) || BadType("namespace", JsonValueKind.String) || BadType("prefix", JsonValueKind.String))
                        throw new ToolExecutionException("INVALID_INPUT", "namespace and prefix must be strings and limit a number.");
                    var prefix = ToolDispatcher.GetString(input, "prefix");
                    var limit = Math.Max(1, Math.Min((int)(ToolDispatcher.GetDouble(input, "limit") ?? 100), 500));
                    var keys = store.List(sessionId, ns, prefix).Take(limit).ToList();
                    return new { keys, count = keys.Count };
                }
                default:
                {
                    var key = ToolDispatcher.GetString(input, "key");
                    if (string.IsNullOrEmpty(key)) throw new ToolExecutionException("INVALID_INPUT", "key is required.");
                    var delta = ToolDispatcher.GetDouble(input, "delta") ?? 1;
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
            }
        }
    }

    internal static class ScratchpadTools
    {
        public static object Execute(string toolName, Dictionary<string, JsonElement> input, IKvStore store, string sessionId)
        {
            switch (toolName)
            {
                case "scratchpad.set_plan":
                {
                    var goal = ToolDispatcher.GetString(input, "goal");
                    if (string.IsNullOrEmpty(goal) || !input.TryGetValue("steps", out var stepsEl) || stepsEl.ValueKind != JsonValueKind.Array || stepsEl.GetArrayLength() == 0)
                        throw new ToolExecutionException("INVALID_INPUT", "goal and non-empty steps array are required.");
                    var sp = store.GetScratchpad(sessionId);
                    var steps = new List<ScratchpadStep>();
                    var idx = 0;
                    foreach (var item in stepsEl.EnumerateArray())
                    {
                        idx++;
                        steps.Add(new ScratchpadStep
                        {
                            Id = item.TryGetProperty("id", out var idP) && idP.ValueKind == JsonValueKind.String ? (idP.GetString() ?? $"step_{idx}") : $"step_{idx}",
                            Title = item.TryGetProperty("title", out var tP) && tP.ValueKind == JsonValueKind.String ? (tP.GetString() ?? $"Step {idx}") : $"Step {idx}",
                            Status = "pending"
                        });
                    }
                    store.SaveScratchpad(sessionId, new ScratchpadState { Goal = goal, Steps = steps, Notes = sp.Notes });
                    return new { goal, steps };
                }
                case "scratchpad.update_step":
                {
                    var stepId = ToolDispatcher.GetString(input, "stepId");
                    var status = ToolDispatcher.GetString(input, "status");
                    var valid = new HashSet<string>(StringComparer.Ordinal) { "pending", "in_progress", "completed", "blocked", "skipped" };
                    if (string.IsNullOrEmpty(stepId) || !valid.Contains(status))
                        throw new ToolExecutionException("INVALID_INPUT", "Valid stepId and status are required.");
                    var sp = store.GetScratchpad(sessionId);
                    var target = sp.Steps.FirstOrDefault(s => s.Id == stepId);
                    if (target == null) throw new ToolExecutionException("STEP_NOT_FOUND", $"Step \"{stepId}\" not found.");
                    target.Status = status;
                    var summary = ToolDispatcher.GetString(input, "resultSummary");
                    if (!string.IsNullOrEmpty(summary)) target.ResultSummary = summary;
                    store.SaveScratchpad(sessionId, sp);
                    var done = sp.Steps.Count(s => s.Status == "completed" || s.Status == "skipped");
                    var total = Math.Max(1, sp.Steps.Count);
                    var next = sp.Steps.FirstOrDefault(s => s.Status == "pending");
                    return new { updated = true, progressPercent = (int)Math.Round(done * 100.0 / total), nextPendingStep = next };
                }
                case "scratchpad.add_note":
                {
                    var content = ToolDispatcher.GetString(input, "content");
                    if (string.IsNullOrEmpty(content)) throw new ToolExecutionException("INVALID_INPUT", "content is required.");
                    var sp = store.GetScratchpad(sessionId);
                    var tag = ToolDispatcher.GetString(input, "tag", "general");
                    var note = new ScratchpadNote
                    {
                        NoteId = $"note_{sp.Notes.Count + 1}",
                        Tag = string.IsNullOrEmpty(tag) ? "general" : tag,
                        Content = content,
                        CreatedAt = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture)
                    };
                    sp.Notes.Add(note);
                    store.SaveScratchpad(sessionId, sp);
                    return new { noteId = note.NoteId, totalNotes = sp.Notes.Count };
                }
                default:
                {
                    var includeNotes = ToolDispatcher.GetBool(input, "includeNotes", true);
                    var sp = store.GetScratchpad(sessionId);
                    var done = sp.Steps.Count(s => s.Status == "completed" || s.Status == "skipped");
                    var pct = sp.Steps.Count > 0 ? (int)Math.Round(done * 100.0 / sp.Steps.Count) : 0;
                    return new
                    {
                        goal = sp.Goal,
                        steps = sp.Steps,
                        notes = includeNotes ? sp.Notes : new List<ScratchpadNote>(),
                        progressPercent = pct
                    };
                }
            }
        }
    }
}
