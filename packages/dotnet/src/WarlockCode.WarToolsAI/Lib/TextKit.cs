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
        private static readonly HashSet<string> Abbreviations = new HashSet<string>(StringComparer.Ordinal)
        {
            "dr", "dra", "sr", "sra", "srta", "mr", "mrs", "ms", "prof", "ing", "lic", "vs", "fig", "eg", "ie",
            "e.g", "i.e", "u.s", "u.k", "st", "jr", "inc", "ltd", "co", "cap", "pag", "pp", "aprox", "dept",
        };
        private const string Terminators = ".!?\u2026";
        private const string Closers = ")]}\"'\u00bb\u201d\u2019";
        private const string Openers = "([{\"'\u00ab\u201c\u2018";
        private const string Ws = " \t\n\r\f\v\u00a0\u2028\u2029";

        private static bool IsWs(char c) => Ws.IndexOf(c) >= 0;

        public static int CodePointCount(string s)
        {
            var n = 0;
            for (var i = 0; i < s.Length; i++) if (!char.IsLowSurrogate(s[i])) n++;
            return n;
        }

        public static List<string> SplitSentences(string text)
        {
            var outp = new List<string>();
            void Push(int a, int b)
            {
                var s = a;
                var e = b;
                while (s < e && IsWs(text[s])) s++;
                while (e > s && IsWs(text[e - 1])) e--;
                if (e > s) outp.Add(text.Substring(s, e - s));
            }
            var n = text.Length;
            var start = 0;
            var i = 0;
            while (i < n)
            {
                var c = text[i];
                if (Terminators.IndexOf(c) >= 0)
                {
                    var j = i;
                    while (j < n && Terminators.IndexOf(text[j]) >= 0) j++;
                    var k = j;
                    while (k < n && Closers.IndexOf(text[k]) >= 0) k++;
                    if (k >= n || IsWs(text[k]))
                    {
                        var boundary = true;
                        if (c == '.' && j == i + 1)
                        {
                            var t = i;
                            while (t > 0 && !IsWs(text[t - 1])) t--;
                            var s = t;
                            while (s < i && Openers.IndexOf(text[s]) >= 0) s++;
                            var tok = FoldCase(text.Substring(s, i - s));
                            if (Abbreviations.Contains(tok) || (tok.Length == 1 && tok[0] >= 'a' && tok[0] <= 'z')) boundary = false;
                        }
                        if (boundary)
                        {
                            Push(start, k);
                            start = k;
                        }
                    }
                    i = k;
                }
                else if (c == '\n')
                {
                    var j = i + 1;
                    var count = 1;
                    while (j < n && IsWs(text[j]))
                    {
                        if (text[j] == '\n') count++;
                        j++;
                    }
                    if (count >= 2)
                    {
                        Push(start, i);
                        start = j;
                    }
                    i = j;
                }
                else i++;
            }
            Push(start, n);
            return outp;
        }

        private sealed class SparseVec
        {
            public List<string> Terms = new List<string>();
            public Dictionary<string, double> W = new Dictionary<string, double>(StringComparer.Ordinal);
            public double Norm;
        }

        private static SparseVec MakeVec(List<string> tokens, Dictionary<string, double> idf)
        {
            var tf = new Dictionary<string, int>(StringComparer.Ordinal);
            var v = new SparseVec();
            foreach (var t in tokens)
            {
                if (!idf.ContainsKey(t)) continue;
                if (!tf.ContainsKey(t)) v.Terms.Add(t);
                tf[t] = (tf.TryGetValue(t, out var c) ? c : 0) + 1;
            }
            double sq = 0;
            foreach (var t in v.Terms)
            {
                var x = tf[t] * idf[t];
                v.W[t] = x;
                sq += x * x;
            }
            v.Norm = Math.Sqrt(sq);
            return v;
        }

        private static double Cosine(SparseVec a, SparseVec b)
        {
            if (a.Norm == 0 || b.Norm == 0) return 0;
            double dot = 0;
            foreach (var t in a.Terms)
                if (b.W.TryGetValue(t, out var y)) dot += a.W[t] * y;
            return dot / (a.Norm * b.Norm);
        }

        public static double[] SentenceScores(List<string> sentences, string? query)
        {
            var docs = new List<List<string>>();
            foreach (var s in sentences) docs.Add(Tokenize(s));
            var n = docs.Count;
            var df = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var d in docs)
                foreach (var t in new HashSet<string>(d, StringComparer.Ordinal))
                    df[t] = (df.TryGetValue(t, out var c) ? c : 0) + 1;
            var idf = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (var kv in df) idf[kv.Key] = Math.Log((1.0 + n) / (1.0 + kv.Value)) + 1;
            var vecs = new List<SparseVec>();
            foreach (var d in docs) vecs.Add(MakeVec(d, idf));
            var q = query == null ? null : MakeVec(Tokenize(query), idf);
            var useQ = q != null && q.Terms.Count > 0;
            var res = new double[n];
            for (var i = 0; i < n; i++)
            {
                double central = 0;
                for (var j = 0; j < n; j++) if (j != i) central += Cosine(vecs[i], vecs[j]);
                if (n > 1) central /= n - 1;
                res[i] = useQ ? 0.5 * central + 0.5 * Cosine(vecs[i], q!) : central;
            }
            return res;
        }
    }
}
