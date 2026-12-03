using System;
using System.Collections.Generic;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI.Lib;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class WebTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("web.fetch_markdown", FetchMarkdownAsync);
            map.Add("web.fetch_json", FetchJsonAsync);
            map.Add("web.extract_links", ExtractLinksAsync);
            map.Add("web.extract_metadata", ExtractMetadataAsync);
        }

        private static async Task<object> FetchMarkdownAsync(ToolContext c)
        {
            var input = c.Input; var sec = c.Security;
            var url = GetString(input, "url");
            var res = await NetGuard.SafeFetchAsync(url, sec, null).ConfigureAwait(false);
            var titleM = Regex.Match(res.body, @"<title[^>]*>([\s\S]*?)</title>", RegexOptions.IgnoreCase);
            var title = titleM.Success ? HtmlKit.StripHtml(titleM.Groups[1].Value) : "Untitled";
            var clean = Regex.Replace(res.body, @"<script[\s\S]*?</script>|<style[\s\S]*?</style>|<nav[\s\S]*?</nav>", "", RegexOptions.IgnoreCase);
            clean = Regex.Replace(clean, @"<h1[^>]*>([\s\S]*?)</h1>", "\n# $1\n", RegexOptions.IgnoreCase);
            clean = Regex.Replace(clean, @"<h2[^>]*>([\s\S]*?)</h2>", "\n## $1\n", RegexOptions.IgnoreCase);
            clean = Regex.Replace(clean, @"<p[^>]*>([\s\S]*?)</p>", "\n$1\n", RegexOptions.IgnoreCase);
            if (GetBool(input, "includeLinks", true))
                clean = Regex.Replace(clean, @"<a[^>]*href=[""']([^""']+)[""'][^>]*>([\s\S]*?)</a>", "[$2]($1)", RegexOptions.IgnoreCase);
            clean = Regex.Replace(clean, @"<[^>]+>", "");
            clean = WebUtility.HtmlDecode(clean);
            clean = Regex.Replace(clean, @"\n{3,}", "\n\n").Trim();
            var maxChars = Math.Min((int)(GetDouble(input, "maxChars") ?? sec.MaxOutputChars), 32000);
            var truncated = clean.Length > maxChars;
            var outText = truncated ? clean.Substring(0, maxChars) : clean;
            return new { url = res.finalUrl, title, markdown = outText, truncated, charCount = outText.Length };
        }

        private static async Task<object> FetchJsonAsync(ToolContext c)
        {
            var input = c.Input;
            var url = GetString(input, "url");
            var res = await NetGuard.SafeFetchAsync(url, c.Security, GetDouble(input, "timeoutMs")).ConfigureAwait(false);
            try
            {
                using var doc = JsonDocument.Parse(res.body);
                return new { statusCode = res.statusCode, data = ElementToObject(doc.RootElement), contentType = res.contentType };
            }
            catch
            {
                throw new ToolExecutionException("INVALID_JSON_RESPONSE", "Remote endpoint did not return valid JSON.");
            }
        }

        private static async Task<object> ExtractLinksAsync(ToolContext c)
        {
            var input = c.Input;
            var url = GetString(input, "url");
            var res = await NetGuard.SafeFetchAsync(url, c.Security, null).ConfigureAwait(false);
            var baseUri = new Uri(res.finalUrl);
            var sameDomain = GetBool(input, "sameDomainOnly");
            var pat = GetString(input, "filterPattern");
            var links = new List<object>();
            foreach (Match m in Regex.Matches(res.body, @"<a[^>]*href=[""']([^""'#][^""']*)[""'][^>]*>([\s\S]*?)</a>", RegexOptions.IgnoreCase))
            {
                if (links.Count >= 100) break;
                if (Uri.TryCreate(baseUri, m.Groups[1].Value, out var resolved))
                {
                    if (sameDomain && !string.Equals(resolved.Host, baseUri.Host, StringComparison.OrdinalIgnoreCase)) continue;
                    var txt = HtmlKit.StripHtml(m.Groups[2].Value);
                    var href = resolved.ToString();
                    if (!string.IsNullOrEmpty(pat) && href.IndexOf(pat, StringComparison.Ordinal) < 0 && txt.IndexOf(pat, StringComparison.Ordinal) < 0) continue;
                    links.Add(new { text = string.IsNullOrEmpty(txt) ? href : txt, href });
                }
            }
            return new { baseUrl = res.finalUrl, links, count = links.Count };
        }

        private static async Task<object> ExtractMetadataAsync(ToolContext c)
        {
            var url = GetString(c.Input, "url");
            var res = await NetGuard.SafeFetchAsync(url, c.Security, null).ConfigureAwait(false);
            string? GetMeta(string attr)
            {
                var m = Regex.Match(res.body, $@"<meta[^>]+(?:name|property)=[""']{Regex.Escape(attr)}[""'][^>]+content=[""']([^""']*)[""']", RegexOptions.IgnoreCase);
                return m.Success ? m.Groups[1].Value : null;
            }
            var titleM = Regex.Match(res.body, @"<title[^>]*>([\s\S]*?)</title>", RegexOptions.IgnoreCase);
            var langM = Regex.Match(res.body, @"<html[^>]+lang=[""']([^""']+)[""']", RegexOptions.IgnoreCase);
            return new
            {
                title = titleM.Success ? HtmlKit.StripHtml(titleM.Groups[1].Value) : "",
                description = GetMeta("description") ?? GetMeta("og:description") ?? "",
                author = GetMeta("author"),
                publishedAt = GetMeta("article:published_time"),
                language = langM.Success ? langM.Groups[1].Value : null
            };
        }
    }
}
