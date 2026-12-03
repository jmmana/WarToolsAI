using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class ValidateTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("validate.batch_rules", ToolRegistry.Sync(BatchRules));
        }

        private static object BatchRules(ToolContext c)
        {
            var input = c.Input;
            var records = input.TryGetValue("records", out var rEl) && rEl.ValueKind == JsonValueKind.Array ? rEl.EnumerateArray().ToList() : new List<JsonElement>();
            var rules = input.TryGetValue("rules", out var ruEl) && ruEl.ValueKind == JsonValueKind.Object
                ? ruEl.EnumerateObject().ToDictionary(p => p.Name, p => p.Value)
                : new Dictionary<string, JsonElement>();
            var errors = new List<object>();
            var validCount = 0;
            for (var idx = 0; idx < records.Count; idx++)
            {
                var rec = records[idx];
                var ok = true;
                foreach (var ruleKv in rules)
                {
                    JsonElement val = default;
                    var hasVal = rec.ValueKind == JsonValueKind.Object && rec.TryGetProperty(ruleKv.Key, out val) && val.ValueKind != JsonValueKind.Null;
                    var rule = ruleKv.Value;
                    if (rule.TryGetProperty("required", out var req) && req.ValueKind == JsonValueKind.True &&
                        (!hasVal || (val.ValueKind == JsonValueKind.String && string.IsNullOrEmpty(val.GetString()))))
                    {
                        errors.Add(new { index = idx, field = ruleKv.Key, message = "Field is required" });
                        ok = false;
                        continue;
                    }
                    if (!hasVal) continue;
                    if (rule.TryGetProperty("min", out var minP) && val.TryGetDouble(out var dMin) && dMin < minP.GetDouble())
                    { errors.Add(new { index = idx, field = ruleKv.Key, message = $"Must be >= {minP.GetDouble()}" }); ok = false; }
                    if (rule.TryGetProperty("max", out var maxP) && val.TryGetDouble(out var dMax) && dMax > maxP.GetDouble())
                    { errors.Add(new { index = idx, field = ruleKv.Key, message = $"Must be <= {maxP.GetDouble()}" }); ok = false; }
                    if (rule.TryGetProperty("email", out var emP) && emP.ValueKind == JsonValueKind.True &&
                        !Regex.IsMatch(val.ToString(), @"^[^\s@]+@[^\s@]+\.[^\s@]+$"))
                    { errors.Add(new { index = idx, field = ruleKv.Key, message = "Invalid email format" }); ok = false; }
                }
                if (ok) validCount++;
            }
            return new { validCount, invalidCount = records.Count - validCount, errors };
        }
    }
}
