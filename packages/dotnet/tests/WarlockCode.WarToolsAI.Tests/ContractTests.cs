using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class ContractTests : IDisposable
    {
        private readonly HttpListener _listener;
        private readonly string _baseUrl;

        public ContractTests()
        {
            var port = GetFreePort();
            _baseUrl = $"http://127.0.0.1:{port}";
            _listener = new HttpListener();
            _listener.Prefixes.Add(_baseUrl + "/");
            _listener.Start();
            _ = Task.Run(ServeAsync);
        }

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
                try
                {
                    var ctx = await _listener.GetContextAsync();
                    var path = ctx.Request.Url?.AbsolutePath ?? "/";
                    if (path == "/article")
                    {
                        var html = Encoding.UTF8.GetBytes("<!doctype html><html lang=\"en\"><head><title>WarTools Article</title><meta name=\"author\" content=\"WarlockCode\" /></head><body><h1>WarTools Article</h1><p>Hello World</p><a href=\"/docs\">Docs</a><a href=\"https://external.example.org\">Ext</a></body></html>");
                        ctx.Response.ContentType = "text/html; charset=utf-8";
                        await ctx.Response.OutputStream.WriteAsync(html, 0, html.Length);
                    }
                    else if (path == "/api/data")
                    {
                        var json = Encoding.UTF8.GetBytes("{\"service\":\"wartools\",\"ok\":true}");
                        ctx.Response.ContentType = "application/json";
                        await ctx.Response.OutputStream.WriteAsync(json, 0, json.Length);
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
                catch { break; }
            }
        }

        [Fact]
        public async Task All17DomainContractsPass()
        {
            var repoRoot = FindRepoRoot();
            var contractsDir = Path.Combine(repoRoot, "spec", "contracts");
            var files = Directory.GetFiles(contractsDir, "*.json").OrderBy(x => x, StringComparer.Ordinal).ToArray();
            Assert.Equal(17, files.Length);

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

                        if (c.TryGetProperty("createSymlinkEscape", out var sym))
                        {
                            var outside = Path.Combine(tmp, "outside.txt");
                            File.WriteAllText(outside, "SECRET");
                            File.CreateSymbolicLink(Path.Combine(fsRoot, sym.GetProperty("linkName").GetString()!), outside);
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
                            Store = c.TryGetProperty("persistentStore", out var ps) && ps.GetBoolean() ? new JsonFileKvStore(storeFile) : null,
                            TraceSink = c.TryGetProperty("useTraceSink", out var ts) && ts.GetBoolean() ? new FileTraceSink(traceFile) : null
                        });

                        var kit = BuildKit();
                        JsonElement Substitute(JsonElement el) =>
                            JsonDocument.Parse(el.GetRawText().Replace("{{LOCAL_HTTP_URL}}", _baseUrl)).RootElement.Clone();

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

                        var res = await kit.ExecuteAsync(tool, Substitute(c.GetProperty("input")));
                        var expect = c.GetProperty("expect");
                        Assert.Equal(expect.GetProperty("ok").GetBoolean(), res.Ok);
                        if (!res.Ok && expect.TryGetProperty("errorCode", out var ec))
                            Assert.Equal(ec.GetString(), res.Error?.Code);
                        if (expect.TryGetProperty("metaTruncated", out var mt))
                            Assert.Equal(mt.GetBoolean(), res.Meta.Truncated);
                    }
                    finally
                    {
                        try { Directory.Delete(tmp, true); } catch { }
                    }
                }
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
