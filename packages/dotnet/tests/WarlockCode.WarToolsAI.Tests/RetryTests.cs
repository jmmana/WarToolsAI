using System;
using System.Collections.Generic;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class RetryTests : IDisposable
    {
        private readonly HttpListener _l = new HttpListener();
        private readonly string _base;
        private int _hits;

        public RetryTests()
        {
            var tcp = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
            tcp.Start();
            var port = ((IPEndPoint)tcp.LocalEndpoint).Port;
            tcp.Stop();
            _base = $"http://127.0.0.1:{port}";
            _l.Prefixes.Add(_base + "/");
            _l.Start();
            _ = Task.Run(async () =>
            {
                while (_l.IsListening)
                {
                    HttpListenerContext ctx;
                    try { ctx = await _l.GetContextAsync(); } catch { break; }
                    var n = System.Threading.Interlocked.Increment(ref _hits);
                    var path = ctx.Request.Url!.AbsolutePath;
                    if (path == "/down") ctx.Response.StatusCode = 503;
                    else if (path == "/flaky2" && n % 3 != 0) ctx.Response.StatusCode = 429;
                    else
                    {
                        var b = Encoding.UTF8.GetBytes("{\"ok\":true}");
                        ctx.Response.ContentType = "application/json";
                        await ctx.Response.OutputStream.WriteAsync(b, 0, b.Length);
                    }
                    ctx.Response.Close();
                }
            });
        }

        public void Dispose() { _l.Stop(); _l.Close(); }

        private WarTools Mk(RuntimeOptions rt)
        {
            rt.Approval = new ApprovalOptions { Mode = "off" };
            return WarTools.Create(new WarToolsOptions
            {
                Enable = new[] { "web.*", "math.*", "kv.*" },
                Security = new WarToolsSecurityConfig { HttpAllowDomains = new List<string> { "127.0.0.1" }, AllowPrivateTestLoopback = true },
                Runtime = rt
            });
        }

        [Fact]
        public async Task BackoffUsesInjectedSleepAndRandom()
        {
            var sleeps = new List<int>();
            var w = Mk(new RuntimeOptions { Retry = new RetryOptions { Tools = new List<string> { "web.fetch_json" }, MaxAttempts = 4, BaseDelayMs = 100, MaxDelayMs = 250, Jitter = 0, Sleep = ms => { sleeps.Add(ms); return Task.CompletedTask; } } });
            var r = await w.ExecuteAsync("web.fetch_json", new Dictionary<string, object?> { ["url"] = _base + "/down" });
            Assert.Equal("UPSTREAM_UNAVAILABLE", r.Error!.Code);
            Assert.Equal(4, r.Meta.Attempts);
            Assert.Equal(new[] { 100, 200, 250 }, sleeps);

            var s2 = new List<int>();
            var j = Mk(new RuntimeOptions { Retry = new RetryOptions { Tools = new List<string> { "web.*" }, MaxAttempts = 3, BaseDelayMs = 100, Jitter = 0.5, Random = () => 0.5, Sleep = ms => { s2.Add(ms); return Task.CompletedTask; } } });
            await j.ExecuteAsync("web.fetch_json", new Dictionary<string, object?> { ["url"] = _base + "/down" });
            Assert.Equal(new[] { 75, 150 }, s2);
        }

        [Fact]
        public async Task RetriesAndCacheHitsDoNotConsumeBudget()
        {
            var w = Mk(new RuntimeOptions
            {
                Budget = new BudgetOptions { MaxCalls = 2 },
                Retry = new RetryOptions { Tools = new List<string> { "web.fetch_json" }, BaseDelayMs = 0, Sleep = _ => Task.CompletedTask },
                Idempotency = new IdempotencyOptions { Tools = new List<string> { "math.eval" } }
            });
            _hits = 0;
            var r = await w.ExecuteAsync("web.fetch_json", new Dictionary<string, object?> { ["url"] = _base + "/flaky2" });
            Assert.True(r.Ok);
            Assert.Equal(3, r.Meta.Attempts);
            Assert.Equal(1, r.Meta.CallsUsed);
            Assert.Equal(2, (await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["expression"] = "2*3" })).Meta.CallsUsed);
            var hit = await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["expression"] = "2*3" });
            Assert.True(hit.Meta.CacheHit);
            Assert.Equal(2, hit.Meta.CallsUsed);
            Assert.Equal("BUDGET_EXCEEDED", (await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["expression"] = "9" })).Error!.Code);
        }

        [Fact]
        public async Task CacheIsPerSession()
        {
            var w = Mk(new RuntimeOptions { Idempotency = new IdempotencyOptions { Tools = new List<string> { "math.eval" } } });
            await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["expression"] = "1+1", ["sessionId"] = "s1" });
            Assert.True((await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["expression"] = "1+1", ["sessionId"] = "s1" })).Meta.CacheHit);
            Assert.False((await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["expression"] = "1+1", ["sessionId"] = "s2" })).Meta.CacheHit);
            Assert.True((await w.ExecuteAsync("math.eval", new Dictionary<string, object?> { ["sessionId"] = "s1", ["expression"] = "1+1" })).Meta.CacheHit);
        }

        [Fact]
        public async Task SideEffectsNeedOptInAndConfigIsValidated()
        {
            var w = Mk(new RuntimeOptions { Idempotency = new IdempotencyOptions { Tools = new List<string> { "kv.*" } } });
            var a = new Dictionary<string, object?> { ["key"] = "k", ["value"] = 1 };
            await w.ExecuteAsync("kv.set", a);
            Assert.Null((await w.ExecuteAsync("kv.set", a)).Meta.CacheHit);
            var x = Mk(new RuntimeOptions { Idempotency = new IdempotencyOptions { Tools = new List<string> { "kv.set" }, AllowSideEffects = true } });
            await x.ExecuteAsync("kv.set", a);
            Assert.True((await x.ExecuteAsync("kv.set", a)).Meta.CacheHit);
            Assert.Throws<ArgumentException>(() => Mk(new RuntimeOptions { Retry = new RetryOptions { Tools = new List<string>() } }));
            Assert.Throws<ArgumentException>(() => Mk(new RuntimeOptions { Retry = new RetryOptions { Tools = new List<string> { "web.*" }, MaxAttempts = 0 } }));
            Assert.Throws<ArgumentException>(() => Mk(new RuntimeOptions { Retry = new RetryOptions { Tools = new List<string> { "web.*" }, Jitter = 2 } }));
            Assert.Throws<ArgumentException>(() => Mk(new RuntimeOptions { Idempotency = new IdempotencyOptions { Tools = new List<string> { "x" }, TtlMs = -1 } }));
        }
    }
}
