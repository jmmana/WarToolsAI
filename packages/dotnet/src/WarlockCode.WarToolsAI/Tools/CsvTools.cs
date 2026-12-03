using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class CsvTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("csv.parse", ToolRegistry.Sync(Parse));
            map.Add("csv.summarize", ToolRegistry.Sync(Summarize));
            map.Add("csv.filter_aggregate", ToolRegistry.Sync(FilterAggregate));
        }

        private static string RequireCsvText(Dictionary<string, JsonElement> input)
        {
            var csvText = GetString(input, "csvText");
            if (!input.TryGetValue("csvText", out var csvEl) || csvEl.ValueKind != JsonValueKind.String)
                throw new ToolExecutionException("INVALID_INPUT", "csvText is required and must be a string.");
            return csvText;
        }

        private static (List<string> headers, List<Dictionary<string, object?>> rows) ParseCsv(string csvText, string? explicitDelim)
        {
            var lines = csvText.Replace("\r\n", "\n").Replace("\r", "\n").Split('\n').Where(l => !string.IsNullOrWhiteSpace(l)).ToList();
            if (lines.Count == 0) return (new List<string>(), new List<Dictionary<string, object?>>());
            var delim = !string.IsNullOrEmpty(explicitDelim) ? explicitDelim![0] : (lines[0].IndexOf('\t') >= 0 ? '\t' : lines[0].IndexOf(';') >= 0 ? ';' : ',');
            List<string> ParseLine(string line)
            {
                var outList = new List<string>();
                var sb = new StringBuilder();
                var inQ = false;
                for (var i = 0; i < line.Length; i++)
                {
                    var ch = line[i];
                    if (ch == '"')
                    {
                        if (inQ && i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; }
                        else inQ = !inQ;
                    }
                    else if (ch == delim && !inQ) { outList.Add(sb.ToString().Trim()); sb.Clear(); }
                    else sb.Append(ch);
                }
                outList.Add(sb.ToString().Trim());
                return outList;
            }
            var headers = ParseLine(lines[0]);
            var rows = new List<Dictionary<string, object?>>();
            for (var i = 1; i < lines.Count; i++)
            {
                var cols = ParseLine(lines[i]);
                var row = new Dictionary<string, object?>();
                for (var idx = 0; idx < headers.Count; idx++)
                {
                    var raw = idx < cols.Count ? cols[idx] : "";
                    if (raw == "") row[headers[idx]] = null;
                    else if (Regex.IsMatch(raw, @"^-?\d+(\.\d+)?$") && double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                        row[headers[idx]] = raw.IndexOf('.') >= 0 ? (object)d : (long)d;
                    else if (raw == "true" || raw == "false") row[headers[idx]] = raw == "true";
                    else row[headers[idx]] = raw;
                }
                rows.Add(row);
            }
            return (headers, rows);
        }

        private static object Parse(ToolContext c)
        {
            var input = c.Input;
            var csvText = GetString(input, "csvText");
            var delim = GetString(input, "delimiter");
            var (headers, rows) = ParseCsv(csvText, string.IsNullOrEmpty(delim) ? null : delim);
            var offset = Math.Max(0, (int)(GetDouble(input, "offset") ?? 0));
            var limit = Math.Max(1, Math.Min((int)(GetDouble(input, "limit") ?? 100), 500));
            var sliced = rows.Skip(offset).Take(limit).ToList();
            return new { headers, rows = sliced, totalRows = rows.Count, returnedRows = sliced.Count };
        }

        private static object Summarize(ToolContext c)
        {
            var input = c.Input;
            var csvText = RequireCsvText(input);
            var sampleSize = Math.Max(1, Math.Min((int)(GetDouble(input, "sampleSize") ?? 5), 20));
            var (headers, rows) = ParseCsv(csvText, null);
            var cols = headers.Select(name =>
            {
                var vals = rows.Select(r => r[name]).ToList();
                var nonNull = vals.Where(v => v != null).ToList();
                var inferred = nonNull.Count == 0 ? "unknown"
                    : nonNull.All(v => v is long || v is double || v is int) ? "number"
                    : nonNull.All(v => v is bool) ? "boolean" : "string";
                return new { name, inferredType = inferred, nullCount = vals.Count - nonNull.Count, sampleValues = nonNull.Distinct().Take(sampleSize).ToList() };
            }).ToList();
            return new { rowCount = rows.Count, columns = cols };
        }

        private static object FilterAggregate(ToolContext c)
        {
            var input = c.Input;
            var csvText = RequireCsvText(input);
            var (_, rows) = ParseCsv(csvText, null);
            var filtered = rows;
            if (input.TryGetValue("filter", out var flt) && flt.ValueKind == JsonValueKind.Object && flt.TryGetProperty("field", out var fProp))
            {
                var field = fProp.GetString() ?? "";
                var op = flt.TryGetProperty("op", out var oP) ? oP.GetString() : "";
                var targetVal = flt.TryGetProperty("value", out var vP) ? ElementToObject(vP) : null;
                filtered = rows.Where(r =>
                {
                    r.TryGetValue(field, out var v);
                    return op switch
                    {
                        "eq" => Equals(Convert.ToString(v, CultureInfo.InvariantCulture), Convert.ToString(targetVal, CultureInfo.InvariantCulture)),
                        "gt" => v != null && targetVal != null && Convert.ToDouble(v, CultureInfo.InvariantCulture) > Convert.ToDouble(targetVal, CultureInfo.InvariantCulture),
                        "lt" => v != null && targetVal != null && Convert.ToDouble(v, CultureInfo.InvariantCulture) < Convert.ToDouble(targetVal, CultureInfo.InvariantCulture),
                        "contains" => (Convert.ToString(v, CultureInfo.InvariantCulture) ?? "").IndexOf(Convert.ToString(targetVal, CultureInfo.InvariantCulture) ?? "", StringComparison.Ordinal) >= 0,
                        _ => true
                    };
                }).ToList();
            }
            var groupBy = GetString(input, "groupBy");
            var groups = new Dictionary<string, List<Dictionary<string, object?>>>();
            foreach (var r in filtered)
            {
                var gKey = !string.IsNullOrEmpty(groupBy) ? (Convert.ToString(r.ContainsKey(groupBy) ? r[groupBy] : "null", CultureInfo.InvariantCulture) ?? "null") : "__all__";
                if (!groups.TryGetValue(gKey, out var lst)) { lst = new List<Dictionary<string, object?>>(); groups[gKey] = lst; }
                lst.Add(r);
            }
            var aggs = new List<(string field, string op)>();
            if (input.TryGetValue("aggregations", out var aEl) && aEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var a in aEl.EnumerateArray())
                    aggs.Add((a.GetProperty("field").GetString() ?? "*", a.GetProperty("op").GetString() ?? "count"));
            }
            if (aggs.Count == 0) aggs.Add(("*", "count"));
            var results = new List<Dictionary<string, object?>>();
            foreach (var g in groups)
            {
                var row = new Dictionary<string, object?>();
                if (!string.IsNullOrEmpty(groupBy)) row[groupBy] = g.Key;
                foreach (var (af, aop) in aggs)
                {
                    var label = $"{aop}_{af}";
                    if (aop == "count") row[label] = g.Value.Count;
                    else
                    {
                        var nums = g.Value.Where(x => x.ContainsKey(af) && x[af] != null).Select(x => Convert.ToDouble(x[af], CultureInfo.InvariantCulture)).ToList();
                        if (aop == "sum") row[label] = nums.Sum();
                        else if (aop == "avg") row[label] = nums.Count > 0 ? Math.Round(nums.Average(), 4) : 0;
                        else if (aop == "min") row[label] = nums.Count > 0 ? (object)nums.Min() : null;
                        else if (aop == "max") row[label] = nums.Count > 0 ? (object)nums.Max() : null;
                    }
                }
                results.Add(row);
            }
            return new { results, matchedRows = filtered.Count };
        }
    }
}
