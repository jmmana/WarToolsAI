using System;
using System.Collections.Generic;
using System.Text;

namespace WarlockCode.WarToolsAI.Lib
{
    internal static class UnifiedDiff
    {
        internal sealed class Result
        {
            public string Diff = "";
            public int Additions;
            public int Deletions;
        }

        private sealed class Line
        {
            public string Text = "";
            public bool NoEol;
            public string Key = "";
        }

        private sealed class Op
        {
            public char T;
            public Line L = new Line();
        }

        private const int MaxLines = 2000;
        private const int MaxCells = 1000000;

        private static List<Line> Split(string s)
        {
            var res = new List<Line>();
            if (s.Length == 0) return res;
            var parts = new List<string>(s.Split('\n'));
            var noEol = true;
            if (parts[parts.Count - 1].Length == 0)
            {
                parts.RemoveAt(parts.Count - 1);
                noEol = false;
            }
            for (var i = 0; i < parts.Count; i++)
            {
                var ne = noEol && i == parts.Count - 1;
                res.Add(new Line { Text = parts[i], NoEol = ne, Key = ne ? parts[i] + "\u0000" : parts[i] });
            }
            return res;
        }

        private static string Range(int start, int len)
        {
            return len == 1 ? start.ToString() : start.ToString() + "," + len.ToString();
        }

        /// <summary>Standard unified diff. Returns null when the input is too large.</summary>
        internal static Result? Build(string original, string updated, double contextLines)
        {
            var ctx = Math.Max(0, Math.Min(20, (int)Math.Floor(contextLines)));
            var a = Split(original);
            var b = Split(updated);
            var pre = 0;
            while (pre < a.Count && pre < b.Count && a[pre].Key == b[pre].Key) pre++;
            var suf = 0;
            while (suf < a.Count - pre && suf < b.Count - pre && a[a.Count - 1 - suf].Key == b[b.Count - 1 - suf].Key) suf++;
            var am = a.GetRange(pre, a.Count - suf - pre);
            var bm = b.GetRange(pre, b.Count - suf - pre);
            var n = am.Count;
            var m = bm.Count;
            if (n > MaxLines || m > MaxLines || (long)n * m > MaxCells) return null;
            var tbl = new int[n + 1, m + 1];
            for (var i = n - 1; i >= 0; i--)
                for (var j = m - 1; j >= 0; j--)
                    tbl[i, j] = am[i].Key == bm[j].Key ? tbl[i + 1, j + 1] + 1 : Math.Max(tbl[i + 1, j], tbl[i, j + 1]);
            var ops = new List<Op>();
            for (var x = 0; x < pre; x++) ops.Add(new Op { T = ' ', L = a[x] });
            int p = 0, q = 0;
            while (p < n && q < m)
            {
                if (am[p].Key == bm[q].Key) { ops.Add(new Op { T = ' ', L = am[p] }); p++; q++; }
                else if (tbl[p + 1, q] >= tbl[p, q + 1]) { ops.Add(new Op { T = '-', L = am[p] }); p++; }
                else { ops.Add(new Op { T = '+', L = bm[q] }); q++; }
            }
            while (p < n) { ops.Add(new Op { T = '-', L = am[p] }); p++; }
            while (q < m) { ops.Add(new Op { T = '+', L = bm[q] }); q++; }
            for (var x = a.Count - suf; x < a.Count; x++) ops.Add(new Op { T = ' ', L = a[x] });

            var changes = new List<int>();
            int additions = 0, deletions = 0;
            for (var x = 0; x < ops.Count; x++)
            {
                if (ops[x].T != ' ') changes.Add(x);
                if (ops[x].T == '+') additions++;
                if (ops[x].T == '-') deletions++;
            }
            if (changes.Count == 0) return new Result();

            var sb = new StringBuilder("--- original\n+++ updated\n");
            var k = 0;
            while (k < changes.Count)
            {
                var end = k;
                while (end + 1 < changes.Count && changes[end + 1] - changes[end] - 1 <= 2 * ctx) end++;
                var from = Math.Max(0, changes[k] - ctx);
                var to = Math.Min(ops.Count - 1, changes[end] + ctx);
                int oldBefore = 0, newBefore = 0;
                for (var x = 0; x < from; x++)
                {
                    if (ops[x].T != '+') oldBefore++;
                    if (ops[x].T != '-') newBefore++;
                }
                int oldLen = 0, newLen = 0;
                var body = new StringBuilder();
                for (var x = from; x <= to; x++)
                {
                    var o = ops[x];
                    if (o.T != '+') oldLen++;
                    if (o.T != '-') newLen++;
                    body.Append(o.T).Append(o.L.Text).Append('\n');
                    if (o.L.NoEol) body.Append("\\ No newline at end of file\n");
                }
                var oldStart = oldLen == 0 ? oldBefore : oldBefore + 1;
                var newStart = newLen == 0 ? newBefore : newBefore + 1;
                sb.Append("@@ -").Append(Range(oldStart, oldLen)).Append(" +").Append(Range(newStart, newLen)).Append(" @@\n").Append(body);
                k = end + 1;
            }
            return new Result { Diff = sb.ToString(), Additions = additions, Deletions = deletions };
        }
    }
}
