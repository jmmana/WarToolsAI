using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;

namespace WarlockCode.WarToolsAI.Lib
{
    internal static class NetGuard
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

        internal static async Task<(int statusCode, string contentType, string body, string finalUrl)> SafeFetchAsync(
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
                    if (code == 429) throw new ToolExecutionException("RATE_LIMITED", "Remote server answered 429 Too Many Requests.", true, true);
                    if (code == 502 || code == 503 || code == 504) throw new ToolExecutionException("UPSTREAM_UNAVAILABLE", $"Remote server answered {code}.", true, true);
                    var ct = resp.Content.Headers.ContentType?.ToString() ?? "text/plain";
                    var body = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                    return (code, ct, body, currentUri.ToString());
                }
                catch (OperationCanceledException)
                {
                    throw new ToolExecutionException("TIMEOUT", $"HTTP request exceeded {timeoutMs}ms timeout.", true, true);
                }
                catch (HttpRequestException ex)
                {
                    throw new ToolExecutionException("HTTP_REQUEST_FAILED", ex.Message, true, true);
                }
            }
            throw new ToolExecutionException("TOO_MANY_REDIRECTS", "Exceeded maximum allowed redirects.");
        }
    }
}
