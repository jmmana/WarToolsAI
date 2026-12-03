using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using static WarlockCode.WarToolsAI.Lib.JsonInput;
using static WarlockCode.WarToolsAI.Lib.SandboxPath;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class FsTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("fs.list_dir", ToolRegistry.Sync(ListDir));
            map.Add("fs.read_file", ToolRegistry.Sync(ReadFile));
            map.Add("fs.write_file", ToolRegistry.Sync(WriteFile));
            map.Add("fs.search_text", ToolRegistry.Sync(SearchText));
        }

        private static object ListDir(ToolContext c)
        {
            var input = c.Input; var sec = c.Security;
            var (_, target, rel) = ResolveSandboxPath(sec.FsRoot, GetString(input, "relativePath", "."));
            var recursive = GetBool(input, "recursive");
            var maxDepth = Math.Max(1, Math.Min((int)(GetDouble(input, "maxDepth") ?? 2), 5));
            var entries = new List<object>();
            void Walk(string dir, string prefix, int depth)
            {
                foreach (var d in Directory.GetDirectories(dir).Where(x => !IsLinkEntry(x)).OrderBy(x => x, StringComparer.Ordinal))
                {
                    var name = Path.GetFileName(d);
                    var disp = string.IsNullOrEmpty(prefix) ? name : $"{prefix}/{name}";
                    entries.Add(new { name = disp, type = "dir", sizeBytes = 0L });
                    if (recursive && depth < maxDepth) Walk(d, disp, depth + 1);
                }
                foreach (var f in Directory.GetFiles(dir).Where(x => !IsLinkEntry(x)).OrderBy(x => x, StringComparer.Ordinal))
                {
                    var name = Path.GetFileName(f);
                    var disp = string.IsNullOrEmpty(prefix) ? name : $"{prefix}/{name}";
                    entries.Add(new { name = disp, type = "file", sizeBytes = new FileInfo(f).Length });
                }
            }
            Walk(target, "", 1);
            return new { path = rel, entries };
        }

        private static object ReadFile(ToolContext c)
        {
            var input = c.Input; var sec = c.Security;
            var relInp = GetString(input, "relativePath");
            if (string.IsNullOrEmpty(relInp)) throw new ToolExecutionException("INVALID_INPUT", "relativePath is required.");
            var (_, target, rel) = ResolveSandboxPath(sec.FsRoot, relInp);
            if (!File.Exists(target)) throw new ToolExecutionException("FILE_NOT_FOUND", $"File \"{rel}\" does not exist in sandbox.");
            var allLines = File.ReadAllText(target, Encoding.UTF8).Split('\n');
            var startLine = Math.Max(1, (int)(GetDouble(input, "startLine") ?? 1));
            var endLine = Math.Min(allLines.Length, (int)(GetDouble(input, "endLine") ?? allLines.Length));
            var maxChars = Math.Min((int)(GetDouble(input, "maxChars") ?? sec.MaxOutputChars), 32000);
            var slice = string.Join("\n", allLines.Skip(startLine - 1).Take(Math.Max(0, endLine - startLine + 1)));
            var truncated = slice.Length > maxChars || endLine < allLines.Length;
            return new { path = rel, content = slice.Length > maxChars ? slice.Substring(0, maxChars) : slice, totalLines = allLines.Length, truncated };
        }

        private static object WriteFile(ToolContext c)
        {
            var input = c.Input; var sec = c.Security;
            var relInp = GetString(input, "relativePath");
            if (!input.TryGetValue("content", out var contentEl) || contentEl.ValueKind != JsonValueKind.String)
                throw new ToolExecutionException("INVALID_INPUT", "content is required and must be a string.");
            var content = contentEl.GetString() ?? "";
            if (string.IsNullOrEmpty(relInp)) throw new ToolExecutionException("INVALID_INPUT", "relativePath is required.");
            var (_, target, rel) = ResolveSandboxPath(sec.FsRoot, relInp);
            var overwrite = GetBool(input, "overwrite", true);
            var existed = File.Exists(target);
            if (existed && !overwrite) throw new ToolExecutionException("FILE_EXISTS", $"File \"{rel}\" already exists.");
            var dir = Path.GetDirectoryName(target);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(target, content, new UTF8Encoding(false));
            return new { path = rel, bytesWritten = new UTF8Encoding(false).GetByteCount(content), created = !existed };
        }

        private static object SearchText(ToolContext c)
        {
            var input = c.Input; var sec = c.Security;
            var query = GetString(input, "query");
            if (string.IsNullOrEmpty(query)) throw new ToolExecutionException("INVALID_INPUT", "query is required.");
            var (root, target, _) = ResolveSandboxPath(sec.FsRoot, GetString(input, "relativePath", "."));
            var maxResults = Math.Min((int)(GetDouble(input, "maxResults") ?? 50), 200);
            var matches = new List<object>();
            void Scan(string dir)
            {
                foreach (var f in Directory.GetFiles(dir).Where(x => !IsLinkEntry(x)).OrderBy(x => x, StringComparer.Ordinal))
                {
                    if (matches.Count >= maxResults) return;
                    var lines = File.ReadAllLines(f, Encoding.UTF8);
                    for (var i = 0; i < lines.Length && matches.Count < maxResults; i++)
                    {
                        if (lines[i].IndexOf(query, StringComparison.Ordinal) >= 0)
                        {
                            var trim = lines[i].Trim();
                            matches.Add(new { file = GetRelativePathCompat(root, f), line = i + 1, snippet = trim.Length > 160 ? trim.Substring(0, 160) : trim });
                        }
                    }
                }
                foreach (var d in Directory.GetDirectories(dir).Where(x => !IsLinkEntry(x)).OrderBy(x => x, StringComparer.Ordinal))
                {
                    if (matches.Count >= maxResults) return;
                    Scan(d);
                }
            }
            Scan(target);
            return new { matches, totalMatches = matches.Count };
        }
    }
}
