using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using WarlockCode.WarToolsAI;
using WarlockCode.WarToolsAI.Sqlite;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class SqliteStoreTests : IDisposable
    {
        private readonly string _dir = Path.Combine(Path.GetTempPath(), "wt-sqlite-" + Guid.NewGuid().ToString("N"));
        private string DbPath => Path.Combine(_dir, "sub", "kv.db");

        public void Dispose()
        {
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(_dir, true); } catch (IOException) { }
        }

        private static KvRecord Rec(object? value, long? exp = null) =>
            new KvRecord { Value = value, UpdatedAt = "2026-01-01T00:00:00Z", ExpiresAtMs = exp };

        private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        [Fact]
        public void RoundtripNamespacesAndOrdering()
        {
            using var s = new SqliteKvStore(DbPath);
            s.Set("s1", "a", "k", Rec("v1"));
            s.Set("s1", "b", "k", Rec("other"));
            Assert.Equal("v1", ((JsonElement)s.Get("s1", "a", "k")!.Value!).GetString());
            Assert.Equal("other", ((JsonElement)s.Get("s1", "b", "k")!.Value!).GetString());
            Assert.Null(s.Get("s2", "a", "k"));
            s.Set("s1", "a", "k", Rec("v2"));
            s.Set("s1", "a", "j", Rec(1));
            Assert.Equal(new List<string> { "k", "j" }, s.List("s1", "a"));
            Assert.Equal(new List<string> { "j" }, s.List("s1", "a", "j"));
            Assert.True(s.Delete("s1", "a", "k"));
            Assert.False(s.Delete("s1", "a", "k"));
        }

        [Fact]
        public void TtlExpiry()
        {
            using var s = new SqliteKvStore(DbPath);
            s.Set("s", "n", "old", Rec("x", Now() - 1));
            s.Set("s", "n", "new", Rec("y", Now() + 60000));
            Assert.Null(s.Get("s", "n", "old"));
            s.Set("s", "n", "old2", Rec("x", Now() - 1));
            Assert.Equal(new List<string> { "new" }, s.List("s", "n"));
            Assert.Equal(new[] { "new" }, s.ListAllSessionKv("s").Select(e => e.Key).ToArray());
        }

        [Fact]
        public void PersistsAcrossReopenWithScratchpadAndCheckpoints()
        {
            using (var s = new SqliteKvStore(DbPath))
            {
                s.Set("s", "n", "k", Rec("persisted"));
                s.SaveScratchpad("s", new ScratchpadState { Goal = "g" });
                s.SaveCheckpoint("s", new CheckpointRecord { Name = "cp", Timestamp = "t" });
            }
            using var s2 = new SqliteKvStore(DbPath);
            Assert.Equal("persisted", ((JsonElement)s2.Get("s", "n", "k")!.Value!).GetString());
            Assert.Equal("g", s2.GetScratchpad("s").Goal);
            Assert.Equal(new List<string> { "cp" }, s2.ListCheckpointNames("s"));
            Assert.Equal("cp", s2.LoadCheckpoint("s", "cp")!.Name);
            Assert.Null(s2.LoadCheckpoint("s", "zz"));
        }

        [Fact]
        public void ReplaceAndClearSession()
        {
            using var s = new SqliteKvStore(DbPath);
            s.Set("s", "n", "a", Rec(1));
            s.ReplaceSessionKv("s", new List<SessionKvItem> { new SessionKvItem { Namespace = "m", Key = "b", Entry = Rec(2) } });
            Assert.Equal(new[] { "m/b" }, s.ListAllSessionKv("s").Select(e => e.Namespace + "/" + e.Key).ToArray());
            s.ClearSession("s");
            Assert.Empty(s.ListAllSessionKv("s"));
            Assert.Equal(string.Empty, s.GetScratchpad("s").Goal);
        }

        [Fact]
        public void FtsPrefilterFollowsWrites()
        {
            using var s = new SqliteKvStore(DbPath);
            if (!s.FtsAvailable)
            {
                Assert.Null(s.FtsPrefilter("s", "n", "hello"));
                return;
            }
            s.Set("s", "n", "a", Rec("hello brave world"));
            Assert.Equal(new List<string> { "a" }, s.FtsPrefilter("s", "n", "hello"));
            s.Set("s", "n", "a", Rec("changed"));
            Assert.Empty(s.FtsPrefilter("s", "n", "hello")!);
        }

        [Fact]
        public async System.Threading.Tasks.Task WorksAsWarToolsStore()
        {
            WarTools Kit() => WarTools.Create(new WarToolsOptions { Preset = "none", Enable = new[] { "kv.*" }, Store = new SqliteKvStore(DbPath) });
            var set = await Kit().ExecuteAsync("kv.set", JsonDocument.Parse("{\"key\":\"k\",\"value\":\"v\",\"namespace\":\"p\"}").RootElement.Clone());
            Assert.True(set.Ok);
            var got = await Kit().ExecuteAsync("kv.get", JsonDocument.Parse("{\"key\":\"k\",\"namespace\":\"p\"}").RootElement.Clone());
            Assert.True(got.Ok);
        }
    }
}
