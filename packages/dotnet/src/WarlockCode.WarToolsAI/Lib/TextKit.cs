using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace WarlockCode.WarToolsAI.Lib
{
    internal static class TextKit
    {
        public static double Round4(double x) => Math.Floor(x * 1e4 + 0.5) / 1e4;

        public static string FoldCase(string s)
        {
            var t = s.Normalize(NormalizationForm.FormKC).ToLowerInvariant().Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(t.Length);
            for (var i = 0; i < t.Length; i++)
            {
                var cat = CharUnicodeInfo.GetUnicodeCategory(t, i);
                if (char.IsSurrogatePair(t, i))
                {
                    sb.Append(t[i]).Append(t[i + 1]);
                    i++;
                    continue;
                }
                if (cat == UnicodeCategory.NonSpacingMark) continue;
                sb.Append(t[i] == '\u03c2' ? '\u03c3' : t[i]);
            }
            return sb.ToString();
        }

        private static bool IsLetterOrNumber(UnicodeCategory c)
        {
            switch (c)
            {
                case UnicodeCategory.UppercaseLetter:
                case UnicodeCategory.LowercaseLetter:
                case UnicodeCategory.TitlecaseLetter:
                case UnicodeCategory.ModifierLetter:
                case UnicodeCategory.OtherLetter:
                case UnicodeCategory.DecimalDigitNumber:
                case UnicodeCategory.LetterNumber:
                case UnicodeCategory.OtherNumber:
                    return true;
                default:
                    return false;
            }
        }

        public static List<string> Tokenize(string s)
        {
            var f = FoldCase(s);
            var outp = new List<string>();
            var cur = new StringBuilder();
            for (var i = 0; i < f.Length; i++)
            {
                var pair = char.IsSurrogatePair(f, i);
                var cat = CharUnicodeInfo.GetUnicodeCategory(f, i);
                if (IsLetterOrNumber(cat))
                {
                    cur.Append(f[i]);
                    if (pair) cur.Append(f[i + 1]);
                }
                else if (cur.Length > 0)
                {
                    outp.Add(cur.ToString());
                    cur.Clear();
                }
                if (pair) i++;
            }
            if (cur.Length > 0) outp.Add(cur.ToString());
            return outp;
        }

        public static double[] Bm25Scores(List<string> queryTokens, List<List<string>> docs, double k1 = 1.2, double b = 0.75)
        {
            var n = docs.Count;
            double total = 0;
            foreach (var d in docs) total += d.Count;
            var avgdl = total > 0 ? total / n : 1.0;
            var terms = new List<string>();
            foreach (var t in queryTokens) if (!terms.Contains(t)) terms.Add(t);
            var tfs = new List<Dictionary<string, int>>();
            foreach (var d in docs)
            {
                var m = new Dictionary<string, int>(StringComparer.Ordinal);
                foreach (var t in d) m[t] = (m.TryGetValue(t, out var v) ? v : 0) + 1;
                tfs.Add(m);
            }
            var df = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var term in terms)
            {
                var c = 0;
                foreach (var m in tfs) if (m.ContainsKey(term)) c++;
                df[term] = c;
            }
            var scores = new double[n];
            for (var i = 0; i < n; i++)
            {
                double score = 0;
                foreach (var term in terms)
                {
                    if (!tfs[i].TryGetValue(term, out var tf) || tf == 0) continue;
                    var nn = df[term];
                    var idf = Math.Log(1 + (n - nn + 0.5) / (nn + 0.5));
                    score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * docs[i].Count) / avgdl));
                }
                scores[i] = score;
            }
            return scores;
        }
    }
}
