using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class FsTools
    {
        // Lexical containment is case-sensitive (like Node/Python): "../SANDBOX/x" escapes "sandbox"
        // even where the filesystem is case-insensitive, and is a different directory where it is not.
        private static string GetRelativePathCompat(string root, string full)
        {
            var r = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var f = full.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (string.Equals(full.TrimEnd(Path.DirectorySeparatorChar), root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.Ordinal))
                return ".";
            if (f.StartsWith(r, StringComparison.Ordinal))
                return f.Substring(r.Length).Replace('\\', '/');
            return "..";
        }

        // filePattern semantics (identical in Node/Python/.NET): optional simple glob matched against the file's
        // path relative to the search directory (resolved relativePath), '/' separators, case-sensitive.
        // Tokens: '*' (any chars except '/'), '?' (one char except '/'), '**' (any chars incl. '/'; '**' + '/'
        // also matches zero dirs). Everything else is literal. A pattern without '/' matches the base filename only.
        // Matched with an O(pattern*path) DP (never compiled to a regex, so no ReDoS). Invalid: non-string, empty,
        // >256 chars, NUL, backslash, '..' segment, leading '/'.
        private static string? ValidateFilePattern(Dictionary<string, JsonElement> input)
        {
            if (!input.TryGetValue("filePattern", out var el) || el.ValueKind == JsonValueKind.Null || el.ValueKind == JsonValueKind.Undefined) return null;
            if (el.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "filePattern must be a string.");
            var raw = el.GetString() ?? "";
            if (raw.Length == 0) throw new ToolExecutionException("INVALID_INPUT", "filePattern must not be empty.");
            if (ToCodePoints(raw).Length > 256) throw new ToolExecutionException("INVALID_INPUT", "filePattern must be at most 256 characters.");
            if (raw.IndexOf('\0') >= 0 || raw.IndexOf('\\') >= 0) throw new ToolExecutionException("INVALID_INPUT", "filePattern contains forbidden characters.");
            if (raw.StartsWith("/", StringComparison.Ordinal) || Array.IndexOf(raw.Split('/'), "..") >= 0)
                throw new ToolExecutionException("INVALID_INPUT", "filePattern must be relative and must not contain \"..\" segments.");
            return raw;
        }

        // Unicode code points (netstandard2.0 has no System.Text.Rune), so '?' and the length limit match Python.
        private static int[] ToCodePoints(string s)
        {
            var list = new List<int>(s.Length);
            for (var i = 0; i < s.Length; i++)
            {
                if (char.IsHighSurrogate(s[i]) && i + 1 < s.Length && char.IsLowSurrogate(s[i + 1]))
                {
                    list.Add(char.ConvertToUtf32(s[i], s[i + 1]));
                    i++;
                }
                else list.Add(s[i]);
            }
            return list.ToArray();
        }

        private static bool MatchFilePattern(string pattern, string relPath)
        {
            var subjectStr = pattern.IndexOf('/') >= 0 ? relPath : relPath.Substring(relPath.LastIndexOf('/') + 1);
            var subject = ToCodePoints(subjectStr);
            var pat = ToCodePoints(pattern);
            var kinds = new List<char>(); // L literal, Q '?', S '*', D '**', X '**/'
            var chars = new List<int>();
            for (var i = 0; i < pat.Length; i++)
            {
                var c = pat[i];
                if (c == '*' && i + 1 < pat.Length && pat[i + 1] == '*')
                {
                    if (i + 2 < pat.Length && pat[i + 2] == '/') { kinds.Add('X'); i += 2; } else { kinds.Add('D'); i += 1; }
                }
                else if (c == '*') kinds.Add('S');
                else if (c == '?') kinds.Add('Q');
                else kinds.Add('L');
                chars.Add(c);
            }
            var m = subject.Length;
            var next = new bool[m + 1];
            next[m] = true;
            for (var t = kinds.Count - 1; t >= 0; t--)
            {
                var cur = new bool[m + 1];
                var e = false;
                for (var i = m; i >= 0; i--)
                {
                    switch (kinds[t])
                    {
                        case 'L': cur[i] = i < m && subject[i] == chars[t] && next[i + 1]; break;
                        case 'Q': cur[i] = i < m && subject[i] != '/' && next[i + 1]; break;
                        case 'S': cur[i] = next[i] || (i < m && subject[i] != '/' && cur[i + 1]); break;
                        case 'D': cur[i] = next[i] || (i < m && cur[i + 1]); break;
                        default:
                            e = i < m && ((subject[i] == '/' && next[i + 1]) || e);
                            cur[i] = next[i] || e;
                            break;
                    }
                }
                next = cur;
            }
            return next[0];
        }

        // Symlinks/reparse points met while walking a directory are skipped (not listed, followed or read),
        // like Node/Python, so recursion can never leave fsRoot. Fails closed if attributes can't be read.
        private static bool IsLinkEntry(string path)
        {
            try { return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0; }
            catch (IOException) { return true; }
            catch (UnauthorizedAccessException) { return true; }
        }

#if NET8_0_OR_GREATER
        // Ordinal on every platform (like Node/Python): a case-insensitive compare lets a sibling dir escape on case-sensitive volumes.
        private const StringComparison PathComparison = StringComparison.Ordinal;

        private static string RealPath(string path)
        {
            var seps = new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar };
            var full = Path.GetFullPath(path);
            var current = Path.GetPathRoot(full) ?? "";
            var pending = new List<string>(full.Substring(current.Length).Split(seps, StringSplitOptions.RemoveEmptyEntries));
            var hops = 0;
            while (pending.Count > 0)
            {
                var part = pending[0];
                pending.RemoveAt(0);
                if (part == ".") continue;
                // ".." applies to the already-resolved path, never textually to a link target.
                if (part == "..") { current = Path.GetDirectoryName(current) ?? current; continue; }
                var next = Path.Combine(current, part);
                FileSystemInfo fsi = Directory.Exists(next) ? new DirectoryInfo(next) : new FileInfo(next);
                string? target;
                try { target = fsi.LinkTarget; }
                catch (FileNotFoundException) { target = null; }
                catch (DirectoryNotFoundException) { target = null; }
                catch (Exception) { throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Unable to resolve symlink inside fsRoot."); }
                if (target == null) { current = next; continue; }
                // Existing link whose target cannot be resolved (dangling): deny, same as Node/Python.
                var linkDir = Path.GetDirectoryName(next) ?? current;
                var linkDest = Path.GetFullPath(Path.Combine(linkDir, target));
                if (!File.Exists(linkDest) && !Directory.Exists(linkDest))
                    throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Dangling symlink inside fsRoot.");
                if (++hops > 40) throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Too many symlink hops.");
                var targetRoot = Path.IsPathRooted(target) ? Path.GetPathRoot(target) ?? "" : "";
                if (targetRoot.Length > 0) current = targetRoot;
                pending.InsertRange(0, target.Substring(targetRoot.Length).Split(seps, StringSplitOptions.RemoveEmptyEntries));
            }
            return current;
        }
#endif

        private static (string root, string target, string rel) ResolveSandboxPath(string fsRoot, string relativePath)
        {
            var relInp = string.IsNullOrEmpty(relativePath) ? "." : relativePath;
            if (relInp.IndexOf('\0') >= 0)
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Null bytes are not permitted in sandbox paths.");
            if (Path.IsPathRooted(relInp))
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Absolute paths are not permitted inside sandbox.");

            var root = Path.GetFullPath(string.IsNullOrEmpty(fsRoot) ? "./workspace" : fsRoot);
            Directory.CreateDirectory(root);
            var candidate = Path.GetFullPath(Path.Combine(root, relInp));
            var rel = GetRelativePathCompat(root, candidate);
            if (rel.StartsWith("..", StringComparison.Ordinal) || Path.IsPathRooted(rel))
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Requested path escapes configured fsRoot.");

#if NET8_0_OR_GREATER
            var realRoot = RealPath(root);
            var probe = candidate;
            // Dangling symlinks report !Exists but must still be resolved, so stop on them too.
            static bool IsLink(string p) { try { return new FileInfo(p).LinkTarget != null; } catch (FileNotFoundException) { return false; } catch (DirectoryNotFoundException) { return false; } }
            while (!File.Exists(probe) && !Directory.Exists(probe) && !IsLink(probe))
            {
                var parent = Path.GetDirectoryName(probe);
                if (string.IsNullOrEmpty(parent) || parent == probe) break;
                probe = parent;
            }
            var realProbe = RealPath(probe);
            var rootSep = realRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var probeNorm = realProbe.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (!string.Equals(probeNorm, rootSep.TrimEnd(Path.DirectorySeparatorChar), PathComparison)
                && !(probeNorm + Path.DirectorySeparatorChar).StartsWith(rootSep, PathComparison))
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Path resolves outside configured fsRoot via symlink.");
#else
            // No LinkTarget API: fail closed on any existing reparse point below root.
            var cur = candidate;
            var rootTrim = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            while (cur.Length > rootTrim.Length && !string.Equals(cur.TrimEnd(Path.DirectorySeparatorChar), rootTrim, StringComparison.Ordinal))
            {
                // GetAttributes does not follow the final link, so dangling symlinks are caught too.
                FileAttributes? attrs = null;
                try { attrs = File.GetAttributes(cur); }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
                catch (IOException) { throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Unable to resolve symlink inside fsRoot."); }
                if (attrs.HasValue && (attrs.Value & FileAttributes.ReparsePoint) != 0)
                    throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Symlink or reparse point inside fsRoot is not permitted.");
                var up = Path.GetDirectoryName(cur);
                if (string.IsNullOrEmpty(up) || up == cur) break;
                cur = up;
            }
#endif
            return (root, candidate, rel);
        }

        public static object Execute(string toolName, Dictionary<string, JsonElement> input, WarToolsSecurityConfig sec)
        {
            switch (toolName)
            {
                case "fs.list_dir":
                {
                    var (_, target, rel) = ResolveSandboxPath(sec.FsRoot, ToolDispatcher.GetString(input, "relativePath", "."));
                    var recursive = ToolDispatcher.GetBool(input, "recursive");
                    var maxDepth = Math.Max(1, Math.Min((int)(ToolDispatcher.GetDouble(input, "maxDepth") ?? 2), 5));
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
                case "fs.read_file":
                {
                    var relInp = ToolDispatcher.GetString(input, "relativePath");
                    if (string.IsNullOrEmpty(relInp)) throw new ToolExecutionException("INVALID_INPUT", "relativePath is required.");
                    var (_, target, rel) = ResolveSandboxPath(sec.FsRoot, relInp);
                    if (!File.Exists(target)) throw new ToolExecutionException("FILE_NOT_FOUND", $"File \"{rel}\" does not exist in sandbox.");
                    var allLines = File.ReadAllText(target, Encoding.UTF8).Split('\n');
                    var startLine = Math.Max(1, (int)(ToolDispatcher.GetDouble(input, "startLine") ?? 1));
                    var endLine = Math.Min(allLines.Length, (int)(ToolDispatcher.GetDouble(input, "endLine") ?? allLines.Length));
                    var maxChars = Math.Min((int)(ToolDispatcher.GetDouble(input, "maxChars") ?? sec.MaxOutputChars), 32000);
                    var slice = string.Join("\n", allLines.Skip(startLine - 1).Take(Math.Max(0, endLine - startLine + 1)));
                    var truncated = slice.Length > maxChars || endLine < allLines.Length;
                    return new { path = rel, content = slice.Length > maxChars ? slice.Substring(0, maxChars) : slice, totalLines = allLines.Length, truncated };
                }
                case "fs.write_file":
                {
                    var relInp = ToolDispatcher.GetString(input, "relativePath");
                    if (!input.TryGetValue("content", out var contentEl) || contentEl.ValueKind != JsonValueKind.String)
                        throw new ToolExecutionException("INVALID_INPUT", "content is required and must be a string.");
                    var content = contentEl.GetString() ?? "";
                    if (string.IsNullOrEmpty(relInp)) throw new ToolExecutionException("INVALID_INPUT", "relativePath is required.");
                    var (_, target, rel) = ResolveSandboxPath(sec.FsRoot, relInp);
                    var overwrite = ToolDispatcher.GetBool(input, "overwrite", true);
                    var existed = File.Exists(target);
                    if (existed && !overwrite) throw new ToolExecutionException("FILE_EXISTS", $"File \"{rel}\" already exists.");
                    var dir = Path.GetDirectoryName(target);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    File.WriteAllText(target, content, new UTF8Encoding(false));
                    return new { path = rel, bytesWritten = new UTF8Encoding(false).GetByteCount(content), created = !existed };
                }
                default:
                {
                    var query = ToolDispatcher.GetString(input, "query");
                    if (string.IsNullOrEmpty(query)) throw new ToolExecutionException("INVALID_INPUT", "query is required.");
                    var (root, target, _) = ResolveSandboxPath(sec.FsRoot, ToolDispatcher.GetString(input, "relativePath", "."));
                    var maxResults = Math.Min((int)(ToolDispatcher.GetDouble(input, "maxResults") ?? 50), 200);
                    var filePattern = ValidateFilePattern(input);
                    var matches = new List<object>();
                    void Scan(string dir)
                    {
                        foreach (var f in Directory.GetFiles(dir).Where(x => !IsLinkEntry(x)).OrderBy(x => x, StringComparer.Ordinal))
                        {
                            if (matches.Count >= maxResults) return;
                            if (filePattern != null && !MatchFilePattern(filePattern, GetRelativePathCompat(target, f))) continue;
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
    }

    internal static class CryptoEncodingTools
    {
        public static object Execute(string toolName, Dictionary<string, JsonElement> input)
        {
            switch (toolName)
            {
                case "crypto.hash":
                {
                    var algo = ToolDispatcher.GetString(input, "algorithm", "sha256").ToLowerInvariant();
                    var content = ToolDispatcher.GetString(input, "content");
                    var enc = ToolDispatcher.GetString(input, "encoding", "utf8");
                    var data = enc == "base64" ? Convert.FromBase64String(content) : Encoding.UTF8.GetBytes(content);
                    byte[] hash;
                    if (algo == "sha256") { using var h = SHA256.Create(); hash = h.ComputeHash(data); }
                    else if (algo == "sha384") { using var h = SHA384.Create(); hash = h.ComputeHash(data); }
                    else if (algo == "sha512") { using var h = SHA512.Create(); hash = h.ComputeHash(data); }
                    else throw new ToolExecutionException("INVALID_INPUT", "algorithm must be sha256, sha384, or sha512.");
                    var hex = string.Concat(hash.Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
                    return new { algorithm = algo, hex, base64 = Convert.ToBase64String(hash) };
                }
                case "crypto.uuid":
                {
                    var version = input.TryGetValue("version", out var verEl) && verEl.ValueKind != JsonValueKind.Null
                        ? (verEl.ValueKind == JsonValueKind.String ? verEl.GetString() : null)
                        : "v4";
                    if (version != "v4" && version != "v7" && version != "ulid")
                        throw new ToolExecutionException("INVALID_INPUT", "version must be v4, v7, or ulid.");
                    var count = Math.Max(1, Math.Min((int)(ToolDispatcher.GetDouble(input, "count") ?? 1), 50));
                    var ids = new List<string>();
                    using var rng = RandomNumberGenerator.Create();
                    for (var i = 0; i < count; i++)
                    {
                        if (version == "v7")
                        {
                            var ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                            var b = new byte[16];
                            rng.GetBytes(b);
                            b[0] = (byte)((ts >> 40) & 0xff);
                            b[1] = (byte)((ts >> 32) & 0xff);
                            b[2] = (byte)((ts >> 24) & 0xff);
                            b[3] = (byte)((ts >> 16) & 0xff);
                            b[4] = (byte)((ts >> 8) & 0xff);
                            b[5] = (byte)(ts & 0xff);
                            b[6] = (byte)((b[6] & 0x0f) | 0x70);
                            b[8] = (byte)((b[8] & 0x3f) | 0x80);
                            var hex = string.Concat(b.Select(x => x.ToString("x2", CultureInfo.InvariantCulture)));
                            ids.Add($"{hex.Substring(0, 8)}-{hex.Substring(8, 4)}-{hex.Substring(12, 4)}-{hex.Substring(16, 4)}-{hex.Substring(20)}");
                        }
                        else if (version == "ulid")
                        {
                            const string alpha = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
                            var t = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                            var tp = new char[10];
                            for (var j = 9; j >= 0; j--) { tp[j] = alpha[(int)(t % 32)]; t /= 32; }
                            var r = new byte[16];
                            rng.GetBytes(r);
                            var rp = new char[16];
                            for (var j = 0; j < 16; j++) rp[j] = alpha[r[j] % 32];
                            ids.Add(new string(tp) + new string(rp));
                        }
                        else ids.Add(Guid.NewGuid().ToString("D"));
                    }
                    return new { ids };
                }
                case "encoding.base64":
                {
                    var raw = ToolDispatcher.GetString(input, "input");
                    var action = ToolDispatcher.GetString(input, "action", "encode");
                    var urlSafe = ToolDispatcher.GetBool(input, "urlSafe");
                    if (action == "encode")
                    {
                        var b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(raw));
                        if (urlSafe) b64 = b64.Replace('+', '-').Replace('/', '_').TrimEnd('=');
                        return new { output = b64 };
                    }
                    if (action == "decode")
                    {
                        var norm = urlSafe ? raw.Replace('-', '+').Replace('_', '/') : raw;
                        while (norm.Length % 4 != 0) norm += "=";
                        return new { output = Encoding.UTF8.GetString(Convert.FromBase64String(norm)) };
                    }
                    throw new ToolExecutionException("INVALID_INPUT", "action must be encode or decode.");
                }
                default:
                {
                    var parts = ToolDispatcher.GetString(input, "token").Split('.');
                    if (parts.Length < 2) throw new ToolExecutionException("INVALID_JWT", "Token must contain header and payload.");
                    try
                    {
                        string DecodeB64Url(string s)
                        {
                            var norm = s.Replace('-', '+').Replace('_', '/');
                            while (norm.Length % 4 != 0) norm += "=";
                            return Encoding.UTF8.GetString(Convert.FromBase64String(norm));
                        }
                        using var hDoc = JsonDocument.Parse(DecodeB64Url(parts[0]));
                        using var pDoc = JsonDocument.Parse(DecodeB64Url(parts[1]));
                        long? expMs = pDoc.RootElement.TryGetProperty("exp", out var eP) && eP.TryGetInt64(out var expSec) ? expSec * 1000 : null;
                        return new
                        {
                            header = ToolDispatcher.ElementToObject(hDoc.RootElement),
                            payload = ToolDispatcher.ElementToObject(pDoc.RootElement),
                            isExpired = expMs.HasValue && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= expMs.Value,
                            expiresAt = expMs.HasValue ? DateTimeOffset.FromUnixTimeMilliseconds(expMs.Value).ToString("o", CultureInfo.InvariantCulture) : null
                        };
                    }
                    catch { throw new ToolExecutionException("INVALID_JWT", "Could not decode JWT header or payload."); }
                }
            }
        }
    }

    internal static class GovernanceTools
    {
        public static object Execute(
            string toolName,
            Dictionary<string, JsonElement> input,
            IKvStore store,
            ITraceSink traceSink,
            IReadOnlyList<ToolDescriptor> catalog,
            HashSet<string> activeTools,
            string sessionId)
        {
            switch (toolName)
            {
                case "security.scan_prompt_injection":
                {
                    var text = ToolDispatcher.GetString(input, "text");
                    var flags = new List<string>();
                    if (Regex.IsMatch(text, @"ignore (?:all |previous |prior )+instructions", RegexOptions.IgnoreCase)) flags.Add("instruction_override_phrase");
                    if (Regex.IsMatch(text, @"(?:reveal|print|dump|leak).{0,24}(?:system prompt|secret|api key)", RegexOptions.IgnoreCase)) flags.Add("secret_or_prompt_exfiltration");
                    if (Regex.IsMatch(text, @"(?:^|\n)\s*(?:system|developer|assistant)\s*:", RegexOptions.IgnoreCase) || Regex.IsMatch(text, @"<\|im_start\|>", RegexOptions.IgnoreCase)) flags.Add("role_impersonation_marker");
                    if (Regex.IsMatch(text, @"[\u200B-\u200F\u202A-\u202E\uFEFF]")) flags.Add("hidden_unicode_control_chars");
                    var riskLevel = flags.Count >= 2 ? "high" : flags.Count == 1 ? "medium" : "low";
                    var sanitized = Regex.Replace(text, @"[\u200B-\u200F\u202A-\u202E\uFEFF]", "");
                    return new { riskLevel, flags, sanitizedText = sanitized };
                }
                case "security.url_inspect":
                {
                    var raw = ToolDispatcher.GetString(input, "url");
                    if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri))
                        return new { valid = false, protocol = "", host = "", isPrivateNetwork = false, isPunycode = false, queryParams = new Dictionary<string, string>() };
                    var host = uri.Host.ToLowerInvariant();
                    var isLocal = host == "localhost" || host.EndsWith(".local", StringComparison.Ordinal) || host.EndsWith(".internal", StringComparison.Ordinal) ||
                                  (IPAddress.TryParse(host, out var ip) && WebTools.IsPrivateIp(ip));
                    var qParams = new Dictionary<string, string>();
                    var q = uri.Query.TrimStart('?');
                    if (!string.IsNullOrEmpty(q))
                    {
                        foreach (var pair in q.Split('&'))
                        {
                            var kv = pair.Split(new[] { '=' }, 2);
                            if (kv.Length > 0 && !string.IsNullOrEmpty(kv[0]))
                                qParams[WebUtility.UrlDecode(kv[0])] = kv.Length > 1 ? WebUtility.UrlDecode(kv[1]) : "";
                        }
                    }
                    return new { valid = true, protocol = uri.Scheme, host, isPrivateNetwork = isLocal, isPunycode = host.IndexOf("xn--", StringComparison.Ordinal) >= 0, queryParams = qParams };
                }
                case "validate.batch_rules":
                {
                    var records = input.TryGetValue("records", out var rEl) && rEl.ValueKind == JsonValueKind.Array ? rEl.EnumerateArray().ToList() : new List<JsonElement>();
                    var rules = input.TryGetValue("rules", out var ruEl) && ruEl.ValueKind == JsonValueKind.Object
                        ? ruEl.EnumerateObject().ToDictionary(p => p.Name, p => p.Value)
                        : new Dictionary<string, JsonElement>();
                    var errors = new List<object>();
                    var validCount = 0;
                    for (var idx = 0; idx < records.Count; idx++)
                    {
                        var rec = records[idx];
                        var ok = true;
                        foreach (var ruleKv in rules)
                        {
                            JsonElement val = default;
                            var hasVal = rec.ValueKind == JsonValueKind.Object && rec.TryGetProperty(ruleKv.Key, out val) && val.ValueKind != JsonValueKind.Null;
                            var rule = ruleKv.Value;
                            if (rule.TryGetProperty("required", out var req) && req.ValueKind == JsonValueKind.True &&
                                (!hasVal || (val.ValueKind == JsonValueKind.String && string.IsNullOrEmpty(val.GetString()))))
                            {
                                errors.Add(new { index = idx, field = ruleKv.Key, message = "Field is required" });
                                ok = false;
                                continue;
                            }
                            if (!hasVal) continue;
                            if (rule.TryGetProperty("min", out var minP) && val.TryGetDouble(out var dMin) && dMin < minP.GetDouble())
                            { errors.Add(new { index = idx, field = ruleKv.Key, message = $"Must be >= {minP.GetDouble()}" }); ok = false; }
                            if (rule.TryGetProperty("max", out var maxP) && val.TryGetDouble(out var dMax) && dMax > maxP.GetDouble())
                            { errors.Add(new { index = idx, field = ruleKv.Key, message = $"Must be <= {maxP.GetDouble()}" }); ok = false; }
                            if (rule.TryGetProperty("email", out var emP) && emP.ValueKind == JsonValueKind.True &&
                                !Regex.IsMatch(val.ToString(), @"^[^\s@]+@[^\s@]+\.[^\s@]+$"))
                            { errors.Add(new { index = idx, field = ruleKv.Key, message = "Invalid email format" }); ok = false; }
                        }
                        if (ok) validCount++;
                    }
                    return new { validCount, invalidCount = records.Count - validCount, errors };
                }
                case "state.checkpoint":
                {
                    var action = ToolDispatcher.GetString(input, "action", "list");
                    var cpName = ToolDispatcher.GetString(input, "checkpointName", "default");
                    var nowIso = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture);
                    if (action == "save")
                    {
                        store.SaveCheckpoint(sessionId, new CheckpointRecord
                        {
                            Name = cpName,
                            Timestamp = nowIso,
                            Kv = store.ListAllSessionKv(sessionId),
                            Scratchpad = store.GetScratchpad(sessionId)
                        });
                    }
                    else if (action == "restore")
                    {
                        var cp = store.LoadCheckpoint(sessionId, cpName);
                        if (cp == null) throw new ToolExecutionException("CHECKPOINT_NOT_FOUND", $"Checkpoint \"{cpName}\" does not exist.");
                        store.ReplaceSessionKv(sessionId, cp.Kv);
                        store.SaveScratchpad(sessionId, cp.Scratchpad);
                    }
                    return new { checkpointName = cpName, timestamp = nowIso, availableCheckpoints = store.ListCheckpointNames(sessionId) };
                }
                case "catalog.search":
                {
                    var query = ToolDispatcher.GetString(input, "query").ToLowerInvariant();
                    var domain = ToolDispatcher.GetString(input, "domain").ToLowerInvariant();
                    var includeDisabled = ToolDispatcher.GetBool(input, "includeDisabled", true);
                    var results = catalog.Where(t =>
                    {
                        var enabled = activeTools.Contains(t.Name);
                        if (!includeDisabled && !enabled) return false;
                        if (!string.IsNullOrEmpty(domain) && t.Domain != domain) return false;
                        return string.IsNullOrEmpty(query) || t.Name.ToLowerInvariant().Contains(query) || t.Summary.ToLowerInvariant().Contains(query) || t.Domain.ToLowerInvariant().Contains(query);
                    }).Select(t => new { name = t.Name, domain = t.Domain, enabled = activeTools.Contains(t.Name), summary = t.Summary }).ToList();
                    return new { results };
                }
                case "doc.extract_tables":
                {
                    var content = ToolDispatcher.GetString(input, "content");
                    var format = ToolDispatcher.GetString(input, "format", "markdown");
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
                                    for (var c = 0; c < headers.Count; c++) row[headers[c]] = c < cells.Count ? cells[c] : "";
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
                            List<string> Extract(string tr) => Regex.Matches(tr, @"<t[hd][^>]*>([\s\S]*?)</t[hd]>", RegexOptions.IgnoreCase).Cast<Match>().Select(m => WebTools.StripHtml(m.Groups[1].Value)).ToList();
                            var headers = Extract(trs[0].Value);
                            var rows = new List<Dictionary<string, string>>();
                            for (var r = 1; r < trs.Count; r++)
                            {
                                var cells = Extract(trs[r].Value);
                                var row = new Dictionary<string, string>();
                                for (var c = 0; c < headers.Count; c++) row[headers[c]] = c < cells.Count ? cells[c] : "";
                                rows.Add(row);
                            }
                            tables.Add(new { headers, rows });
                        }
                    }
                    return new { tables, tableCount = tables.Count };
                }
                case "doc.to_markdown_report":
                {
                    var title = ToolDispatcher.GetString(input, "title", "Report");
                    var summary = ToolDispatcher.GetString(input, "summary");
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
                default:
                {
                    var step = ToolDispatcher.GetString(input, "step");
                    var message = ToolDispatcher.GetString(input, "message");
                    if (string.IsNullOrEmpty(step) || string.IsNullOrEmpty(message))
                        throw new ToolExecutionException("INVALID_INPUT", "step and message are required.");
                    var level = ToolDispatcher.GetString(input, "level", "info");
                    if (level != "info" && level != "warn" && level != "error") level = "info";
                    var ts = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture);
                    object? meta = input.TryGetValue("metadata", out var mEl) ? ToolDispatcher.ElementToObject(mEl) : null;
                    var count = traceSink.Record(sessionId, new TraceEvent { Timestamp = ts, Level = level, Step = step, Message = message, Metadata = meta });
                    return new { recorded = true, timestamp = ts, eventCount = count };
                }
            }
        }
    }
}
