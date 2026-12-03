using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.Json;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class EncodingTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("encoding.base64", ToolRegistry.Sync(Base64));
            map.Add("encoding.jwt_inspect", ToolRegistry.Sync(JwtInspect));
        }

        private static object Base64(ToolContext c)
        {
            var input = c.Input;
            var raw = GetString(input, "input");
            var action = GetString(input, "action", "encode");
            var urlSafe = GetBool(input, "urlSafe");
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

        private static object JwtInspect(ToolContext c)
        {
            var parts = GetString(c.Input, "token").Split('.');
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
                    header = ElementToObject(hDoc.RootElement),
                    payload = ElementToObject(pDoc.RootElement),
                    isExpired = expMs.HasValue && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= expMs.Value,
                    expiresAt = expMs.HasValue ? DateTimeOffset.FromUnixTimeMilliseconds(expMs.Value).ToString("o", CultureInfo.InvariantCulture) : null
                };
            }
            catch { throw new ToolExecutionException("INVALID_JWT", "Could not decode JWT header or payload."); }
        }
    }
}
