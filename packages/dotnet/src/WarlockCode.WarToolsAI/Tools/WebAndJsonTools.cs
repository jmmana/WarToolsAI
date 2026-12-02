using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class WebTools
    {
        internal static bool IsPrivateIp(IPAddress ip)
        {
            if (IPAddress.IsLoopback(ip)) return true;
            var bytes = ip.GetAddressBytes();
            if (ip.AddressFamily == AddressFamily.InterNetwork && bytes.Length == 4)
            {
                if (bytes[0] == 10 || bytes[0] == 127 || bytes[0] == 0) return true;
                if (bytes[0] == 169 && bytes[1] == 254) return true;
                if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return true;
                if (bytes[0] == 192 && bytes[1] == 168) return true;
                if (bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127) return true;
                return false;
            }
            if (ip.AddressFamily == AddressFamily.InterNetworkV6)
            {
                if (ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.Equals(IPAddress.IPv6Loopback)) return true;
                if (bytes[0] == 0xfc || bytes[0] == 0xfd) return true;
            }
            return false;
        }

        private static bool DomainMatches(string host, List<string> list)
        {
            var h = host.ToLowerInvariant();
            return list.Any(p =>
            {
                var clean = p.Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(clean)) return false;
                if (clean == "*") return true;
                return h == clean || h.EndsWith("." + clean, StringComparison.Ordinal);
            });
        }

        private static async Task<(int statusCode, string contentType, string body, string finalUrl)> SafeFetchAsync(
            string rawUrl, WarToolsSecurityConfig sec, double? overrideTimeoutMs)
        {
            if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var currentUri))
                throw new ToolExecutionException("INVALID_INPUT", "Provided URL is not valid.");

            var timeoutMs = (int)Math.Min(overrideTimeoutMs ?? sec.TimeoutMs, 15000);
            using var cts = new CancellationTokenSource(Math.Max(10, timeoutMs));
            using var handler = new HttpClientHandler { AllowAutoRedirect = false };
            using var client = new HttpClient(handler);

            for (var r = 0; r < 4; r++)
            {
                if (currentUri.Scheme != "http" && currentUri.Scheme != "https")
                    throw new ToolExecutionException("UNSUPPORTED_PROTOCOL", "Only http and https URLs are permitted.");
                var host = currentUri.Host.ToLowerInvariant();
                if (sec.HttpBlockDomains != null && DomainMatches(host, sec.HttpBlockDomains))
                    throw new ToolExecutionException("DOMAIN_NOT_ALLOWED", $"Domain \"{host}\" is explicitly blocklisted.");
                if (!DomainMatches(host, sec.HttpAllowDomains))
                    throw new ToolExecutionException("DOMAIN_NOT_ALLOWED", $"Domain \"{host}\" is not in security.httpAllowDomains.");

                if (IPAddress.TryParse(host, out var literalIp))
                {
                    if (IsPrivateIp(literalIp) && !(sec.AllowPrivateTestLoopback && IPAddress.IsLoopback(literalIp)))
                        throw new ToolExecutionException("PRIVATE_NETWORK_BLOCKED", "Private or loopback IP targets are blocked.");
                }
                else
                {
                    IPAddress[] ips;
                    try { ips = await Dns.GetHostAddressesAsync(host).ConfigureAwait(false); }
                    catch { throw new ToolExecutionException("DNS_RESOLUTION_FAILED", $"Could not resolve hostname \"{host}\"."); }
                    if (ips.Length == 0) throw new ToolExecutionException("DNS_RESOLUTION_FAILED", $"Could not resolve hostname \"{host}\".");
                    if (ips.Any(IsPrivateIp)) throw new ToolExecutionException("PRIVATE_NETWORK_BLOCKED", "Target resolved to a private or loopback IP.");
                }

                try
                {
                    using var req = new HttpRequestMessage(HttpMethod.Get, currentUri);
                    req.Headers.TryAddWithoutValidation("User-Agent", "WarToolsAI/0.1");
                    using var resp = await client.SendAsync(req, cts.Token).ConfigureAwait(false);
                    var code = (int)resp.StatusCode;
                    if (code >= 300 && code < 400)
                    {
                        var loc = resp.Headers.Location;
                        if (loc == null) throw new ToolExecutionException("REDIRECT_ERROR", "Redirect response missing Location header.");
                        currentUri = loc.IsAbsoluteUri ? loc : new Uri(currentUri, loc);
                        continue;
                    }
                    var ct = resp.Content.Headers.ContentType?.ToString() ?? "text/plain";
                    var body = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                    return (code, ct, body, currentUri.ToString());
                }
                catch (OperationCanceledException)
                {
                    throw new ToolExecutionException("TIMEOUT", $"HTTP request exceeded {timeoutMs}ms timeout.");
                }
            }
            throw new ToolExecutionException("TOO_MANY_REDIRECTS", "Exceeded maximum allowed redirects.");
        }

        internal static string StripHtml(string html)
        {
            var s = Regex.Replace(html, @"<script[\s\S]*?</script>", " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<style[\s\S]*?</style>", " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<nav[\s\S]*?</nav>", " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<[^>]+>", " ");
            return Regex.Replace(s, @"\s+", " ").Trim();
        }

        public static async Task<object> ExecuteAsync(string toolName, Dictionary<string, JsonElement> input, WarToolsSecurityConfig sec)
        {
            var url = ToolDispatcher.GetString(input, "url");
            switch (toolName)
            {
                case "web.fetch_markdown":
                {
                    var res = await SafeFetchAsync(url, sec, null).ConfigureAwait(false);
                    var titleM = Regex.Match(res.body, @"<title[^>]*>([\s\S]*?)</title>", RegexOptions.IgnoreCase);
                    var title = titleM.Success ? StripHtml(titleM.Groups[1].Value) : "Untitled";
                    var clean = Regex.Replace(res.body, @"<script[\s\S]*?</script>|<style[\s\S]*?</style>|<nav[\s\S]*?</nav>", "", RegexOptions.IgnoreCase);
                    clean = Regex.Replace(clean, @"<h1[^>]*>([\s\S]*?)</h1>", "\n# $1\n", RegexOptions.IgnoreCase);
                    clean = Regex.Replace(clean, @"<h2[^>]*>([\s\S]*?)</h2>", "\n## $1\n", RegexOptions.IgnoreCase);
                    clean = Regex.Replace(clean, @"<p[^>]*>([\s\S]*?)</p>", "\n$1\n", RegexOptions.IgnoreCase);
                    if (ToolDispatcher.GetBool(input, "includeLinks", true))
                        clean = Regex.Replace(clean, @"<a[^>]*href=[""']([^""']+)[""'][^>]*>([\s\S]*?)</a>", "[$2]($1)", RegexOptions.IgnoreCase);
                    clean = Regex.Replace(clean, @"<[^>]+>", "");
                    clean = WebUtility.HtmlDecode(clean);
                    clean = Regex.Replace(clean, @"\n{3,}", "\n\n").Trim();
                    var maxChars = Math.Min((int)(ToolDispatcher.GetDouble(input, "maxChars") ?? sec.MaxOutputChars), 32000);
                    var truncated = clean.Length > maxChars;
                    var outText = truncated ? clean.Substring(0, maxChars) : clean;
                    return new { url = res.finalUrl, title, markdown = outText, truncated, charCount = outText.Length };
                }
                case "web.fetch_json":
                {
                    var res = await SafeFetchAsync(url, sec, ToolDispatcher.GetDouble(input, "timeoutMs")).ConfigureAwait(false);
                    try
                    {
                        using var doc = JsonDocument.Parse(res.body);
                        return new { statusCode = res.statusCode, data = ToolDispatcher.ElementToObject(doc.RootElement), contentType = res.contentType };
                    }
                    catch
                    {
                        throw new ToolExecutionException("INVALID_JSON_RESPONSE", "Remote endpoint did not return valid JSON.");
                    }
                }
                case "web.extract_links":
                {
                    var res = await SafeFetchAsync(url, sec, null).ConfigureAwait(false);
                    var baseUri = new Uri(res.finalUrl);
                    var sameDomain = ToolDispatcher.GetBool(input, "sameDomainOnly");
                    var pat = ToolDispatcher.GetString(input, "filterPattern");
                    var links = new List<object>();
                    foreach (Match m in Regex.Matches(res.body, @"<a[^>]*href=[""']([^""'#][^""']*)[""'][^>]*>([\s\S]*?)</a>", RegexOptions.IgnoreCase))
                    {
                        if (links.Count >= 100) break;
                        if (Uri.TryCreate(baseUri, m.Groups[1].Value, out var resolved))
                        {
                            if (sameDomain && !string.Equals(resolved.Host, baseUri.Host, StringComparison.OrdinalIgnoreCase)) continue;
                            var txt = StripHtml(m.Groups[2].Value);
                            var href = resolved.ToString();
                            if (!string.IsNullOrEmpty(pat) && href.IndexOf(pat, StringComparison.Ordinal) < 0 && txt.IndexOf(pat, StringComparison.Ordinal) < 0) continue;
                            links.Add(new { text = string.IsNullOrEmpty(txt) ? href : txt, href });
                        }
                    }
                    return new { baseUrl = res.finalUrl, links, count = links.Count };
                }
                default:
                {
                    var res = await SafeFetchAsync(url, sec, null).ConfigureAwait(false);
                    string? GetMeta(string attr)
                    {
                        var m = Regex.Match(res.body, $@"<meta[^>]+(?:name|property)=[""']{Regex.Escape(attr)}[""'][^>]+content=[""']([^""']*)[""']", RegexOptions.IgnoreCase);
                        return m.Success ? m.Groups[1].Value : null;
                    }
                    var titleM = Regex.Match(res.body, @"<title[^>]*>([\s\S]*?)</title>", RegexOptions.IgnoreCase);
                    var langM = Regex.Match(res.body, @"<html[^>]+lang=[""']([^""']+)[""']", RegexOptions.IgnoreCase);
                    return new
                    {
                        title = titleM.Success ? StripHtml(titleM.Groups[1].Value) : "",
                        description = GetMeta("description") ?? GetMeta("og:description") ?? "",
                        author = GetMeta("author"),
                        publishedAt = GetMeta("article:published_time"),
                        language = langM.Success ? langM.Groups[1].Value : null
                    };
                }
            }
        }
    }

    internal static class JsonTools
    {
        public static object Execute(string toolName, Dictionary<string, JsonElement> input)
        {
            switch (toolName)
            {
                case "json.query":
                {
                    if (!input.TryGetValue("data", out var dataEl)) throw new ToolExecutionException("INVALID_INPUT", "data is required.");
                    if (dataEl.ValueKind == JsonValueKind.String)
                    {
                        try
                        {
                            using var parsed = JsonDocument.Parse(dataEl.GetString() ?? "");
                            dataEl = parsed.RootElement.Clone();
                        }
                        catch { throw new ToolExecutionException("INVALID_INPUT", "data string is not valid JSON."); }
                    }
                    var expr = Regex.Replace(ToolDispatcher.GetString(input, "expression", "$").Trim(), @"^\$\.?", "");
                    var current = new List<JsonElement> { dataEl };
                    if (!string.IsNullOrEmpty(expr))
                    {
                        var tokens = Regex.Replace(expr, @"\[(\d+|\*)\]", ".$1").Split(new[] { '.' }, StringSplitOptions.RemoveEmptyEntries);
                        foreach (var tok in tokens)
                        {
                            var next = new List<JsonElement>();
                            foreach (var item in current)
                            {
                                if (tok == "*")
                                {
                                    if (item.ValueKind == JsonValueKind.Array) next.AddRange(item.EnumerateArray());
                                    else if (item.ValueKind == JsonValueKind.Object) next.AddRange(item.EnumerateObject().Select(p => p.Value));
                                }
                                else if (int.TryParse(tok, out var idx) && item.ValueKind == JsonValueKind.Array)
                                {
                                    var arr = item.EnumerateArray().ToList();
                                    if (idx >= 0 && idx < arr.Count) next.Add(arr[idx]);
                                }
                                else if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty(tok, out var propVal))
                                {
                                    next.Add(propVal);
                                }
                            }
                            current = next;
                        }
                    }
                    var matches = current.Select(ToolDispatcher.ElementToObject).ToList();
                    return new { matches, count = matches.Count };
                }
                case "json.repair":
                {
                    var raw = ToolDispatcher.GetString(input, "rawText");
                    var fixes = new List<string>();
                    var fenced = Regex.Match(raw, @"```(?:json)?\s*([\s\S]*?)\s*```", RegexOptions.IgnoreCase);
                    if (fenced.Success) { raw = fenced.Groups[1].Value; fixes.Add("stripped_markdown_fence"); }
                    raw = raw.Trim();
                    if (Regex.IsMatch(raw, @",\s*[}\]]")) { raw = Regex.Replace(raw, @",\s*([}\]])", "$1"); fixes.Add("removed_trailing_commas"); }
                    if (raw.IndexOf('\'') >= 0 && raw.IndexOf('"') < 0) { raw = raw.Replace('\'', '"'); fixes.Add("normalized_single_quotes"); }
                    var openBraces = raw.Count(c => c == '{') - raw.Count(c => c == '}');
                    if (openBraces > 0) { raw += new string('}', openBraces); fixes.Add("closed_missing_braces"); }
                    var openBrackets = raw.Count(c => c == '[') - raw.Count(c => c == ']');
                    if (openBrackets > 0) { raw += new string(']', openBrackets); fixes.Add("closed_missing_brackets"); }
                    try
                    {
                        using var doc = JsonDocument.Parse(raw);
                        return new { repaired = true, data = ToolDispatcher.ElementToObject(doc.RootElement), fixesApplied = fixes };
                    }
                    catch { throw new ToolExecutionException("REPAIR_FAILED", "Could not repair malformed JSON input."); }
                }
                case "json.validate":
                {
                    if (!input.TryGetValue("schema", out var schema) || schema.ValueKind != JsonValueKind.Object)
                        throw new ToolExecutionException("INVALID_INPUT", "schema object is required.");
                    input.TryGetValue("data", out var data);
                    var errors = ValidateSimple(data, schema, "$");
                    return new { valid = errors.Count == 0, errors };
                }
                case "json.diff":
                {
                    var before = input.TryGetValue("before", out var bEl) && bEl.ValueKind == JsonValueKind.Object
                        ? bEl.EnumerateObject().ToDictionary(p => p.Name, p => p.Value)
                        : new Dictionary<string, JsonElement>();
                    var after = input.TryGetValue("after", out var aEl) && aEl.ValueKind == JsonValueKind.Object
                        ? aEl.EnumerateObject().ToDictionary(p => p.Name, p => p.Value)
                        : new Dictionary<string, JsonElement>();
                    var added = new Dictionary<string, object?>();
                    var removed = new Dictionary<string, object?>();
                    var modified = new Dictionary<string, object?>();
                    foreach (var kv in after)
                    {
                        if (!before.ContainsKey(kv.Key)) added[kv.Key] = ToolDispatcher.ElementToObject(kv.Value);
                        else if (kv.Value.GetRawText() != before[kv.Key].GetRawText())
                            modified[kv.Key] = new { before = ToolDispatcher.ElementToObject(before[kv.Key]), after = ToolDispatcher.ElementToObject(kv.Value) };
                    }
                    foreach (var kv in before)
                    {
                        if (!after.ContainsKey(kv.Key)) removed[kv.Key] = ToolDispatcher.ElementToObject(kv.Value);
                    }
                    return new { hasChanges = added.Count > 0 || removed.Count > 0 || modified.Count > 0, added, removed, modified };
                }
                default:
                {
                    if (!input.TryGetValue("data", out var dataEl) || dataEl.ValueKind != JsonValueKind.Object)
                        throw new ToolExecutionException("INVALID_INPUT", "data must be a JSON object.");
                    var mode = ToolDispatcher.GetString(input, "mode", "flatten");
                    var sep = ToolDispatcher.GetString(input, "separator", ".");
                    if (string.IsNullOrEmpty(sep)) sep = ".";
                    var result = new Dictionary<string, object?>();
                    if (mode == "unflatten")
                    {
                        foreach (var prop in dataEl.EnumerateObject())
                        {
                            var parts = prop.Name.Split(new[] { sep }, StringSplitOptions.None);
                            var cur = result;
                            for (var i = 0; i < parts.Length - 1; i++)
                            {
                                if (!cur.TryGetValue(parts[i], out var sub) || !(sub is Dictionary<string, object?> subDict))
                                {
                                    subDict = new Dictionary<string, object?>();
                                    cur[parts[i]] = subDict;
                                }
                                cur = subDict;
                            }
                            cur[parts[parts.Length - 1]] = ToolDispatcher.ElementToObject(prop.Value);
                        }
                        return new { result };
                    }
                    void Walk(JsonElement obj, string prefix)
                    {
                        foreach (var prop in obj.EnumerateObject())
                        {
                            var k = string.IsNullOrEmpty(prefix) ? prop.Name : $"{prefix}{sep}{prop.Name}";
                            if (prop.Value.ValueKind == JsonValueKind.Object) Walk(prop.Value, k);
                            else result[k] = ToolDispatcher.ElementToObject(prop.Value);
                        }
                    }
                    Walk(dataEl, "");
                    return new { result };
                }
            }
        }

        private static List<object> ValidateSimple(JsonElement data, JsonElement schema, string path)
        {
            var errors = new List<object>();
            if (schema.TryGetProperty("type", out var typeProp) && typeProp.ValueKind == JsonValueKind.String)
            {
                var expected = typeProp.GetString() ?? "";
                var actual = data.ValueKind switch
                {
                    JsonValueKind.Array => "array",
                    JsonValueKind.Object => "object",
                    JsonValueKind.String => "string",
                    JsonValueKind.Number => "number",
                    JsonValueKind.True or JsonValueKind.False => "boolean",
                    _ => "null"
                };
                if (actual != (expected == "integer" ? "number" : expected))
                {
                    errors.Add(new { path, message = $"Expected {expected}, got {actual}" });
                    return errors;
                }
            }
            if (data.ValueKind == JsonValueKind.Number && data.TryGetDouble(out var num))
            {
                if (schema.TryGetProperty("minimum", out var minP) && minP.TryGetDouble(out var minV) && num < minV)
                    errors.Add(new { path, message = $"Value {num} is less than minimum {minV}" });
                if (schema.TryGetProperty("maximum", out var maxP) && maxP.TryGetDouble(out var maxV) && num > maxV)
                    errors.Add(new { path, message = $"Value {num} exceeds maximum {maxV}" });
            }
            if (data.ValueKind == JsonValueKind.Object)
            {
                if (schema.TryGetProperty("required", out var reqP) && reqP.ValueKind == JsonValueKind.Array)
                {
                    foreach (var r in reqP.EnumerateArray())
                    {
                        var rk = r.GetString() ?? "";
                        if (!data.TryGetProperty(rk, out var rv) || rv.ValueKind == JsonValueKind.Null)
                            errors.Add(new { path = $"{path}.{rk}", message = "Required field is missing" });
                    }
                }
                if (schema.TryGetProperty("properties", out var propsP) && propsP.ValueKind == JsonValueKind.Object)
                {
                    foreach (var p in propsP.EnumerateObject())
                    {
                        if (data.TryGetProperty(p.Name, out var val))
                            errors.AddRange(ValidateSimple(val, p.Value, $"{path}.{p.Name}"));
                    }
                }
            }
            return errors;
        }
    }
}
