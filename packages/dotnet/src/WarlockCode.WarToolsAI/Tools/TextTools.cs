using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TextTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("text.chunk", ToolRegistry.Sync(Chunk));
            map.Add("text.regex_extract", ToolRegistry.Sync(RegexExtract));
            map.Add("text.count_tokens_approx", ToolRegistry.Sync(CountTokensApprox));
            map.Add("text.diff", ToolRegistry.Sync(Diff));
            map.Add("text.redact_pii", ToolRegistry.Sync(RedactPii));
            map.Add("text.template_render", ToolRegistry.Sync(TemplateRender));
        }

        private static bool LuhnValid(string digits)
        {
            var sum = 0;
            var alt = false;
            for (var i = digits.Length - 1; i >= 0; i--)
            {
                var n = digits[i] - '0';
                if (alt)
                {
                    n *= 2;
                    if (n > 9) n -= 9;
                }
                sum += n;
                alt = !alt;
            }
            return sum % 10 == 0;
        }

        private static object Chunk(ToolContext c)
        {
            var input = c.Input;
            var text = GetString(input, "text");
            var maxChars = Math.Max(20, (int)(GetDouble(input, "maxChars") ?? 500));
            var overlap = Math.Max(0, Math.Min((int)(GetDouble(input, "overlapChars") ?? 0), maxChars / 2));
            var strategy = GetString(input, "strategy", "paragraph");
            var units = strategy switch
            {
                "markdown" => Regex.Split(text, @"(?=^#{1,6}\s)", RegexOptions.Multiline).Where(u => !string.IsNullOrEmpty(u)).ToArray(),
                "sentence" => Regex.Split(text, @"(?<=[.!?])\s+").Where(u => !string.IsNullOrEmpty(u)).ToArray(),
                _ => Regex.Split(text, @"\n{2,}").Where(u => !string.IsNullOrEmpty(u)).ToArray()
            };
            var chunks = new List<object>();
            var buf = "";
            foreach (var unit in units)
            {
                if (buf.Length + unit.Length + 1 <= maxChars)
                {
                    buf = string.IsNullOrEmpty(buf) ? unit : $"{buf}\n{unit}";
                }
                else
                {
                    if (!string.IsNullOrEmpty(buf)) chunks.Add(new { index = chunks.Count, text = buf, charCount = buf.Length });
                    var tail = overlap > 0 && buf.Length > 0 ? buf.Substring(Math.Max(0, buf.Length - overlap)) : "";
                    var next = string.IsNullOrEmpty(tail) ? unit : $"{tail}\n{unit}";
                    buf = next.Length > maxChars ? next.Substring(0, maxChars) : next;
                }
            }
            if (!string.IsNullOrEmpty(buf)) chunks.Add(new { index = chunks.Count, text = buf, charCount = buf.Length });
            return new { chunks, totalChunks = chunks.Count };
        }

        private static object RegexExtract(ToolContext c)
        {
            var input = c.Input;
            var text = GetString(input, "text");
            if (text.Length > 100000) text = text.Substring(0, 100000);
            var pattern = GetString(input, "pattern");
            if (string.IsNullOrEmpty(pattern)) throw new ToolExecutionException("INVALID_INPUT", "pattern is required.");
            var flags = GetString(input, "flags", "g");
            var opts = RegexOptions.None;
            if (flags.IndexOf('i') >= 0) opts |= RegexOptions.IgnoreCase;
            if (flags.IndexOf('m') >= 0) opts |= RegexOptions.Multiline;
            if (flags.IndexOf('s') >= 0) opts |= RegexOptions.Singleline;
            Regex rx;
            try { rx = new Regex(pattern, opts); }
            catch { throw new ToolExecutionException("INVALID_REGEX", "Invalid regular expression pattern."); }
            var maxMatches = Math.Min((int)(GetDouble(input, "maxMatches") ?? 50), 200);
            var list = new List<object>();
            foreach (Match m in rx.Matches(text))
            {
                if (list.Count >= maxMatches) break;
                var groups = new List<string>();
                for (var i = 1; i < m.Groups.Count; i++) groups.Add(m.Groups[i].Value ?? "");
                list.Add(new { fullMatch = m.Value, groups, index = m.Index });
            }
            return new { matches = list, count = list.Count };
        }

        private static object CountTokensApprox(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("text", out var textEl) || textEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "text must be a string.");
            var text = GetString(input, "text");
            var chars = text.Length;
            var words = string.IsNullOrWhiteSpace(text) ? 0 : Regex.Split(text.Trim(), @"\s+").Length;
            var lines = string.IsNullOrEmpty(text) ? 0 : text.Replace("\r\n", "\n").Split('\n').Length;
            return new { approxTokens = Math.Max(words > 0 ? 1 : 0, (int)Math.Ceiling(chars / 4.0)), words, lines, chars };
        }

        private static object Diff(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("original", out var originalEl) || originalEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "original must be a string.");
            if (!input.TryGetValue("updated", out var updatedEl) || updatedEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "updated must be a string.");
            var a = GetString(input, "original").Split('\n');
            var b = GetString(input, "updated").Split('\n');
            var lines = new List<string> { "--- original", "+++ updated" };
            int additions = 0, deletions = 0;
            for (var i = 0; i < Math.Max(a.Length, b.Length); i++)
            {
                var va = i < a.Length ? a[i] : null;
                var vb = i < b.Length ? b[i] : null;
                if (va == vb) { if (va != null) lines.Add($" {va}"); }
                else
                {
                    if (va != null) { lines.Add($"-{va}"); deletions++; }
                    if (vb != null) { lines.Add($"+{vb}"); additions++; }
                }
            }
            return new { unifiedDiff = string.Join("\n", lines), additions, deletions };
        }

        private static object RedactPii(ToolContext c)
        {
            var input = c.Input;
            if (!input.TryGetValue("text", out var textEl) || textEl.ValueKind != JsonValueKind.String) throw new ToolExecutionException("INVALID_INPUT", "text must be a string.");
            var text = GetString(input, "text");
            var allowed = new HashSet<string>(new[] { "email", "phone", "card", "ip", "secret" });
            if (input.TryGetValue("types", out var tEl) && tEl.ValueKind == JsonValueKind.Array && tEl.GetArrayLength() > 0)
                allowed = new HashSet<string>(tEl.EnumerateArray().Select(x => x.GetString() ?? ""));
            var detected = new List<string>();
            var count = 0;
            void Mark(string kind) { if (!detected.Contains(kind)) detected.Add(kind); count++; }

            if (allowed.Contains("email"))
                text = Regex.Replace(text, @"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", _ => { Mark("email"); return "[REDACTED_EMAIL]"; });
            if (allowed.Contains("secret"))
                text = Regex.Replace(text, @"\b(?:sk_(?:live|test)_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{16,})\b", _ => { Mark("secret"); return "[REDACTED_SECRET]"; });
            if (allowed.Contains("card"))
                text = Regex.Replace(text, @"\b(?:\d[ -]*?){13,19}\b", m =>
                {
                    var digits = Regex.Replace(m.Value, @"\D", "");
                    if (digits.Length >= 13 && digits.Length <= 19 && LuhnValid(digits)) { Mark("card"); return "[REDACTED_CARD]"; }
                    return m.Value;
                });
            if (allowed.Contains("ip"))
                text = Regex.Replace(text, @"\b(?:\d{1,3}\.){3}\d{1,3}\b", m =>
                {
                    if (m.Value.Split('.').All(p => int.TryParse(p, out var n) && n <= 255)) { Mark("ip"); return "[REDACTED_IP]"; }
                    return m.Value;
                });
            if (allowed.Contains("phone"))
                text = Regex.Replace(text, @"(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}", _ => { Mark("phone"); return "[REDACTED_PHONE]"; });
            return new { redactedText = text, findingsCount = count, typesDetected = detected };
        }

        private static object TemplateRender(ToolContext c)
        {
            var input = c.Input;
            var template = GetString(input, "template");
            var strict = GetBool(input, "strict");
            var vars = input.TryGetValue("variables", out var vEl) && vEl.ValueKind == JsonValueKind.Object
                ? vEl.EnumerateObject().ToDictionary(p => p.Name, p => ElementToObject(p.Value))
                : new Dictionary<string, object?>();
            var missing = new List<string>();
            var rendered = Regex.Replace(template, @"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}", m =>
            {
                var key = m.Groups[1].Value;
                if (vars.TryGetValue(key, out var val) && val != null) return Convert.ToString(val, CultureInfo.InvariantCulture) ?? "";
                missing.Add(key);
                return "";
            });
            if (strict && missing.Count > 0)
                throw new ToolExecutionException("MISSING_TEMPLATE_VARIABLES", $"Missing template variables: {string.Join(", ", missing)}");
            return new { rendered, missingVariables = missing };
        }
    }
}
