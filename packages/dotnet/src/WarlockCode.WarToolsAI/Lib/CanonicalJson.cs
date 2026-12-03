using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>Canonical JSON (JCS-style) over object graphs of dictionaries, lists and primitives.</summary>
    internal static class CanonicalJson
    {
        public static string Canonicalize(object value)
        {
            var sb = new StringBuilder();
            Write(sb, value);
            return sb.ToString();
        }

        public static string ArgsHash(IDictionary<string, object> input)
        {
            var copy = new Dictionary<string, object>(StringComparer.Ordinal);
            if (input != null)
                foreach (var kv in input)
                {
                    if (kv.Key == "sessionId" || kv.Key == "approvalId") continue;
                    copy[kv.Key] = kv.Value;
                }
            using (var sha = SHA256.Create())
            {
                var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(Canonicalize(copy)));
                var hex = new StringBuilder();
                foreach (var b in hash) hex.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                return hex.ToString().Substring(0, 16);
            }
        }

        private static void Write(StringBuilder sb, object v)
        {
            switch (v)
            {
                case null: sb.Append("null"); return;
                case bool b: sb.Append(b ? "true" : "false"); return;
                case string s: WriteString(sb, s); return;
                case double d: sb.Append(EsNumber(d)); return;
                case float f: sb.Append(EsNumber(f)); return;
                case decimal m: sb.Append(EsNumber((double)m)); return;
                case sbyte _: case byte _: case short _: case ushort _:
                case int _: case uint _: case long _: case ulong _:
                    var asDouble = Convert.ToDouble(v, CultureInfo.InvariantCulture);
                    if (Math.Abs(asDouble) > 9007199254740992d) sb.Append(EsNumber(asDouble));
                    else sb.Append(Convert.ToString(v, CultureInfo.InvariantCulture));
                    return;
                case IDictionary<string, object> dict:
                    var keys = dict.Keys.ToList();
                    keys.Sort(StringComparer.Ordinal);
                    sb.Append('{');
                    for (var i = 0; i < keys.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        WriteString(sb, keys[i]);
                        sb.Append(':');
                        Write(sb, dict[keys[i]]);
                    }
                    sb.Append('}');
                    return;
                case IEnumerable seq:
                    sb.Append('[');
                    var first = true;
                    foreach (var item in seq)
                    {
                        if (!first) sb.Append(',');
                        first = false;
                        Write(sb, item);
                    }
                    sb.Append(']');
                    return;
                default:
                    throw new ArgumentException("INVALID_INPUT: unsupported value type for canonical JSON.");
            }
        }

        private static void WriteString(StringBuilder sb, string s)
        {
            sb.Append('"');
            for (var idx = 0; idx < s.Length; idx++)
            {
                var c = s[idx];
                if (char.IsHighSurrogate(c) && idx + 1 < s.Length && char.IsLowSurrogate(s[idx + 1]))
                {
                    sb.Append(c).Append(s[idx + 1]);
                    idx++;
                    continue;
                }
                if (char.IsSurrogate(c))
                {
                    sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                    continue;
                }
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
        }

        private static string EsNumber(double v)
        {
            if (double.IsNaN(v) || double.IsInfinity(v))
                throw new ArgumentException("INVALID_INPUT: non-finite number cannot be canonicalized.");
            if (v == 0) return "0";
            var sign = v < 0 ? "-" : "";
            var r = Math.Abs(v).ToString("R", CultureInfo.InvariantCulture);
            var exp10 = 0;
            var eIdx = r.IndexOfAny(new[] { 'E', 'e' });
            if (eIdx >= 0)
            {
                exp10 = int.Parse(r.Substring(eIdx + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
                r = r.Substring(0, eIdx);
            }
            var dot = r.IndexOf('.');
            var pointPos = dot >= 0 ? dot : r.Length;
            var digits = r.Replace(".", "");
            var lead = 0;
            while (lead < digits.Length - 1 && digits[lead] == '0') lead++;
            digits = digits.Substring(lead);
            pointPos -= lead;
            digits = digits.TrimEnd('0');
            if (digits.Length == 0) return "0";
            var k = digits.Length;
            var n = pointPos + exp10;
            string body;
            if (k <= n && n <= 21) body = digits + new string('0', n - k);
            else if (0 < n && n <= 21) body = digits.Substring(0, n) + "." + digits.Substring(n);
            else if (-6 < n && n <= 0) body = "0." + new string('0', -n) + digits;
            else
            {
                var e = n - 1;
                var es = (e >= 0 ? "+" : "-") + Math.Abs(e).ToString(CultureInfo.InvariantCulture);
                body = k == 1 ? digits + "e" + es : digits.Substring(0, 1) + "." + digits.Substring(1) + "e" + es;
            }
            return sign + body;
        }
    }
}
