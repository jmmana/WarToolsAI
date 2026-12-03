using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Lib
{
    internal sealed class ApplyPatchLine
    {
        public char T;
        public string Text = "";
        public bool NoEol;
    }

    internal sealed class ApplyPatchHunk
    {
        public int OldStart;
        public int OldCount;
        public List<ApplyPatchLine> Lines = new List<ApplyPatchLine>();
    }

    internal sealed class ApplyPatchException : Exception
    {
        public bool Conflict { get; }
        public ApplyPatchException(bool conflict, string message) : base(message) { Conflict = conflict; }
    }

    internal static class ApplyPatchEngine
    {
        private static readonly Regex Hdr = new Regex("^@@ -([0-9]+)(?:,([0-9]+))? \\+([0-9]+)(?:,([0-9]+))? @@", RegexOptions.CultureInvariant);

        private static List<string> SplitKeep(string s)
        {
            var outp = new List<string>();
            var st = 0;
            for (var i = 0; i < s.Length; i++)
            {
                if (s[i] == '\n')
                {
                    outp.Add(s.Substring(st, i + 1 - st));
                    st = i + 1;
                }
            }
            if (st < s.Length) outp.Add(s.Substring(st));
            return outp;
        }

        private static string Body(string l)
        {
            var e = l.Length;
            if (e > 0 && l[e - 1] == '\n') e--;
            if (e > 0 && l[e - 1] == '\r') e--;
            return l.Substring(0, e);
        }

        private static bool EndsLf(string l) => l.Length > 0 && l[l.Length - 1] == '\n';

        public static List<ApplyPatchHunk> ParsePatch(string patch)
        {
            var pl = new List<string>();
            foreach (var x in SplitKeep(patch)) pl.Add(Body(x));
            var hunks = new List<ApplyPatchHunk>();
            var i = 0;
            while (i < pl.Count)
            {
                var m = Hdr.Match(pl[i]);
                if (!m.Success)
                {
                    if (pl[i].StartsWith("@@", StringComparison.Ordinal)) throw new ApplyPatchException(false, "Malformed hunk header: " + pl[i]);
                    i++;
                    continue;
                }
                var oldCount = m.Groups[2].Success ? int.Parse(m.Groups[2].Value) : 1;
                var newCount = m.Groups[4].Success ? int.Parse(m.Groups[4].Value) : 1;
                var h = new ApplyPatchHunk { OldStart = int.Parse(m.Groups[1].Value), OldCount = oldCount };
                i++;
                var o = 0;
                var n = 0;
                while ((o < oldCount || n < newCount) && i < pl.Count)
                {
                    var l = pl[i];
                    if (l.StartsWith("\\", StringComparison.Ordinal))
                    {
                        if (h.Lines.Count > 0) h.Lines[h.Lines.Count - 1].NoEol = true;
                        i++;
                        continue;
                    }
                    if (l.Length == 0)
                    {
                        h.Lines.Add(new ApplyPatchLine { T = ' ', Text = "" });
                        o++; n++;
                    }
                    else if (l[0] == ' ')
                    {
                        h.Lines.Add(new ApplyPatchLine { T = ' ', Text = l.Substring(1) });
                        o++; n++;
                    }
                    else if (l[0] == '-')
                    {
                        h.Lines.Add(new ApplyPatchLine { T = '-', Text = l.Substring(1) });
                        o++;
                    }
                    else if (l[0] == '+')
                    {
                        h.Lines.Add(new ApplyPatchLine { T = '+', Text = l.Substring(1) });
                        n++;
                    }
                    else throw new ApplyPatchException(false, "Unexpected line in hunk: " + l);
                    i++;
                }
                if (o != oldCount || n != newCount) throw new ApplyPatchException(false, "Hunk line counts do not match its header.");
                while (i < pl.Count && pl[i].StartsWith("\\", StringComparison.Ordinal))
                {
                    if (h.Lines.Count > 0) h.Lines[h.Lines.Count - 1].NoEol = true;
                    i++;
                }
                hunks.Add(h);
            }
            if (hunks.Count == 0) throw new ApplyPatchException(false, "Patch contains no hunks.");
            return hunks;
        }

        public static string Apply(string original, List<ApplyPatchHunk> hunks, out int additions, out int deletions)
        {
            var orig = SplitKeep(original);
            var n = orig.Count;
            var outp = new List<string>();
            var cursor = 0;
            additions = 0;
            deletions = 0;
            for (var hi = 0; hi < hunks.Count; hi++)
            {
                var h = hunks[hi];
                var oldT = new List<string>();
                foreach (var l in h.Lines) if (l.T != '+') oldT.Add(l.Text);
                var expected = h.OldCount == 0 ? h.OldStart : h.OldStart - 1;
                var max = n - oldT.Count;
                var found = -1;
                for (var d = 0; d <= n + 1 && found < 0; d++)
                {
                    var cands = d == 0 ? new[] { expected } : new[] { expected + d, expected - d };
                    foreach (var p in cands)
                    {
                        if (p < cursor || p > max) continue;
                        var ok = true;
                        for (var k = 0; k < oldT.Count; k++)
                        {
                            if (Body(orig[p + k]) != oldT[k]) { ok = false; break; }
                        }
                        if (ok) { found = p; break; }
                    }
                }
                if (found < 0) throw new ApplyPatchException(true, "Hunk " + (hi + 1) + " does not match the original text.");
                for (; cursor < found; cursor++) outp.Add(orig[cursor]);
                string reference = found < n ? orig[found] : (found - 1 >= 0 && found - 1 < n ? orig[found - 1] : "");
                var eol = reference.EndsWith("\r\n", StringComparison.Ordinal) ? "\r\n" : "\n";
                var idx = found;
                foreach (var l in h.Lines)
                {
                    if (l.T == ' ') outp.Add(orig[idx++]);
                    else if (l.T == '-') { idx++; deletions++; }
                    else { outp.Add(l.Text + (l.NoEol ? "" : eol)); additions++; }
                }
                cursor = idx;
            }
            for (; cursor < n; cursor++) outp.Add(orig[cursor]);
            for (var i = 0; i < outp.Count - 1; i++) if (!EndsLf(outp[i])) outp[i] += "\n";
            var sb = new StringBuilder();
            foreach (var s in outp) sb.Append(s);
            return sb.ToString();
        }
    }
}
