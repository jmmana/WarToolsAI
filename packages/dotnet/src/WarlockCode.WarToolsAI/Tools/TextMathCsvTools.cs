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

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TextTools
    {
        private static bool LuhnValid(string digits)
        {
            var sum = 0;
            var alt = false;
            for (var i = digits.Length - 1; i >= 0; i--)
            {
                var n = digits[i] - '0';
                if (alt)
                {
                    n *= 2;
                    if (n > 9) n -= 9;
                }
                sum += n;
                alt = !alt;
            }
            return sum % 10 == 0;
        }

        public static object Execute(string toolName, Dictionary<string, JsonElement> input)
        {
            switch (toolName)
            {
                case "text.chunk":
                {
                    var text = ToolDispatcher.GetString(input, "text");
                    var maxChars = Math.Max(20, (int)(ToolDispatcher.GetDouble(input, "maxChars") ?? 500));
                    var overlap = Math.Max(0, Math.Min((int)(ToolDispatcher.GetDouble(input, "overlapChars") ?? 0), maxChars / 2));
                    var strategy = ToolDispatcher.GetString(input, "strategy", "paragraph");
                    var units = strategy switch
                    {
                        "markdown" => Regex.Split(text, @"(?=^#{1,6}\s)", RegexOptions.Multiline).Where(u => !string.IsNullOrEmpty(u)).ToArray(),
                        "sentence" => Regex.Split(text, @"(?<=[.!?])\s+").Where(u => !string.IsNullOrEmpty(u)).ToArray(),
                        _ => Regex.Split(text, @"\n{2,}").Where(u => !string.IsNullOrEmpty(u)).ToArray()
                    };
                    var chunks = new List<object>();
                    var buf = "";
                    foreach (var unit in units)
                    {
                        if (buf.Length + unit.Length + 1 <= maxChars)
                        {
                            buf = string.IsNullOrEmpty(buf) ? unit : $"{buf}\n{unit}";
                        }
                        else
                        {
                            if (!string.IsNullOrEmpty(buf)) chunks.Add(new { index = chunks.Count, text = buf, charCount = buf.Length });
                            var tail = overlap > 0 && buf.Length > 0 ? buf.Substring(Math.Max(0, buf.Length - overlap)) : "";
                            var next = string.IsNullOrEmpty(tail) ? unit : $"{tail}\n{unit}";
                            buf = next.Length > maxChars ? next.Substring(0, maxChars) : next;
                        }
                    }
                    if (!string.IsNullOrEmpty(buf)) chunks.Add(new { index = chunks.Count, text = buf, charCount = buf.Length });
                    return new { chunks, totalChunks = chunks.Count };
                }
                case "text.regex_extract":
                {
                    var text = ToolDispatcher.GetString(input, "text");
                    if (text.Length > 100000) text = text.Substring(0, 100000);
                    var pattern = ToolDispatcher.GetString(input, "pattern");
                    if (string.IsNullOrEmpty(pattern)) throw new ToolExecutionException("INVALID_INPUT", "pattern is required.");
                    var flags = ToolDispatcher.GetString(input, "flags", "g");
                    var opts = RegexOptions.None;
                    if (flags.IndexOf('i') >= 0) opts |= RegexOptions.IgnoreCase;
                    if (flags.IndexOf('m') >= 0) opts |= RegexOptions.Multiline;
                    if (flags.IndexOf('s') >= 0) opts |= RegexOptions.Singleline;
                    Regex rx;
                    try { rx = new Regex(pattern, opts); }
                    catch { throw new ToolExecutionException("INVALID_REGEX", "Invalid regular expression pattern."); }
                    var maxMatches = Math.Min((int)(ToolDispatcher.GetDouble(input, "maxMatches") ?? 50), 200);
                    var list = new List<object>();
                    foreach (Match m in rx.Matches(text))
                    {
                        if (list.Count >= maxMatches) break;
                        var groups = new List<string>();
                        for (var i = 1; i < m.Groups.Count; i++) groups.Add(m.Groups[i].Value ?? "");
                        list.Add(new { fullMatch = m.Value, groups, index = m.Index });
                    }
                    return new { matches = list, count = list.Count };
                }
                case "text.count_tokens_approx":
                {
                    if (!input.TryGetValue("text", out var textEl) || textEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "text must be a string.");
                    var text = ToolDispatcher.GetString(input, "text");
                    var chars = text.Length;
                    var words = string.IsNullOrWhiteSpace(text) ? 0 : Regex.Split(text.Trim(), @"\s+").Length;
                    var lines = string.IsNullOrEmpty(text) ? 0 : text.Replace("\r\n", "\n").Split('\n').Length;
                    return new { approxTokens = Math.Max(words > 0 ? 1 : 0, (int)Math.Ceiling(chars / 4.0)), words, lines, chars };
                }
                case "text.diff":
                {
                    if (!input.TryGetValue("original", out var originalEl) || originalEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "original must be a string.");
                    if (!input.TryGetValue("updated", out var updatedEl) || updatedEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "updated must be a string.");
                    var a = ToolDispatcher.GetString(input, "original").Split('\n');
                    var b = ToolDispatcher.GetString(input, "updated").Split('\n');
                    var lines = new List<string> { "--- original", "+++ updated" };
                    int additions = 0, deletions = 0;
                    for (var i = 0; i < Math.Max(a.Length, b.Length); i++)
                    {
                        var va = i < a.Length ? a[i] : null;
                        var vb = i < b.Length ? b[i] : null;
                        if (va == vb) { if (va != null) lines.Add($" {va}"); }
                        else
                        {
                            if (va != null) { lines.Add($"-{va}"); deletions++; }
                            if (vb != null) { lines.Add($"+{vb}"); additions++; }
                        }
                    }
                    return new { unifiedDiff = string.Join("\n", lines), additions, deletions };
                }
                case "text.redact_pii":
                {
                    if (!input.TryGetValue("text", out var textEl) || textEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "text must be a string.");
                    var text = ToolDispatcher.GetString(input, "text");
                    var allowed = new HashSet<string>(new[] { "email", "phone", "card", "ip", "secret" });
                    if (input.TryGetValue("types", out var tEl) && tEl.ValueKind == JsonValueKind.Array && tEl.GetArrayLength() > 0)
                        allowed = new HashSet<string>(tEl.EnumerateArray().Select(x => x.GetString() ?? ""));
                    var detected = new List<string>();
                    var count = 0;
                    void Mark(string kind) { if (!detected.Contains(kind)) detected.Add(kind); count++; }

                    if (allowed.Contains("email"))
                        text = Regex.Replace(text, @"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", _ => { Mark("email"); return "[REDACTED_EMAIL]"; });
                    if (allowed.Contains("secret"))
                        text = Regex.Replace(text, @"\b(?:sk_(?:live|test)_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{16,})\b", _ => { Mark("secret"); return "[REDACTED_SECRET]"; });
                    if (allowed.Contains("card"))
                        text = Regex.Replace(text, @"\b(?:\d[ -]*?){13,19}\b", m =>
                        {
                            var digits = Regex.Replace(m.Value, @"\D", "");
                            if (digits.Length >= 13 && digits.Length <= 19 && LuhnValid(digits)) { Mark("card"); return "[REDACTED_CARD]"; }
                            return m.Value;
                        });
                    if (allowed.Contains("ip"))
                        text = Regex.Replace(text, @"\b(?:\d{1,3}\.){3}\d{1,3}\b", m =>
                        {
                            if (m.Value.Split('.').All(p => int.TryParse(p, out var n) && n <= 255)) { Mark("ip"); return "[REDACTED_IP]"; }
                            return m.Value;
                        });
                    if (allowed.Contains("phone"))
                        text = Regex.Replace(text, @"(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}", _ => { Mark("phone"); return "[REDACTED_PHONE]"; });
                    return new { redactedText = text, findingsCount = count, typesDetected = detected };
                }
                default:
                {
                    var template = ToolDispatcher.GetString(input, "template");
                    var strict = ToolDispatcher.GetBool(input, "strict");
                    var vars = input.TryGetValue("variables", out var vEl) && vEl.ValueKind == JsonValueKind.Object
                        ? vEl.EnumerateObject().ToDictionary(p => p.Name, p => ToolDispatcher.ElementToObject(p.Value))
                        : new Dictionary<string, object?>();
                    var missing = new List<string>();
                    var rendered = Regex.Replace(template, @"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}", m =>
                    {
                        var key = m.Groups[1].Value;
                        if (vars.TryGetValue(key, out var val) && val != null) return Convert.ToString(val, CultureInfo.InvariantCulture) ?? "";
                        missing.Add(key);
                        return "";
                    });
                    if (strict && missing.Count > 0)
                        throw new ToolExecutionException("MISSING_TEMPLATE_VARIABLES", $"Missing template variables: {string.Join(", ", missing)}");
                    return new { rendered, missingVariables = missing };
                }
            }
        }
    }

    internal static class MathTools
    {
        private static double EvaluateAst(string expression)
        {
            var src = expression.Trim();
            if (string.IsNullOrEmpty(src)) throw new ToolExecutionException("EXPRESSION_ERROR", "Expression cannot be empty.");
            var pos = 0;
            void SkipWs() { while (pos < src.Length && char.IsWhiteSpace(src[pos])) pos++; }
            char? Peek() { SkipWs(); return pos < src.Length ? src[pos] : (char?)null; }
            double ParseExpr() => ParseAddSub();
            double ParseAddSub()
            {
                var left = ParseMulDiv();
                while (true)
                {
                    var ch = Peek();
                    if (ch == '+') { pos++; left += ParseMulDiv(); }
                    else if (ch == '-') { pos++; left -= ParseMulDiv(); }
                    else break;
                }
                return left;
            }
            double ParseMulDiv()
            {
                var left = ParsePower();
                while (true)
                {
                    var ch = Peek();
                    if (ch == '*') { pos++; left *= ParsePower(); }
                    else if (ch == '/') { pos++; var d = ParsePower(); if (d == 0) throw new ToolExecutionException("DIVISION_BY_ZERO", "Division by zero."); left /= d; }
                    else if (ch == '%') { pos++; var d = ParsePower(); if (d == 0) throw new ToolExecutionException("DIVISION_BY_ZERO", "Modulo by zero."); left %= d; }
                    else break;
                }
                return left;
            }
            double ParsePower()
            {
                var b = ParseUnary();
                if (Peek() == '^') { pos++; return Math.Pow(b, ParsePower()); }
                return b;
            }
            double ParseUnary()
            {
                var ch = Peek();
                if (ch == '-') { pos++; return -ParseUnary(); }
                if (ch == '+') { pos++; return ParseUnary(); }
                return ParsePrimary();
            }
            double ParsePrimary()
            {
                var ch = Peek();
                if (ch == '(')
                {
                    pos++;
                    var val = ParseExpr();
                    if (Peek() != ')') throw new ToolExecutionException("EXPRESSION_ERROR", "Missing closing parenthesis.");
                    pos++;
                    return val;
                }
                if (ch.HasValue && (char.IsDigit(ch.Value) || ch.Value == '.'))
                {
                    var start = pos;
                    while (pos < src.Length && (char.IsDigit(src[pos]) || src[pos] == '.')) pos++;
                    if (!double.TryParse(src.Substring(start, pos - start), NumberStyles.Float, CultureInfo.InvariantCulture, out var num))
                        throw new ToolExecutionException("EXPRESSION_ERROR", "Invalid number literal.");
                    return num;
                }
                if (ch.HasValue && (char.IsLetter(ch.Value) || ch.Value == '_'))
                {
                    var start = pos;
                    while (pos < src.Length && (char.IsLetterOrDigit(src[pos]) || src[pos] == '_')) pos++;
                    var ident = src.Substring(start, pos - start).ToLowerInvariant();
                    if (ident == "pi") return Math.PI;
                    if (ident == "e") return Math.E;
                    if (Peek() != '(') throw new ToolExecutionException("EXPRESSION_ERROR", $"Unknown identifier \"{ident}\".");
                    pos++;
                    var args = new List<double>();
                    if (Peek() != ')')
                    {
                        while (true)
                        {
                            args.Add(ParseExpr());
                            if (Peek() == ',') pos++;
                            else break;
                        }
                    }
                    if (Peek() != ')') throw new ToolExecutionException("EXPRESSION_ERROR", $"Expected \")\" after {ident}.");
                    pos++;
                    return ident switch
                    {
                        "round" => Math.Round(args[0], args.Count > 1 ? (int)args[1] : 0, MidpointRounding.AwayFromZero),
                        "ceil" => Math.Ceiling(args[0]),
                        "floor" => Math.Floor(args[0]),
                        "sqrt" => args[0] < 0 ? throw new ToolExecutionException("EXPRESSION_ERROR", "sqrt input must be non-negative.") : Math.Sqrt(args[0]),
                        "abs" => Math.Abs(args[0]),
                        "min" => args.Min(),
                        "max" => args.Max(),
                        _ => throw new ToolExecutionException("EXPRESSION_ERROR", $"Unsupported function \"{ident}\".")
                    };
                }
                throw new ToolExecutionException("EXPRESSION_ERROR", "Unexpected expression token.");
            }

            var res = ParseExpr();
            SkipWs();
            if (pos < src.Length) throw new ToolExecutionException("EXPRESSION_ERROR", $"Unexpected token \"{src.Substring(pos)}\".");
            return res;
        }

        public static object Execute(string toolName, Dictionary<string, JsonElement> input)
        {
            switch (toolName)
            {
                case "math.eval":
                {
                    var val = EvaluateAst(ToolDispatcher.GetString(input, "expression"));
                    var prec = ToolDispatcher.GetDouble(input, "precision");
                    if (prec.HasValue)
                    {
                        var p = Math.Max(0, Math.Min((int)prec.Value, 12));
                        var r = Math.Round(val, p, MidpointRounding.AwayFromZero);
                        return new { result = r.ToString($"F{p}", CultureInfo.InvariantCulture), numeric = r };
                    }
                    return new { result = val.ToString(CultureInfo.InvariantCulture), numeric = val };
                }
                case "math.stats":
                {
                    if (!input.TryGetValue("values", out var arrEl) || arrEl.ValueKind != JsonValueKind.Array || arrEl.GetArrayLength() == 0)
                        throw new ToolExecutionException("INVALID_INPUT", "values must be a non-empty number array.");
                    var nums = arrEl.EnumerateArray().Select(e => e.GetDouble()).OrderBy(x => x).ToList();
                    var count = nums.Count;
                    var sum = nums.Sum();
                    var mean = sum / count;
                    var mid = count / 2;
                    var median = count % 2 == 0 ? (nums[mid - 1] + nums[mid]) / 2.0 : nums[mid];
                    var variance = nums.Sum(v => Math.Pow(v - mean, 2)) / count;
                    var p95Idx = Math.Min(count - 1, (int)Math.Ceiling(0.95 * count) - 1);
                    return new
                    {
                        count,
                        sum = Math.Round(sum, 6),
                        mean = Math.Round(mean, 6),
                        median,
                        min = nums[0],
                        max = nums[count - 1],
                        stdDev = Math.Round(Math.Sqrt(variance), 6),
                        p95 = nums[p95Idx]
                    };
                }
                default:
                {
                    var value = ToolDispatcher.GetDouble(input, "value") ?? throw new ToolExecutionException("INVALID_INPUT", "value, fromUnit, and toUnit are required.");
                    var fromUnit = ToolDispatcher.GetString(input, "fromUnit");
                    var toUnit = ToolDispatcher.GetString(input, "toUnit");
                    if (string.IsNullOrEmpty(fromUnit) || string.IsNullOrEmpty(toUnit))
                        throw new ToolExecutionException("INVALID_INPUT", "value, fromUnit, and toUnit are required.");
                    var tempUnits = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "C", "F", "K" };
                    if (tempUnits.Contains(fromUnit) && tempUnits.Contains(toUnit))
                    {
                        var f = fromUnit.ToUpperInvariant();
                        var t = toUnit.ToUpperInvariant();
                        var c = f == "C" ? value : f == "F" ? (value - 32.0) * 5.0 / 9.0 : value - 273.15;
                        var o = t == "C" ? c : t == "F" ? c * 9.0 / 5.0 + 32.0 : c + 273.15;
                        return new { value = Math.Round(o, 6), unit = toUnit };
                    }
                    var tables = new[]
                    {
                        new Dictionary<string, double> { ["m"] = 1, ["km"] = 1000, ["cm"] = 0.01, ["mm"] = 0.001, ["mi"] = 1609.344, ["ft"] = 0.3048, ["in"] = 0.0254 },
                        new Dictionary<string, double> { ["kg"] = 1, ["g"] = 0.001, ["mg"] = 1e-6, ["lb"] = 0.45359237, ["oz"] = 0.028349523125 },
                        new Dictionary<string, double> { ["s"] = 1, ["ms"] = 0.001, ["min"] = 60, ["h"] = 3600, ["d"] = 86400 },
                        new Dictionary<string, double> { ["B"] = 1, ["KB"] = 1000, ["MB"] = 1e6, ["GB"] = 1e9, ["TB"] = 1e12, ["KiB"] = 1024, ["MiB"] = Math.Pow(1024, 2), ["GiB"] = Math.Pow(1024, 3), ["TiB"] = Math.Pow(1024, 4) }
                    };
                    var grp = tables.FirstOrDefault(tbl => tbl.ContainsKey(fromUnit) && tbl.ContainsKey(toUnit));
                    if (grp == null) throw new ToolExecutionException("UNSUPPORTED_UNIT", $"Cannot convert \"{fromUnit}\" to \"{toUnit}\".");
                    return new { value = Math.Round(value * grp[fromUnit] / grp[toUnit], 6), unit = toUnit };
                }
            }
        }
    }

    internal static class CsvTools
    {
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
                    var c = line[i];
                    if (c == '"')
                    {
                        if (inQ && i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; }
                        else inQ = !inQ;
                    }
                    else if (c == delim && !inQ) { outList.Add(sb.ToString().Trim()); sb.Clear(); }
                    else sb.Append(c);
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

        public static object Execute(string toolName, Dictionary<string, JsonElement> input)
        {
            var csvText = ToolDispatcher.GetString(input, "csvText");
            if ((toolName == "csv.summarize" || toolName == "csv.filter_aggregate") &&
                (!input.TryGetValue("csvText", out var csvEl) || csvEl.ValueKind != JsonValueKind.String))
                throw new ToolExecutionException("INVALID_INPUT", "csvText is required and must be a string.");
            switch (toolName)
            {
                case "csv.parse":
                {
                    var delim = ToolDispatcher.GetString(input, "delimiter");
                    var (headers, rows) = ParseCsv(csvText, string.IsNullOrEmpty(delim) ? null : delim);
                    var offset = Math.Max(0, (int)(ToolDispatcher.GetDouble(input, "offset") ?? 0));
                    var limit = Math.Max(1, Math.Min((int)(ToolDispatcher.GetDouble(input, "limit") ?? 100), 500));
                    var sliced = rows.Skip(offset).Take(limit).ToList();
                    return new { headers, rows = sliced, totalRows = rows.Count, returnedRows = sliced.Count };
                }
                case "csv.summarize":
                {
                    var sampleSize = Math.Max(1, Math.Min((int)(ToolDispatcher.GetDouble(input, "sampleSize") ?? 5), 20));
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
                default:
                {
                    var (_, rows) = ParseCsv(csvText, null);
                    var filtered = rows;
                    if (input.TryGetValue("filter", out var flt) && flt.ValueKind == JsonValueKind.Object && flt.TryGetProperty("field", out var fProp))
                    {
                        var field = fProp.GetString() ?? "";
                        var op = flt.TryGetProperty("op", out var oP) ? oP.GetString() : "";
                        var targetVal = flt.TryGetProperty("value", out var vP) ? ToolDispatcher.ElementToObject(vP) : null;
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
                    var groupBy = ToolDispatcher.GetString(input, "groupBy");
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
    }
}
