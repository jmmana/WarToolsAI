using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>Code point helpers, case folding and character classes (UTF-16 native offsets).
    /// Categories come from CharUnicodeInfo (Node uses single-character \p{..} tests, Python unicodedata);
    /// results depend on each runtime's Unicode version, so shared vectors use only long-assigned code points.</summary>
    internal static class UnicodeKit
    {
        public static int[] CodePoints(string s)
        {
            var l = new List<int>(s.Length);
            for (var i = 0; i < s.Length; i++)
            {
                var c = s[i];
                if (char.IsHighSurrogate(c) && i + 1 < s.Length && char.IsLowSurrogate(s[i + 1]))
                {
                    l.Add(char.ConvertToUtf32(c, s[i + 1]));
                    i++;
                }
                else l.Add(c);
            }
            return l.ToArray();
        }

        public static string FromCodePoints(IEnumerable<int> cps)
        {
            var sb = new StringBuilder();
            foreach (var cp in cps)
            {
                if (cp >= 0x10000 && cp <= 0x10FFFF) sb.Append(char.ConvertFromUtf32(cp));
                else sb.Append((char)cp);
            }
            return sb.ToString();
        }

        public static int CpLength(string s) => CodePoints(s).Length;

        public static string CpSlice(string s, int start = 0, int? end = null)
        {
            var cps = CodePoints(s);
            var n = cps.Length;
            var a = Math.Max(0, Math.Min(start, n));
            var b = end.HasValue ? Math.Max(0, Math.Min(end.Value, n)) : n;
            return a < b ? FromCodePoints(cps.Skip(a).Take(b - a)) : string.Empty;
        }

        public static int NativeToCp(string s, int nativeIndex)
        {
            var idx = Math.Max(0, Math.Min(nativeIndex, s.Length));
            return CodePoints(s.Substring(0, idx)).Length;
        }

        public static int CpToNative(string s, int cpIndex)
        {
            var cps = CodePoints(s);
            var n = Math.Max(0, Math.Min(cpIndex, cps.Length));
            var units = 0;
            for (var i = 0; i < n; i++) units += cps[i] > 0xFFFF ? 2 : 1;
            return units;
        }

        public static int CompareCodePoints(string a, string b)
        {
            var x = CodePoints(a);
            var y = CodePoints(b);
            var n = Math.Min(x.Length, y.Length);
            for (var i = 0; i < n; i++)
            {
                if (x[i] != y[i]) return x[i] < y[i] ? -1 : 1;
            }
            return x.Length == y.Length ? 0 : (x.Length < y.Length ? -1 : 1);
        }

        /// <summary>NFKC, lower (invariant), NFD, drop Mn, final sigma to sigma.</summary>
        public static string FoldCase(string s)
        {
            var t = s.Normalize(NormalizationForm.FormKC).Replace("\u0130", "i").ToLowerInvariant().Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(t.Length);
            for (var i = 0; i < t.Length; i++)
            {
                var len = (char.IsHighSurrogate(t[i]) && i + 1 < t.Length && char.IsLowSurrogate(t[i + 1])) ? 2 : 1;
                if (CharUnicodeInfo.GetUnicodeCategory(t, i) != UnicodeCategory.NonSpacingMark) sb.Append(t, i, len);
                i += len - 1;
            }
            return sb.ToString().Replace('\u03c2', '\u03c3');
        }

        public static string CharClass(int cp)
        {
            if (cp == 0x85 || (cp >= 9 && cp <= 13)) return "space";
            if (cp < 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return "other";
            switch (CharUnicodeInfo.GetUnicodeCategory(char.ConvertFromUtf32(cp), 0))
            {
                case UnicodeCategory.UppercaseLetter:
                case UnicodeCategory.LowercaseLetter:
                case UnicodeCategory.TitlecaseLetter:
                case UnicodeCategory.ModifierLetter:
                case UnicodeCategory.OtherLetter:
                    return "letter";
                case UnicodeCategory.NonSpacingMark:
                case UnicodeCategory.SpacingCombiningMark:
                case UnicodeCategory.EnclosingMark:
                    return "mark";
                case UnicodeCategory.DecimalDigitNumber:
                    return "digit";
                case UnicodeCategory.SpaceSeparator:
                case UnicodeCategory.LineSeparator:
                case UnicodeCategory.ParagraphSeparator:
                    return "space";
                case UnicodeCategory.ConnectorPunctuation:
                case UnicodeCategory.DashPunctuation:
                case UnicodeCategory.OpenPunctuation:
                case UnicodeCategory.ClosePunctuation:
                case UnicodeCategory.InitialQuotePunctuation:
                case UnicodeCategory.FinalQuotePunctuation:
                case UnicodeCategory.OtherPunctuation:
                    return "punct";
                case UnicodeCategory.MathSymbol:
                case UnicodeCategory.CurrencySymbol:
                case UnicodeCategory.ModifierSymbol:
                case UnicodeCategory.OtherSymbol:
                    return "symbol";
                default:
                    return "other";
            }
        }
    }

    internal static class NumKit
    {
        /// <summary>floor(x*1e4+0.5)/1e4, never -0. Throws on non-finite input.</summary>
        public static double Round4(double x)
        {
            if (double.IsNaN(x) || double.IsInfinity(x)) throw new ArgumentException("round4 requires a finite number");
            var r = Math.Floor(x * 1e4 + 0.5) / 1e4;
            return r == 0 ? 0.0 : r;
        }

        /// <summary>Stable sort (List.Sort is unstable): ties are broken by original index.</summary>
        public static List<T> StableSort<T>(IEnumerable<T> items, Comparison<T> cmp)
        {
            var list = new List<KeyValuePair<int, T>>();
            var i = 0;
            foreach (var it in items) list.Add(new KeyValuePair<int, T>(i++, it));
            list.Sort((x, y) =>
            {
                var c = cmp(x.Value, y.Value);
                return c != 0 ? c : x.Key.CompareTo(y.Key);
            });
            return list.Select(p => p.Value).ToList();
        }

        public static double Jaccard(IEnumerable<string> a, IEnumerable<string> b)
        {
            var sa = new HashSet<string>(a, StringComparer.Ordinal);
            var sb = new HashSet<string>(b, StringComparer.Ordinal);
            var inter = sa.Count(x => sb.Contains(x));
            var union = sa.Count + sb.Count - inter;
            return union == 0 ? 0.0 : Round4((double)inter / union);
        }
    }
}
