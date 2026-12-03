using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class DocDetectTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("doc.detect_type", ToolRegistry.Sync(Detect));
        }

        private static readonly Regex CodeStart = new Regex(@"^(def |function |class |import |const |let |var |public |private |#include|using |package |return )");
        private static readonly Regex Key = new Regex(@"^[A-Za-z0-9_-]+:( .*)?$");
        private static readonly Regex YamlLine = new Regex(@"^[ \t]*([A-Za-z0-9_-]+:( .*)?|- .*)$");
        private static readonly Regex Heading = new Regex(@"^#{1,6} ");

        private static object Result(string type, string? tool) => new { type, suggestedTool = tool };

        private static object Detect(ToolContext c)
        {
            if (!c.Input.TryGetValue("text", out var el) || el.ValueKind != JsonValueKind.String)
                throw new ToolExecutionException("INVALID_INPUT", "text must be a string.");
            var text = el.GetString() ?? "";
            var sb = new StringBuilder();
            var cp = 0;
            for (var i = 0; i < text.Length && cp < 512; i++)
            {
                sb.Append(text[i]);
                if (char.IsHighSurrogate(text[i]) && i + 1 < text.Length) sb.Append(text[++i]);
                cp++;
            }
            var t = sb.ToString().Trim();
            if (t.Length == 0) return Result("empty", null);
            var lower = t.ToLowerInvariant();
            var lines = t.Split('\n').Select(l => l.EndsWith("\r") ? l.Substring(0, l.Length - 1) : l).ToList();
            var nonblank = lines.Where(l => l.Trim().Length > 0).ToList();

            if (t[0] == '{' && t.Contains('"')) return Result("json", "json.query");
            if (t[0] == '[')
            {
                var rest = t.Substring(1).TrimStart();
                if (rest.Length > 0 && "{[\"-0123456789tfn]".IndexOf(rest[0]) >= 0) return Result("json", "json.query");
            }
            if (lower.StartsWith("<!doctype html", StringComparison.Ordinal) || lower.StartsWith("<html", StringComparison.Ordinal) || (t[0] == '<' && lower.Contains("</")))
                return Result("html", "doc.extract_tables");
            if (lines.Any(l => Heading.IsMatch(l) || l.StartsWith("```", StringComparison.Ordinal) || (l.StartsWith("|", StringComparison.Ordinal) && l.Contains("---")))
                || (t.Contains("](") && t.Contains("[")))
                return Result("markdown", "doc.extract_tables");
            if (nonblank.Any(l => CodeStart.IsMatch(l.TrimStart())) || nonblank.Any(l => l.EndsWith(";", StringComparison.Ordinal) || l.EndsWith("{", StringComparison.Ordinal)))
                return Result("code", "text.chunk");
            var first5 = nonblank.Take(5).ToList();
            if (nonblank.Count >= 2)
            {
                foreach (var d in new[] { ',', ';', '\t' })
                {
                    var k = first5[0].Count(ch => ch == d);
                    if (k >= 1 && first5.All(l => l.Count(ch => ch == d) == k)) return Result("csv", "csv.parse");
                }
            }
            if ((nonblank[0] == "---" || Key.IsMatch(nonblank[0])) && first5.All(l => l == "---" || YamlLine.IsMatch(l)))
                return Result("yaml", "text.chunk");
            return Result("text", "text.chunk");
        }
    }
}
