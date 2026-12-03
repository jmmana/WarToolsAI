using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class MathTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("math.eval", ToolRegistry.Sync(Eval));
            map.Add("math.stats", ToolRegistry.Sync(Stats));
            map.Add("math.convert_unit", ToolRegistry.Sync(ConvertUnit));
        }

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

        private static object Eval(ToolContext c)
        {
            var input = c.Input;
            var val = EvaluateAst(GetString(input, "expression"));
            var prec = GetDouble(input, "precision");
            if (prec.HasValue)
            {
                var p = Math.Max(0, Math.Min((int)prec.Value, 12));
                var r = Math.Round(val, p, MidpointRounding.AwayFromZero);
                return new { result = r.ToString($"F{p}", CultureInfo.InvariantCulture), numeric = r };
            }
            return new { result = val.ToString(CultureInfo.InvariantCulture), numeric = val };
        }

        private static object Stats(ToolContext c)
        {
            var input = c.Input;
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

        private static object ConvertUnit(ToolContext c)
        {
            var input = c.Input;
            var value = GetDouble(input, "value") ?? throw new ToolExecutionException("INVALID_INPUT", "value, fromUnit, and toUnit are required.");
            var fromUnit = GetString(input, "fromUnit");
            var toUnit = GetString(input, "toUnit");
            if (string.IsNullOrEmpty(fromUnit) || string.IsNullOrEmpty(toUnit))
                throw new ToolExecutionException("INVALID_INPUT", "value, fromUnit, and toUnit are required.");
            var tempUnits = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "C", "F", "K" };
            if (tempUnits.Contains(fromUnit) && tempUnits.Contains(toUnit))
            {
                var f = fromUnit.ToUpperInvariant();
                var t = toUnit.ToUpperInvariant();
                var cel = f == "C" ? value : f == "F" ? (value - 32.0) * 5.0 / 9.0 : value - 273.15;
                var o = t == "C" ? cel : t == "F" ? cel * 9.0 / 5.0 + 32.0 : cel + 273.15;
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
