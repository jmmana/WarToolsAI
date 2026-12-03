using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class CryptoTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("crypto.hash", ToolRegistry.Sync(Hash));
            map.Add("crypto.uuid", ToolRegistry.Sync(Uuid));
        }

        private static object Hash(ToolContext c)
        {
            var input = c.Input;
            var algo = GetString(input, "algorithm", "sha256").ToLowerInvariant();
            var content = GetString(input, "content");
            var enc = GetString(input, "encoding", "utf8");
            var data = enc == "base64" ? Convert.FromBase64String(content) : Encoding.UTF8.GetBytes(content);
            byte[] hash;
            if (algo == "sha256") { using var h = SHA256.Create(); hash = h.ComputeHash(data); }
            else if (algo == "sha384") { using var h = SHA384.Create(); hash = h.ComputeHash(data); }
            else if (algo == "sha512") { using var h = SHA512.Create(); hash = h.ComputeHash(data); }
            else throw new ToolExecutionException("INVALID_INPUT", "algorithm must be sha256, sha384, or sha512.");
            var hex = string.Concat(hash.Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
            return new { algorithm = algo, hex, base64 = Convert.ToBase64String(hash) };
        }

        private static object Uuid(ToolContext c)
        {
            var input = c.Input;
            var version = input.TryGetValue("version", out var verEl) && verEl.ValueKind != JsonValueKind.Null
                ? (verEl.ValueKind == JsonValueKind.String ? verEl.GetString() : null)
                : "v4";
            if (version != "v4" && version != "v7" && version != "ulid")
                throw new ToolExecutionException("INVALID_INPUT", "version must be v4, v7, or ulid.");
            var count = Math.Max(1, Math.Min((int)(GetDouble(input, "count") ?? 1), 50));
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
    }
}
