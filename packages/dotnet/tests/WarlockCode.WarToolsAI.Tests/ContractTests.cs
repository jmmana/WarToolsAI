using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI;
using WarlockCode.WarToolsAI.Sqlite;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class ContractTests : IDisposable
    {
        private static readonly JsonSerializerOptions RawJson = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
        private readonly HttpListener _listener;
        private readonly string _baseUrl;

        private static IKvStore? MakeStore(JsonElement c, string storeFile)
        {
            if (!c.TryGetProperty("persistentStore", out var ps)) return null;
            if (ps.ValueKind == JsonValueKind.String && ps.GetString() == "sqlite") return new SqliteKvStore(storeFile + ".db");
            return ps.ValueKind == JsonValueKind.True ? new JsonFileKvStore(storeFile) : null;
        }

        public ContractTests()
        {
            var port = GetFreePort();
            _baseUrl = $"http://127.0.0.1:{port}";
            _listener = new HttpListener();
            _listener.Prefixes.Add(_baseUrl + "/");
            _listener.Start();
            _ = Task.Run(ServeAsync);
        }

        private readonly HashSet<string> _flakySeen = new HashSet<string>();

        private static int GetFreePort()
        {
            var l = new TcpListener(IPAddress.Loopback, 0);
            l.Start();
            var port = ((IPEndPoint)l.LocalEndpoint).Port;
            l.Stop();
            return port;
        }

        private async Task ServeAsync()
        {
            while (_listener.IsListening)
            {
                HttpListenerContext ctx;
                try { ctx = await _listener.GetContextAsync(); }
                catch { break; }
                try
                {
                    var path = ctx.Request.Url?.AbsolutePath ?? "/";
                    if (path == "/article")
                    {
                        var html = Encoding.UTF8.GetBytes("<!doctype html><html lang=\"en\"><head><title>WarTools Article</title><meta name=\"description\" content=\"Deterministic tool execution\" /><meta name=\"author\" content=\"WarlockCode\" /></head><body><h1>WarTools Article</h1><p>Hello World from local contract server.</p><a href=\"/docs\">Internal Docs</a><a href=\"https://external.example.org/out\">External Link</a></body></html>");
                        ctx.Response.ContentType = "text/html; charset=utf-8";
                        await ctx.Response.OutputStream.WriteAsync(html, 0, html.Length);
                    }
                    else if (path == "/api/data")
                    {
                        var json = Encoding.UTF8.GetBytes("{\"service\":\"wartools\",\"ok\":true}");
                        ctx.Response.ContentType = "application/json";
                        await ctx.Response.OutputStream.WriteAsync(json, 0, json.Length);
                    }
                    else if (path == "/flaky" || path == "/ratelimit")
                    {
                        var key = ctx.Request.Url?.PathAndQuery ?? path;
                        bool first;
                        lock (_flakySeen) first = _flakySeen.Add(key);
                        if (path == "/ratelimit") ctx.Response.StatusCode = 429;
                        else if (first) ctx.Response.StatusCode = 503;
                        else
                        {
                            var json = Encoding.UTF8.GetBytes("{\"flaky\":\"ok\"}");
                            ctx.Response.ContentType = "application/json";
                            await ctx.Response.OutputStream.WriteAsync(json, 0, json.Length);
                        }
                    }
                    else if (path == "/slow")
                    {
                        await Task.Delay(500);
                        var json = Encoding.UTF8.GetBytes("{}");
                        await ctx.Response.OutputStream.WriteAsync(json, 0, json.Length);
                    }
                    else
                    {
                        ctx.Response.StatusCode = 404;
                    }
                    ctx.Response.Close();
                }
                catch { /* client aborted (e.g. /slow timeout); keep serving */ }
            }
        }

        [Fact]
        public async Task AllDomainContractsPass()
        {
            var repoRoot = FindRepoRoot();
            var contractsDir = Path.Combine(repoRoot, "spec", "contracts");
            var files = Directory.GetFiles(contractsDir, "*.json").OrderBy(x => x, StringComparer.Ordinal).ToArray();
            Assert.True(files.Length > 0, "Expected contract files in spec/contracts");

            foreach (var file in files)
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(file, Encoding.UTF8));
                foreach (var c in doc.RootElement.GetProperty("cases").EnumerateArray())
                {
                    var id = c.GetProperty("id").GetString() ?? "";
                    var tool = c.GetProperty("tool").GetString() ?? "";
                    var tmp = Path.Combine(Path.GetTempPath(), "wartools-dotnet-" + Guid.NewGuid().ToString("N"));
                    Directory.CreateDirectory(tmp);
                    try
                    {
                        var fsRoot = Path.Combine(tmp, "sandbox");
                        Directory.CreateDirectory(fsRoot);
                        var storeFile = Path.Combine(tmp, "store.json");
                        var traceFile = Path.Combine(tmp, "trace.jsonl");

                        Directory.CreateDirectory(Path.Combine(tmp, "sandbox2"));
                        File.WriteAllText(Path.Combine(tmp, "sandbox2", "secret.txt"), "SECRET_OUTSIDE_SANDBOX");

                        if (c.TryGetProperty("createSymlinkEscape", out var sym))
                        {
                            // kind: "file" (default) -> outside file, "dir" -> outside dir holding a secret file, "dangling" -> missing outside file
                            var kind = sym.TryGetProperty("kind", out var kEl) ? kEl.GetString() : "file";
                            var linkPath = Path.Combine(fsRoot, sym.GetProperty("linkName").GetString()!);
                            if (kind == "dir")
                            {
                                var outsideDir = Path.Combine(tmp, "outside_dir");
                                Directory.CreateDirectory(outsideDir);
                                File.WriteAllText(Path.Combine(outsideDir, "SECRET_OUTSIDE_SANDBOX.txt"), "SECRET_OUTSIDE_SANDBOX");
                                Directory.CreateSymbolicLink(linkPath, outsideDir);
                            }
                            else if (kind == "dangling")
                            {
                                File.CreateSymbolicLink(linkPath, Path.Combine(tmp, "outside_missing.txt"));
                            }
                            else
                            {
                                var outside = Path.Combine(tmp, "outside_secret.txt");
                                File.WriteAllText(outside, "SECRET_OUTSIDE_SANDBOX");
                                File.CreateSymbolicLink(linkPath, outside);
                            }
                        }

                        var cfg = c.GetProperty("config");
                        var sec = cfg.TryGetProperty("security", out var sEl)
                            ? JsonSerializer.Deserialize<WarToolsSecurityConfig>(sEl.GetRawText()) ?? new WarToolsSecurityConfig()
                            : new WarToolsSecurityConfig();
                        if (c.TryGetProperty("useSandboxFs", out var ufs) && ufs.GetBoolean()) sec.FsRoot = fsRoot;

                        WarTools BuildKit() => WarTools.Create(new WarToolsOptions
                        {
                            Preset = cfg.TryGetProperty("preset", out var pEl) ? (pEl.GetString() ?? "none") : "none",
                            Enable = cfg.TryGetProperty("enable", out var eEl)
                                ? eEl.EnumerateArray().Select(x => x.GetString() ?? "").ToArray()
                                : Array.Empty<string>(),
                            Security = sec,
                            Runtime = BuildRuntime(cfg),
                            Store = MakeStore(c, storeFile),
                            TraceSink = c.TryGetProperty("useTraceSink", out var ts) && ts.GetBoolean() ? new FileTraceSink(traceFile) : null
                        });

                        var kit = BuildKit();
                        var lastApprovalId = "";
                        JsonElement Substitute(JsonElement el) =>
                            JsonDocument.Parse(el.GetRawText().Replace("{{LOCAL_HTTP_URL}}", _baseUrl).Replace("{{LAST_APPROVAL_ID}}", lastApprovalId)).RootElement.Clone();

                        if (c.TryGetProperty("setup", out var setup))
                        {
                            foreach (var step in setup.EnumerateArray())
                            {
                                var sr = await kit.ExecuteAsync(step.GetProperty("tool").GetString()!, Substitute(step.GetProperty("input")));
                                Assert.True(sr.Ok, $"{id} setup failed: {sr.Error?.Message}");
                            }
                        }

                        if (c.TryGetProperty("restartInstance", out var ri) && ri.GetBoolean()) kit = BuildKit();

                        if (c.TryGetProperty("preInput", out var pre))
                        {
                            foreach (var step in pre.EnumerateArray())
                            {
                                var pr = await kit.ExecuteAsync(step.GetProperty("tool").GetString()!, Substitute(step.GetProperty("input")));
                                Assert.True(pr.Ok, $"{id} preInput failed: {pr.Error?.Message}");
                            }
                        }

                        if (c.TryGetProperty("steps", out var stepsEl))
                        {
                            foreach (var st in stepsEl.EnumerateArray())
                            {
                                if (st.TryGetProperty("sleepMs", out var sl)) { await Task.Delay(sl.GetInt32()); continue; }
                                if (st.TryGetProperty("approve", out _)) { Assert.True(kit.Approve(lastApprovalId), $"{id}: approve step failed"); continue; }
                                if (st.TryGetProperty("deny", out _)) { Assert.True(kit.Deny(lastApprovalId), $"{id}: deny step failed"); continue; }
                                var sres = await kit.ExecuteAsync(st.GetProperty("tool").GetString()!, Substitute(st.GetProperty("input")));
                                if (sres.Meta.ApprovalId != null) lastApprovalId = sres.Meta.ApprovalId;
                                if (st.TryGetProperty("expect", out var sex))
                                {
                                    Assert.True(sex.GetProperty("ok").GetBoolean() == sres.Ok, $"{id}: step ok mismatch ({sres.Error?.Code})");
                                    if (sex.TryGetProperty("errorCode", out var sec2)) Assert.Equal(sec2.GetString(), sres.Error?.Code);
                                }
                            }
                        }

                        var res = await kit.ExecuteAsync(tool, Substitute(c.GetProperty("input")));
                        var expect = c.GetProperty("expect");
                        Assert.True(expect.GetProperty("ok").GetBoolean() == res.Ok, $"{id}: expected ok={expect.GetProperty("ok").GetBoolean()}, got ok={res.Ok} ({res.Error?.Code}: {res.Error?.Message})");
                        if (!res.Ok && expect.TryGetProperty("errorCode", out var ec))
                            Assert.Equal(ec.GetString(), res.Error?.Code);
                        if (expect.TryGetProperty("metaKeys", out var mk))
                        {
                            var mEl = JsonSerializer.SerializeToElement(res.Meta);
                            foreach (var mkk in mk.EnumerateArray())
                                Assert.True(mEl.TryGetProperty(mkk.GetString()!, out _), $"{id}: meta missing {mkk.GetString()}");
                        }
                        if (expect.TryGetProperty("metaKeysAbsent", out var mka))
                        {
                            var mEl2 = JsonSerializer.SerializeToElement(res.Meta);
                            foreach (var k in mka.EnumerateArray())
                                Assert.False(mEl2.TryGetProperty(k.GetString()!, out _), $"{id}: meta unexpectedly has {k.GetString()}");
                        }
                        if (expect.TryGetProperty("metaEquals", out var me))
                        {
                            var metaEl = JsonSerializer.SerializeToElement(res.Meta);
                            foreach (var kv in me.EnumerateObject())
                            {
                                var hasMeta = metaEl.TryGetProperty(kv.Name, out var actualMeta);
                                Assert.True(hasMeta && JsonDeepEquals(actualMeta, kv.Value), $"{id}: meta.{kv.Name} mismatch");
                            }
                        }
                        if (expect.TryGetProperty("metaTruncated", out var mt))
                            Assert.Equal(mt.GetBoolean(), res.Meta.Truncated);
                        if (expect.TryGetProperty("dataKeys", out _) || expect.TryGetProperty("dataEquals", out _) || expect.TryGetProperty("dataContains", out _))
                            Assert.True(res.Data is not null && JsonSerializer.SerializeToElement(res.Data).ValueKind == JsonValueKind.Object, $"{id}: expected data to be a non-null object");
                        if (res.Data is not null && JsonSerializer.SerializeToElement(res.Data) is { ValueKind: JsonValueKind.Object } dataEl)
                        {
                            if (expect.TryGetProperty("dataKeys", out var dk))
                                foreach (var key in dk.EnumerateArray())
                                    Assert.True(dataEl.TryGetProperty(key.GetString()!, out _), $"{id}: missing expected key \"{key.GetString()}\"");
                            if (expect.TryGetProperty("dataEquals", out var de))
                                foreach (var kv in de.EnumerateObject())
                                {
                                    var has = dataEl.TryGetProperty(kv.Name, out var actual);
                                    Assert.True(has && JsonDeepEquals(actual, kv.Value), $"{id}: data.{kv.Name} mismatch (expected {kv.Value.GetRawText()}, got {(has ? actual.GetRawText() : "<missing>")})");
                                }
                            if (expect.TryGetProperty("dataContains", out var dc))
                                foreach (var kv in dc.EnumerateObject())
                                {
                                    var text = dataEl.TryGetProperty(kv.Name, out var v) ? JsString(v) : "";
                                    var sub = JsString(kv.Value);
                                    Assert.True(text.Contains(sub, StringComparison.Ordinal), $"{id}: data.{kv.Name} did not contain \"{sub}\"");
                                }
                        }
                        // Substring checks over the whole JSON-serialized data (e.g. nested entries/matches).
                        if (expect.TryGetProperty("dataContainsText", out var dct))
                            Assert.True(JsonSerializer.Serialize(res.Data, RawJson).Contains(dct.GetString()!), $"{id}: data did not contain \"{dct.GetString()}\"");
                        if (expect.TryGetProperty("dataNotContainsText", out var dnct))
                            Assert.False(JsonSerializer.Serialize(res.Data, RawJson).Contains(dnct.GetString()!), $"{id}: data leaked \"{dnct.GetString()}\"");
                        if (c.TryGetProperty("useTraceSink", out var uts) && uts.GetBoolean() && res.Ok)
                        {
                            Assert.True(File.Exists(traceFile), $"{id}: trace sink file was not written");
                            var sessionId = c.GetProperty("input").TryGetProperty("sessionId", out var sidEl) ? sidEl.GetString()! : "default";
                            var exported = kit.ExportTraces(sessionId);
                            Assert.Single(exported);
                            // Secrets must never reach the sink: check both the file written and the exported events.
                            var traceText = File.ReadAllText(traceFile) + JsonSerializer.Serialize(exported, RawJson);
                            if (expect.TryGetProperty("traceContainsText", out var tct))
                                Assert.True(traceText.Contains(tct.GetString()!), $"{id}: trace did not contain \"{tct.GetString()}\"");
                            if (expect.TryGetProperty("traceNotContainsText", out var tnct))
                            {
                                var leaks = tnct.ValueKind == JsonValueKind.Array ? tnct.EnumerateArray().Select(x => x.GetString()!).ToList() : new List<string> { tnct.GetString()! };
                                foreach (var leak in leaks) Assert.False(traceText.Contains(leak), $"{id}: trace leaked \"{leak}\"");
                            }
                        }
                    }
                    finally
                    {
                        try { Directory.Delete(tmp, true); } catch { }
                    }
                }
            }
        }

        [Fact]
        public async Task Fs_symlinked_directory_cannot_escape_sandbox()
        {
            var tmp = Path.Combine(Path.GetTempPath(), "wartools-dotnet-" + Guid.NewGuid().ToString("N"));
            var root = Path.Combine(tmp, "root");
            var outside = Path.Combine(tmp, "outside");
            Directory.CreateDirectory(Path.Combine(root, "inside"));
            Directory.CreateDirectory(outside);
            try
            {
                File.WriteAllText(Path.Combine(outside, "existing.txt"), "SECRET");
                try
                {
                    Directory.CreateSymbolicLink(Path.Combine(root, "linkout"), outside);
                    Directory.CreateSymbolicLink(Path.Combine(root, "linkin"), Path.Combine(root, "inside"));
                    File.CreateSymbolicLink(Path.Combine(root, "dangling.txt"), Path.Combine(outside, "ghost.txt"));
                    File.CreateSymbolicLink(Path.Combine(root, "dangling_in.txt"), Path.Combine(root, "inside", "ghost.txt"));
                    // "b2/../inside2" must resolve ".." after following b2 (-> outside/sub), i.e. to outside/inside2.
                    Directory.CreateDirectory(Path.Combine(outside, "sub"));
                    Directory.CreateDirectory(Path.Combine(outside, "inside2"));
                    Directory.CreateDirectory(Path.Combine(root, "inside2"));
                    Directory.CreateSymbolicLink(Path.Combine(root, "b2"), Path.Combine("..", "outside", "sub"));
                    Directory.CreateSymbolicLink(Path.Combine(root, "a2"), Path.Combine("b2", "..", "inside2"));
                }
                catch (Exception) { return; } // symlinks unavailable (e.g. Windows without privilege)

                var kit = WarTools.Create(new WarToolsOptions
                {
                    Preset = "none",
                    Enable = new[] { "fs.*" },
                    Security = new WarToolsSecurityConfig { FsRoot = root },
                    Runtime = new RuntimeOptions { Approval = new ApprovalOptions { Mode = "off" } }
                });
                JsonElement J(string json) => JsonDocument.Parse(json).RootElement.Clone();

                var w = await kit.ExecuteAsync("fs.write_file", J("{\"relativePath\":\"linkout/new.txt\",\"content\":\"x\"}"));
                Assert.False(w.Ok);
                Assert.Equal("SANDBOX_PATH_DENIED", w.Error?.Code);
                Assert.False(File.Exists(Path.Combine(outside, "new.txt")));

                var r = await kit.ExecuteAsync("fs.read_file", J("{\"relativePath\":\"linkout/existing.txt\"}"));
                Assert.False(r.Ok);
                Assert.Equal("SANDBOX_PATH_DENIED", r.Error?.Code);

                var wd = await kit.ExecuteAsync("fs.write_file", J("{\"relativePath\":\"dangling.txt\",\"content\":\"x\"}"));
                Assert.False(wd.Ok);
                Assert.Equal("SANDBOX_PATH_DENIED", wd.Error?.Code);
                Assert.False(File.Exists(Path.Combine(outside, "ghost.txt")));

                var wdi = await kit.ExecuteAsync("fs.write_file", J("{\"relativePath\":\"dangling_in.txt\",\"content\":\"x\"}"));
                Assert.False(wdi.Ok);
                Assert.Equal("SANDBOX_PATH_DENIED", wdi.Error?.Code);
                Assert.False(File.Exists(Path.Combine(root, "inside", "ghost.txt")));

                var wc = await kit.ExecuteAsync("fs.write_file", J("{\"relativePath\":\"a2/new.txt\",\"content\":\"x\"}"));
                Assert.False(wc.Ok);
                Assert.Equal("SANDBOX_PATH_DENIED", wc.Error?.Code);
                Assert.False(File.Exists(Path.Combine(outside, "inside2", "new.txt")));

#if NET8_0_OR_GREATER
                var w2 = await kit.ExecuteAsync("fs.write_file", J("{\"relativePath\":\"linkin/ok.txt\",\"content\":\"hi\"}"));
                Assert.True(w2.Ok, w2.Error?.Message);
                var r2 = await kit.ExecuteAsync("fs.read_file", J("{\"relativePath\":\"linkin/ok.txt\"}"));
                Assert.True(r2.Ok, r2.Error?.Message);
#endif
                var w3 = await kit.ExecuteAsync("fs.write_file", J("{\"relativePath\":\"sub/new.txt\",\"content\":\"hi\"}"));
                Assert.True(w3.Ok, w3.Error?.Message);
            }
            finally
            {
                try { Directory.Delete(tmp, true); } catch { }
            }
        }

        // Contract cases opt in to the approval gate via config.runtime; otherwise it is off.
        private static RuntimeOptions BuildRuntime(JsonElement cfg)
        {
            var ap = new ApprovalOptions { Mode = "off" };
            if (cfg.TryGetProperty("runtime", out var rt) && rt.TryGetProperty("approval", out var a))
            {
                ap.Mode = a.TryGetProperty("mode", out var m) ? (m.GetString() ?? "required") : "required";
                if (a.TryGetProperty("ttlMs", out var t)) ap.TtlMs = t.GetInt64();
                // approval.onRequest is "approve" | "deny" | "throw" and maps to a host callback.
                if (a.TryGetProperty("onRequest", out var orq))
                {
                    var decision = orq.GetString();
                    ap.OnRequest = req =>
                    {
                        if (decision == "throw") throw new InvalidOperationException("host failure");
                        return Task.FromResult(decision == "approve" && req.ArgsHash.Length == 16 && req.ApprovalId.StartsWith("apr_", StringComparison.Ordinal));
                    };
                }
            }
            var opts = new RuntimeOptions { Approval = ap };
            if (cfg.TryGetProperty("runtime", out var rt2))
            {
                if (rt2.TryGetProperty("retry", out var r))
                {
                    opts.Retry = new RetryOptions
                    {
                        Tools = r.TryGetProperty("tools", out var rtl) ? rtl.EnumerateArray().Select(x => x.GetString() ?? "").ToList() : null,
                        MaxAttempts = r.TryGetProperty("maxAttempts", out var ma) ? ma.GetInt32() : (int?)null,
                        BaseDelayMs = r.TryGetProperty("baseDelayMs", out var bd) ? bd.GetInt32() : (int?)null,
                        MaxDelayMs = r.TryGetProperty("maxDelayMs", out var xd) ? xd.GetInt32() : (int?)null,
                        Jitter = r.TryGetProperty("jitter", out var jt) ? jt.GetDouble() : (double?)null,
                        AllowSideEffects = r.TryGetProperty("allowSideEffects", out var ase) && ase.GetBoolean()
                    };
                }
                if (rt2.TryGetProperty("idempotency", out var idm))
                {
                    opts.Idempotency = new IdempotencyOptions
                    {
                        Tools = idm.TryGetProperty("tools", out var itl) ? itl.EnumerateArray().Select(x => x.GetString() ?? "").ToList() : null,
                        TtlMs = idm.TryGetProperty("ttlMs", out var tt) ? tt.GetInt64() : (long?)null,
                        AllowSideEffects = idm.TryGetProperty("allowSideEffects", out var ase2) && ase2.GetBoolean()
                    };
                }
            }
            return opts;
        }

        private static string JsString(JsonElement v) => v.ValueKind switch
        {
            JsonValueKind.String => v.GetString() ?? "",
            JsonValueKind.Null => "",
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => v.GetRawText()
        };

        private static bool JsonDeepEquals(JsonElement a, JsonElement b)
        {
            if (a.ValueKind != b.ValueKind)
                return (a.ValueKind == JsonValueKind.True || a.ValueKind == JsonValueKind.False) && (b.ValueKind == JsonValueKind.True || b.ValueKind == JsonValueKind.False) && a.GetBoolean() == b.GetBoolean();
            switch (a.ValueKind)
            {
                case JsonValueKind.Object:
                    var pa = a.EnumerateObject().ToDictionary(p => p.Name, p => p.Value);
                    var pb = b.EnumerateObject().ToDictionary(p => p.Name, p => p.Value);
                    return pa.Count == pb.Count && pa.All(kv => pb.TryGetValue(kv.Key, out var o) && JsonDeepEquals(kv.Value, o));
                case JsonValueKind.Array:
                    var la = a.EnumerateArray().ToList();
                    var lb = b.EnumerateArray().ToList();
                    return la.Count == lb.Count && la.Zip(lb, JsonDeepEquals).All(x => x);
                case JsonValueKind.Number: return a.GetDouble() == b.GetDouble();
                case JsonValueKind.String: return a.GetString() == b.GetString();
                default: return true;
            }
        }

        private static string FindRepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                if (Directory.Exists(Path.Combine(dir.FullName, "spec", "contracts"))) return dir.FullName;
                dir = dir.Parent;
            }
            throw new DirectoryNotFoundException("Could not find spec/contracts");
        }

        public void Dispose()
        {
            _listener.Stop();
            _listener.Close();
        }
    }
}
