using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>Canonical JSON (JCS-style): keys sorted by UTF-16 code units, ES number format, no non-ASCII escaping.</summary>
    internal static class CanonicalJson
    {
        public static string Canonicalize(JsonElement el)
        {
            var sb = new StringBuilder();
            Write(sb, el);
            return sb.ToString();
        }

        /// <summary>Compatibility overload: arbitrary values are serialized to JSON first, then canonicalized.</summary>
        public static string Canonicalize(object? value)
        {
            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(value));
            return Canonicalize(doc.RootElement);
        }

        /// <summary>Compatibility overload for object-valued argument maps.</summary>
        public static string ArgsHash(IDictionary<string, object?> input)
        {
            var map = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
            foreach (var kv in input)
            {
                using var doc = JsonDocument.Parse(JsonSerializer.Serialize(kv.Value));
                map[kv.Key] = doc.RootElement.Clone();
            }
            return ArgsHash(map);
        }

        public static string ArgsHash(IDictionary<string, JsonElement> input)
        {
            var sb = new StringBuilder("{");
            var first = true;
            foreach (var key in input.Keys.Where(k => k != "sessionId" && k != "approvalId").OrderBy(k => k, StringComparer.Ordinal))
            {
                if (!first) sb.Append(',');
                first = false;
                WriteString(sb, key);
                sb.Append(':');
                Write(sb, input[key]);
            }
            sb.Append('}');
            using var sha = SHA256.Create();
            var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(sb.ToString()));
            return BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant().Substring(0, 16);
        }

        private static void Write(StringBuilder sb, JsonElement el)
        {
            switch (el.ValueKind)
            {
                case JsonValueKind.Object:
                    sb.Append('{');
                    var first = true;
                    foreach (var p in el.EnumerateObject().OrderBy(p => p.Name, StringComparer.Ordinal))
                    {
                        if (!first) sb.Append(',');
                        first = false;
                        WriteString(sb, p.Name);
                        sb.Append(':');
                        Write(sb, p.Value);
                    }
                    sb.Append('}');
                    break;
                case JsonValueKind.Array:
                    sb.Append('[');
                    var i = 0;
                    foreach (var item in el.EnumerateArray())
                    {
                        if (i++ > 0) sb.Append(',');
                        Write(sb, item);
                    }
                    sb.Append(']');
                    break;
                case JsonValueKind.String: WriteString(sb, el.GetString() ?? ""); break;
                case JsonValueKind.Number: sb.Append(Number(el.GetDouble())); break;
                case JsonValueKind.True: sb.Append("true"); break;
                case JsonValueKind.False: sb.Append("false"); break;
                default: sb.Append("null"); break;
            }
        }

        private static void WriteString(StringBuilder sb, string s)
        {
            sb.Append('"');
            for (var i = 0; i < s.Length; i++)
            {
                var ch = s[i];
                switch (ch)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (ch < 0x20)
                            sb.Append("\\u").Append(((int)ch).ToString("x4", CultureInfo.InvariantCulture));
                        else if (char.IsHighSurrogate(ch) && i + 1 < s.Length && char.IsLowSurrogate(s[i + 1]))
                        {
                            sb.Append(ch).Append(s[i + 1]);
                            i++;
                        }
                        else if (char.IsSurrogate(ch))
                            sb.Append("\\u").Append(((int)ch).ToString("x4", CultureInfo.InvariantCulture));
                        else
                            sb.Append(ch);
                        break;
                }
            }
            sb.Append('"');
        }

        /// <summary>ECMAScript Number::toString.</summary>
        internal static string Number(double d)
        {
            if (double.IsNaN(d) || double.IsInfinity(d))
                throw new WarlockCode.WarToolsAI.ToolExecutionException("INVALID_INPUT", "Non-finite number cannot be canonicalized.", false);
            if (d == 0) return "0";
            var neg = d < 0;
            if (neg) d = -d;
            var s = d.ToString("R", CultureInfo.InvariantCulture);
            var exp = 0;
            var mant = s;
            var ei = s.IndexOfAny(new[] { 'E', 'e' });
            if (ei >= 0)
            {
                exp = int.Parse(s.Substring(ei + 1), CultureInfo.InvariantCulture);
                mant = s.Substring(0, ei);
            }
            var dot = mant.IndexOf('.');
            var intPart = dot >= 0 ? mant.Substring(0, dot) : mant;
            var frac = dot >= 0 ? mant.Substring(dot + 1) : "";
            var digits = intPart + frac;
            var n = intPart.Length + exp;
            var lead = 0;
            while (lead < digits.Length - 1 && digits[lead] == '0') lead++;
            digits = digits.Substring(lead);
            n -= lead;
            digits = digits.TrimEnd('0');
            if (digits.Length == 0) digits = "0";
            var k = digits.Length;
            string body;
            if (k <= n && n <= 21) body = digits + new string('0', n - k);
            else if (0 < n && n <= 21) body = digits.Substring(0, n) + "." + digits.Substring(n);
            else if (-6 < n && n <= 0) body = "0." + new string('0', -n) + digits;
            else
            {
                var e = n - 1;
                var es = (e < 0 ? "-" : "+") + Math.Abs(e).ToString(CultureInfo.InvariantCulture);
                body = k == 1 ? digits + "e" + es : digits.Substring(0, 1) + "." + digits.Substring(1) + "e" + es;
            }
            return neg ? "-" + body : body;
        }
    }
}
