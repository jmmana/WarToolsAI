using System;
using System.Collections.Generic;
using System.Net;
using System.Text.RegularExpressions;
using WarlockCode.WarToolsAI.Lib;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class SecurityTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("security.scan_prompt_injection", ToolRegistry.Sync(ScanPromptInjection));
            map.Add("security.url_inspect", ToolRegistry.Sync(UrlInspect));
        }

        private static object ScanPromptInjection(ToolContext c)
        {
            var text = GetString(c.Input, "text");
            var flags = new List<string>();
            if (Regex.IsMatch(text, @"ignore (?:all |previous |prior )+instructions", RegexOptions.IgnoreCase)) flags.Add("instruction_override_phrase");
            if (Regex.IsMatch(text, @"(?:reveal|print|dump|leak).{0,24}(?:system prompt|secret|api key)", RegexOptions.IgnoreCase)) flags.Add("secret_or_prompt_exfiltration");
            if (Regex.IsMatch(text, @"(?:^|\n)\s*(?:system|developer|assistant)\s*:", RegexOptions.IgnoreCase) || Regex.IsMatch(text, @"<\|im_start\|>", RegexOptions.IgnoreCase)) flags.Add("role_impersonation_marker");
            if (Regex.IsMatch(text, @"[\u200B-\u200F\u202A-\u202E\uFEFF]")) flags.Add("hidden_unicode_control_chars");
            var riskLevel = flags.Count >= 2 ? "high" : flags.Count == 1 ? "medium" : "low";
            var sanitized = Regex.Replace(text, @"[\u200B-\u200F\u202A-\u202E\uFEFF]", "");
            return new { riskLevel, flags, sanitizedText = sanitized };
        }

        private static object UrlInspect(ToolContext c)
        {
            var raw = GetString(c.Input, "url");
            if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri))
                return new { valid = false, protocol = "", host = "", isPrivateNetwork = false, isPunycode = false, queryParams = new Dictionary<string, string>() };
            var host = uri.Host.ToLowerInvariant();
            var isLocal = host == "localhost" || host.EndsWith(".local", StringComparison.Ordinal) || host.EndsWith(".internal", StringComparison.Ordinal) ||
                          (IPAddress.TryParse(host, out var ip) && NetGuard.IsPrivateIp(ip));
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
    }
}
