using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>Deterministic log template clustering (Drain-lite). Mirrors the Node and Python implementations.</summary>
    internal static class LogTemplate
    {
        private const string P = "(^|[^A-Za-z0-9_])";
        private const string L = "(?=$|[^A-Za-z0-9_])";
        private const string H = "[0-9a-fA-F]";
        private const string Dt = "[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}:[0-9]{2}([.,][0-9]+)?(Z|[+-][0-9]{2}:?[0-9]{2})?";
        public const string Var = "<VAR>";
        private const int SimilarityPercent = 60;
        private const int RarePercent = 10;

        private static readonly Regex[] Masks = new[]
        {
            "(" + Dt + "|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}:[0-9]{2}:[0-9]{2}([.,][0-9]+)?)",
            H + "{8}-" + H + "{4}-" + H + "{4}-" + H + "{4}-" + H + "{12}",
            "[0-9]{1,3}([.][0-9]{1,3}){3}",
            "0[xX][0-9a-fA-F]+",
            H + "{8,}",
            "[0-9]+([.][0-9]+)?",
        }.Select(m => new Regex(P + m + L, RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2))).ToArray();

        private static readonly Regex Split = new Regex("[ \t\r\n]+", RegexOptions.CultureInvariant);
        private static readonly char[] Ws = { ' ', '\t', '\r', '\n' };

        public static string MaskLine(string line)
        {
            var s = line.Trim(Ws);
            foreach (var re in Masks) s = re.Replace(s, "${1}" + Var);
            return s;
        }

        public sealed class Cluster
        {
            public string Template = "";
            public int Count;
            public int FirstIndex;
            public bool IsRare;
        }

        public static List<Cluster> ClusterLines(IList<string> lines)
        {
            var tpls = new List<(string[] Tokens, int Count, int First)>();
            var counts = new List<int>();
            var total = 0;
            for (var idx = 0; idx < lines.Count; idx++)
            {
                if (lines[idx].Trim(Ws).Length == 0) continue;
                total++;
                var tokens = Split.Split(MaskLine(lines[idx]));
                var best = -1;
                var bestMatches = -1;
                for (var c = 0; c < tpls.Count; c++)
                {
                    var t = tpls[c].Tokens;
                    if (t.Length != tokens.Length) continue;
                    var m = 0;
                    for (var i = 0; i < t.Length; i++) if (t[i] == Var || t[i] == tokens[i]) m++;
                    if (m > bestMatches) { bestMatches = m; best = c; }
                }
                if (best >= 0 && bestMatches * 100 >= tokens.Length * SimilarityPercent)
                {
                    var t = tpls[best].Tokens;
                    for (var i = 0; i < t.Length; i++) if (t[i] != tokens[i]) t[i] = Var;
                    tpls[best] = (t, tpls[best].Count + 1, tpls[best].First);
                }
                else
                {
                    tpls.Add((tokens, 1, idx));
                }
            }
            var multi = tpls.Count > 1;
            var list = tpls.Select(t => new Cluster
            {
                Template = string.Join(" ", t.Tokens),
                Count = t.Count,
                FirstIndex = t.First,
                IsRare = multi && (long)t.Count * 100 <= (long)total * RarePercent,
            }).ToList();
            // Stable explicit ordering: count desc, firstIndex asc.
            return list.OrderByDescending(c => c.Count).ThenBy(c => c.FirstIndex).ToList();
        }
    }
}
