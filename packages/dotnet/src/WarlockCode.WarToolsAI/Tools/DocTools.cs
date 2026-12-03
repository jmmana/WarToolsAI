using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using WarlockCode.WarToolsAI.Lib;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class DocTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("doc.extract_tables", ToolRegistry.Sync(ExtractTables));
            map.Add("doc.to_markdown_report", ToolRegistry.Sync(ToMarkdownReport));
        }

        private static object ExtractTables(ToolContext c)
        {
            var input = c.Input;
            var content = GetString(input, "content");
            var format = GetString(input, "format", "markdown");
            var tables = new List<object>();
            if (format == "markdown")
            {
                var lines = content.Split('\n').Select(l => l.Trim()).ToArray();
                for (var i = 0; i < lines.Length - 1; i++)
                {
                    if (lines[i].StartsWith("|", StringComparison.Ordinal) && Regex.IsMatch(lines[i + 1], @"^\|[\s:|-]+\|?$"))
                    {
                        var headers = lines[i].Split('|').Skip(1).Reverse().Skip(1).Reverse().Select(s => s.Trim()).ToList();
                        var rows = new List<Dictionary<string, string>>();
                        var j = i + 2;
                        while (j < lines.Length && lines[j].StartsWith("|", StringComparison.Ordinal))
                        {
                            var cells = lines[j].Split('|').Skip(1).Reverse().Skip(1).Reverse().Select(s => s.Trim()).ToList();
                            var row = new Dictionary<string, string>();
                            for (var ci = 0; ci < headers.Count; ci++) row[headers[ci]] = ci < cells.Count ? cells[ci] : "";
                            rows.Add(row);
                            j++;
                        }
                        tables.Add(new { headers, rows });
                        i = j;
                    }
                }
            }
            else
            {
                foreach (Match tbl in Regex.Matches(content, @"<table[\s\S]*?</table>", RegexOptions.IgnoreCase))
                {
                    var trs = Regex.Matches(tbl.Value, @"<tr[\s\S]*?</tr>", RegexOptions.IgnoreCase);
                    if (trs.Count == 0) continue;
                    List<string> Extract(string tr) => Regex.Matches(tr, @"<t[hd][^>]*>([\s\S]*?)</t[hd]>", RegexOptions.IgnoreCase).Cast<Match>().Select(m => HtmlKit.StripHtml(m.Groups[1].Value)).ToList();
                    var headers = Extract(trs[0].Value);
                    var rows = new List<Dictionary<string, string>>();
                    for (var r = 1; r < trs.Count; r++)
                    {
                        var cells = Extract(trs[r].Value);
                        var row = new Dictionary<string, string>();
                        for (var ci = 0; ci < headers.Count; ci++) row[headers[ci]] = ci < cells.Count ? cells[ci] : "";
                        rows.Add(row);
                    }
                    tables.Add(new { headers, rows });
                }
            }
            return new { tables, tableCount = tables.Count };
        }

        private static object ToMarkdownReport(ToolContext c)
        {
            var input = c.Input;
            var title = GetString(input, "title", "Report");
            var summary = GetString(input, "summary");
            var outLines = new List<string> { $"# {title}", "" };
            if (!string.IsNullOrEmpty(summary)) { outLines.Add(summary); outLines.Add(""); }
            if (input.TryGetValue("sections", out var secs) && secs.ValueKind == JsonValueKind.Array)
            {
                foreach (var sec in secs.EnumerateArray())
                {
                    if (sec.TryGetProperty("heading", out var hP) && hP.ValueKind == JsonValueKind.String) { outLines.Add($"## {hP.GetString()}"); outLines.Add(""); }
                    if (sec.TryGetProperty("body", out var bP) && bP.ValueKind == JsonValueKind.String) { outLines.Add(bP.GetString() ?? ""); outLines.Add(""); }
                }
            }
            var markdown = string.Join("\n", outLines).Trim();
            return new { markdown, charCount = markdown.Length };
        }
    }
}
