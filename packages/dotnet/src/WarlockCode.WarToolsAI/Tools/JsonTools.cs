using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class JsonTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("json.query", ToolRegistry.Sync(Query));
            map.Add("json.repair", ToolRegistry.Sync(Repair));
            map.Add("json.validate", ToolRegistry.Sync(Validate));
            map.Add("json.diff", ToolRegistry.Sync(Diff));
            map.Add("json.flatten", ToolRegistry.Sync(Flatten));
        }

        private static object Query(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("data", out var dataEl)) throw new ToolExecutionException("INVALID_INPUT", "data is required.");
            if (dataEl.ValueKind == JsonValueKind.String)
            {
                try
                {
                    using var parsed = JsonDocument.Parse(dataEl.GetString() ?? "");
                    dataEl = parsed.RootElement.Clone();
                }
                catch { throw new ToolExecutionException("INVALID_INPUT", "data string is not valid JSON."); }
            }
            var expr = Regex.Replace(GetString(input, "expression", "$").Trim(), @"^\$\.?", "");
            var current = new List<JsonElement> { dataEl };
            if (!string.IsNullOrEmpty(expr))
            {
                var tokens = Regex.Replace(expr, @"\[(\d+|\*)\]", ".$1").Split(new[] { '.' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var tok in tokens)
                {
                    var next = new List<JsonElement>();
                    foreach (var item in current)
                    {
                        if (tok == "*")
                        {
                            if (item.ValueKind == JsonValueKind.Array) next.AddRange(item.EnumerateArray());
                            else if (item.ValueKind == JsonValueKind.Object) next.AddRange(item.EnumerateObject().Select(p => p.Value));
                        }
                        else if (int.TryParse(tok, out var idx) && item.ValueKind == JsonValueKind.Array)
                        {
                            var arr = item.EnumerateArray().ToList();
                            if (idx >= 0 && idx < arr.Count) next.Add(arr[idx]);
                        }
                        else if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty(tok, out var propVal))
                        {
                            next.Add(propVal);
                        }
                    }
                    current = next;
                }
            }
            var matches = current.Select(ElementToObject).ToList();
            return new { matches, count = matches.Count };
        }

        private static string EscapeNewlinesInStrings(string raw)
        {
            var sb = new System.Text.StringBuilder(raw.Length);
            var inStr = false;
            var esc = false;
            foreach (var ch in raw)
            {
                if (inStr)
                {
                    if (esc) { esc = false; sb.Append(ch); }
                    else if (ch == '\\') { esc = true; sb.Append(ch); }
                    else if (ch == '"') { inStr = false; sb.Append(ch); }
                    else if (ch == '\n') sb.Append("\\n");
                    else if (ch == '\r') sb.Append("\\r");
                    else sb.Append(ch);
                }
                else
                {
                    if (ch == '"') inStr = true;
                    sb.Append(ch);
                }
            }
            return sb.ToString();
        }

        private static object Repair(ToolContext c)
        {
            var raw = GetString(c.Input, "rawText");
            var fixes = new List<string>();
            var fenced = Regex.Match(raw, @"```(?:json)?\s*([\s\S]*?)\s*```", RegexOptions.IgnoreCase);
            if (fenced.Success) { raw = fenced.Groups[1].Value; fixes.Add("stripped_markdown_fence"); }
            raw = raw.Trim();
            if (Regex.IsMatch(raw, @",\s*[}\]]")) { raw = Regex.Replace(raw, @",\s*([}\]])", "$1"); fixes.Add("removed_trailing_commas"); }
            if (raw.IndexOf('\'') >= 0 && raw.IndexOf('"') < 0) { raw = raw.Replace('\'', '"'); fixes.Add("normalized_single_quotes"); }
            var escapedRaw = EscapeNewlinesInStrings(raw);
            if (escapedRaw != raw) { raw = escapedRaw; fixes.Add("escaped_newlines_in_strings"); }
            var openBraces = raw.Count(ch => ch == '{') - raw.Count(ch => ch == '}');
            if (openBraces > 0) { raw += new string('}', openBraces); fixes.Add("closed_missing_braces"); }
            var openBrackets = raw.Count(ch => ch == '[') - raw.Count(ch => ch == ']');
            if (openBrackets > 0) { raw += new string(']', openBrackets); fixes.Add("closed_missing_brackets"); }
            try
            {
                using var doc = JsonDocument.Parse(raw);
                return new { repaired = true, data = ElementToObject(doc.RootElement), fixesApplied = fixes, repairsApplied = fixes.ToList() };
            }
            catch { throw new ToolExecutionException("REPAIR_FAILED", "Could not repair malformed JSON input."); }
        }

        private static object Validate(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("schema", out var schema) || schema.ValueKind != JsonValueKind.Object)
                throw new ToolExecutionException("INVALID_INPUT", "schema object is required.");
            input.TryGetValue("data", out var data);
            var errors = ValidateSimple(data, schema, "$");
            return new { valid = errors.Count == 0, errors };
        }

        private static object Diff(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("before", out var bEl) || bEl.ValueKind != JsonValueKind.Object
                || !input.TryGetValue("after", out var aEl) || aEl.ValueKind != JsonValueKind.Object)
                throw new ToolExecutionException("INVALID_INPUT", "before and after must be JSON objects.");
            var before = bEl.EnumerateObject().ToDictionary(p => p.Name, p => p.Value);
            var after = aEl.EnumerateObject().ToDictionary(p => p.Name, p => p.Value);
            var added = new Dictionary<string, object?>();
            var removed = new Dictionary<string, object?>();
            var modified = new Dictionary<string, object?>();
            foreach (var kv in after)
            {
                if (!before.ContainsKey(kv.Key)) added[kv.Key] = ElementToObject(kv.Value);
                else if (kv.Value.GetRawText() != before[kv.Key].GetRawText())
                    modified[kv.Key] = new { before = ElementToObject(before[kv.Key]), after = ElementToObject(kv.Value) };
            }
            foreach (var kv in before)
            {
                if (!after.ContainsKey(kv.Key)) removed[kv.Key] = ElementToObject(kv.Value);
            }
            return new { hasChanges = added.Count > 0 || removed.Count > 0 || modified.Count > 0, added, removed, modified };
        }

        private static object Flatten(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("data", out var dataEl) || dataEl.ValueKind != JsonValueKind.Object)
                throw new ToolExecutionException("INVALID_INPUT", "data must be a JSON object.");
            var mode = GetString(input, "mode", "flatten");
            var sep = GetString(input, "separator", ".");
            if (string.IsNullOrEmpty(sep)) sep = ".";
            var result = new Dictionary<string, object?>();
            if (mode == "unflatten")
            {
                foreach (var prop in dataEl.EnumerateObject())
                {
                    var parts = prop.Name.Split(new[] { sep }, StringSplitOptions.None);
                    var cur = result;
                    for (var i = 0; i < parts.Length - 1; i++)
                    {
                        if (!cur.TryGetValue(parts[i], out var sub) || !(sub is Dictionary<string, object?> subDict))
                        {
                            subDict = new Dictionary<string, object?>();
                            cur[parts[i]] = subDict;
                        }
                        cur = subDict;
                    }
                    cur[parts[parts.Length - 1]] = ElementToObject(prop.Value);
                }
                return new { result };
            }
            void Walk(JsonElement obj, string prefix)
            {
                foreach (var prop in obj.EnumerateObject())
                {
                    var k = string.IsNullOrEmpty(prefix) ? prop.Name : $"{prefix}{sep}{prop.Name}";
                    if (prop.Value.ValueKind == JsonValueKind.Object) Walk(prop.Value, k);
                    else result[k] = ElementToObject(prop.Value);
                }
            }
            Walk(dataEl, "");
            return new { result };
        }

        private static List<object> ValidateSimple(JsonElement data, JsonElement schema, string path)
        {
            var errors = new List<object>();
            if (schema.TryGetProperty("type", out var typeProp) && typeProp.ValueKind == JsonValueKind.String)
            {
                var expected = typeProp.GetString() ?? "";
                var actual = data.ValueKind switch
                {
                    JsonValueKind.Array => "array",
                    JsonValueKind.Object => "object",
                    JsonValueKind.String => "string",
                    JsonValueKind.Number => "number",
                    JsonValueKind.True or JsonValueKind.False => "boolean",
                    _ => "null"
                };
                if (actual != (expected == "integer" ? "number" : expected))
                {
                    errors.Add(new { path, message = $"Expected {expected}, got {actual}" });
                    return errors;
                }
            }
            if (data.ValueKind == JsonValueKind.Number && data.TryGetDouble(out var num))
            {
                if (schema.TryGetProperty("minimum", out var minP) && minP.TryGetDouble(out var minV) && num < minV)
                    errors.Add(new { path, message = $"Value {num} is less than minimum {minV}" });
                if (schema.TryGetProperty("maximum", out var maxP) && maxP.TryGetDouble(out var maxV) && num > maxV)
                    errors.Add(new { path, message = $"Value {num} exceeds maximum {maxV}" });
            }
            if (data.ValueKind == JsonValueKind.Object)
            {
                if (schema.TryGetProperty("required", out var reqP) && reqP.ValueKind == JsonValueKind.Array)
                {
                    foreach (var r in reqP.EnumerateArray())
                    {
                        var rk = r.GetString() ?? "";
                        if (!data.TryGetProperty(rk, out var rv) || rv.ValueKind == JsonValueKind.Null)
                            errors.Add(new { path = $"{path}.{rk}", message = "Required field is missing" });
                    }
                }
                if (schema.TryGetProperty("properties", out var propsP) && propsP.ValueKind == JsonValueKind.Object)
                {
                    foreach (var p in propsP.EnumerateObject())
                    {
                        if (data.TryGetProperty(p.Name, out var val))
                            errors.AddRange(ValidateSimple(val, p.Value, $"{path}.{p.Name}"));
                    }
                }
            }
            return errors;
        }
    }
}
