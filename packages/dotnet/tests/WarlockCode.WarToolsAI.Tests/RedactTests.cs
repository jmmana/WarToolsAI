using System.Collections.Generic;
using System.Diagnostics;
using System.Text.Json;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class RedactTests
    {
        [Fact]
        public async Task Trace_redacts_and_keeps_count()
        {
            var w = WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "trace.*" } });
            var r = await w.ExecuteAsync("trace.log_event", new Dictionary<string, object?>
            {
                ["step"] = "s",
                ["message"] = "key AKIAIOSFODNN7EXAMPLE",
                ["metadata"] = new Dictionary<string, object?> { ["password"] = "hunter2hunter2", ["nested"] = new[] { "Bearer abcdefghijklmnopqrstuvwxyz0123" } },
            });
            Assert.True(r.Ok);
            var dump = JsonSerializer.Serialize(w.ExportTraces());
            Assert.DoesNotContain("AKIAIOSFODNN7EXAMPLE", dump);
            Assert.DoesNotContain("hunter2", dump);
            Assert.DoesNotContain("abcdefghijklmnop", dump);
            Assert.Contains("[REDACTED_AWS_ACCESS_KEY]", dump);
        }

        [Fact]
        public async Task Linear_on_adversarial_input_and_cap()
        {
            var w = WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "security.redact_secrets" } });
            var sw = Stopwatch.StartNew();
            var r = await w.ExecuteAsync("security.redact_secrets", new Dictionary<string, object?> { ["text"] = "password=" + new string('a', 150_000) + string.Concat(System.Linq.Enumerable.Repeat("-----BEGIN PRIVATE KEY-----", 1500)) });
            Assert.True(r.Ok);
            Assert.True(sw.ElapsedMilliseconds < 3000);
            var big = await w.ExecuteAsync("security.redact_secrets", new Dictionary<string, object?> { ["text"] = new string('x', 200_001) });
            Assert.False(big.Ok);
            Assert.Equal("INVALID_INPUT", big.Error!.Code);
        }
    }
}
