using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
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

        [Fact]
        public async Task Trace_truncation_never_keeps_partial_secret()
        {
            var w = WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "trace.*" } });
            var token = "ghp_" + string.Concat(Enumerable.Repeat("Z9", 20));
            var cutToken = new string('x', 200_000 - 10) + " " + token;
            var cutKey = string.Concat(Enumerable.Repeat("w ", 99_980)) + "-----BEGIN PRIVATE KEY-----\n"
                + string.Concat(Enumerable.Repeat("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n", 50)) + "-----END PRIVATE KEY-----";
            await w.ExecuteAsync("trace.log_event", new Dictionary<string, object?> { ["step"] = "s", ["message"] = cutToken });
            await w.ExecuteAsync("trace.log_event", new Dictionary<string, object?> { ["step"] = "s", ["message"] = cutKey });
            var t = w.ExportTraces();
            Assert.EndsWith("[TRUNCATED]", t[0].Message);
            Assert.DoesNotContain("Z9Z9", t[0].Message);
            Assert.DoesNotContain("ghp_", t[0].Message);
            Assert.EndsWith("[REDACTED_PRIVATE_KEY][TRUNCATED]", t[1].Message);
            Assert.DoesNotContain("MIIE", t[1].Message);
        }

        private sealed class Cfg { public string Dsn { get; set; } = "postgres://u:p4ssw0rd@h/db"; }

        [Fact]
        public void Sink_scrubs_any_metadata_shape()
        {
            var sink = new RedactingTraceSink(new MemoryTraceSink());
            var cases = new object?[]
            {
                new Dictionary<string, string> { ["password"] = "hunter2hunter2", ["note"] = "AKIAIOSFODNN7EXAMPLE" },
                new { apiKey = "abc12345", cfg = new Cfg() },
                JsonSerializer.SerializeToElement(new { credentials = new { aws = new { key = "abc12345" } }, usage = new { prompt_tokens = 12 } }),
                new Dictionary<string, object?> { ["AKIAIOSFODNN7EXAMPLE"] = 1 },
            };
            foreach (var m in cases)
                sink.Record("s", new TraceEvent { Timestamp = "t", Level = "info", Step = "s", Message = "m", Metadata = m });
            var dump = JsonSerializer.Serialize(sink.Export("s"));
            foreach (var leak in new[] { "hunter2", "AKIAIOSFODNN7EXAMPLE", "abc12345", "p4ssw0rd" })
                Assert.DoesNotContain(leak, dump);
            Assert.Contains("\"prompt_tokens\":12", dump);
        }

        [Fact]
        public async Task Vendor_tokens_masked_whole()
        {
            var w = WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "security.redact_secrets" } });
            var google = "AI" + "za" + "Sy" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q";
            var stripe = "sk" + "_live_" + "a1B2c3D4e5F6g7H8i9J0k1L2";
            var slack = "xo" + "xb-" + "1234567890-abcdefABCDEF";
            var jwt = "eyJ" + new string('a', 3000) + ".eyJ" + new string('b', 2500) + "." + new string('c', 40);
            var r = await w.ExecuteAsync("security.redact_secrets", new Dictionary<string, object?> { ["text"] = string.Join(" ", google, stripe, slack, jwt) });
            Assert.True(r.Ok);
            Assert.Equal("[REDACTED_GOOGLE_API_KEY] [REDACTED_API_KEY] [REDACTED_SLACK_TOKEN] [REDACTED_JWT]",
                JsonSerializer.SerializeToElement(r.Data).GetProperty("redactedText").GetString());
        }

        [Fact]
        public async Task Linear_on_overlapping_starts()
        {
            var w = WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "security.redact_secrets" } });
            var texts = new[]
            {
                string.Concat(Enumerable.Repeat("eyJ-", 49_000)),
                string.Concat(Enumerable.Repeat("-----BEGIN PRIVATE KEY-----", 7_000)),
                "tokentokentoken=" + new string('a', 190_000),
                "://a:" + string.Concat(Enumerable.Repeat(":@", 90_000)),
            };
            foreach (var text in texts)
            {
                var sw = Stopwatch.StartNew();
                var r = await w.ExecuteAsync("security.redact_secrets", new Dictionary<string, object?> { ["text"] = text });
                Assert.True(r.Ok);
                Assert.True(sw.ElapsedMilliseconds < 3000);
            }
        }

        [Fact]
        public void Vault_session_cap_evicts_closest_to_expiry_and_empty_id_is_rejected()
        {
            var t = new System.DateTime(2026, 1, 1, 0, 0, 0, System.DateTimeKind.Utc);
            var v = new SecretVault(System.TimeSpan.FromSeconds(1), now: () => t, maxSessions: 2);
            v.Open("a");
            v.Add("a", "value-a");
            t = t.AddMilliseconds(10);
            v.Open("b");
            v.Add("b", "value-b");
            v.Open("c");
            Assert.Equal("[SecretVault 1 entries]", v.ToString());
            Assert.Equal("value-b", v.Restore("b", null, "<SECRET_1>"));
            Assert.Throws<ToolExecutionException>(() => v.Restore("a", null, "<SECRET_1>"));
            Assert.Throws<ToolExecutionException>(() => v.Restore("b", "", "<SECRET_1>"));
        }

        [Fact]
        public async Task Vault_values_never_reach_traces_or_vault_string()
        {
            var w = WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "security.redact_secrets", "trace.log_event" } });
            await w.ExecuteAsync("security.redact_secrets", new Dictionary<string, object?> { ["sessionId"] = "q", ["text"] = "password=Sup3rS3cret!x", ["vault"] = true });
            await w.ExecuteAsync("trace.log_event", new Dictionary<string, object?> { ["sessionId"] = "q", ["step"] = "x", ["message"] = "pw Sup3rS3cret!x", ["metadata"] = new Dictionary<string, object?> { ["n"] = "Sup3rS3cret!x" } });
            Assert.DoesNotContain("Sup3rS3cret", JsonSerializer.Serialize(w.ExportTraces("q")));
            var v = new SecretVault(maxEntries: 1);
            v.Open("s");
            Assert.Equal("<SECRET_1>", v.Add("s", "Sup3rS3cret!x"));
            Assert.Equal("[SecretVault 1 entries]", v.ToString());
            Assert.Throws<ToolExecutionException>(() => v.Add("s", "another-value"));
        }
    }
}
