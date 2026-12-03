using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using WarlockCode.WarToolsAI;
using WarlockCode.WarToolsAI.Tools;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class RegistryTests
    {
        [Fact]
        public void Registry_matches_manifest()
        {
            var manifest = WarTools.LoadManifest().Tools.Select(t => t.Name).ToList();
            var registered = ToolRegistry.Names.ToList();
            Assert.Equal(manifest.Count, registered.Count);
            Assert.True(manifest.ToHashSet().SetEquals(registered));
        }

        [Fact]
        public void Presets_are_frozen_explicit_lists()
        {
            var m = WarTools.LoadManifest();
            var counts = new System.Collections.Generic.Dictionary<string, int>
            {
                { "none", 0 }, { "minimal", 9 }, { "agent-core", 16 }, { "research", 14 }, { "data-ops", 16 }
            };
            foreach (var kv in counts)
                Assert.Equal(kv.Value, WarTools.ResolveSelectors(m.Tools, m.Presets, kv.Key, new string[0]).Count);
            Assert.Equal(16, WarTools.ResolveSelectors(m.Tools, m.Presets, "minimal", new[] { "text.*" }).Count);
            Assert.Equal(52, WarTools.ResolveSelectors(m.Tools, m.Presets, "none", new[] { "*" }).Count);
        }

        private static string SpecPath(string rel)
        {
            var d = new DirectoryInfo(AppContext.BaseDirectory);
            while (d != null)
            {
                var p = Path.Combine(d.FullName, "spec", rel);
                if (File.Exists(p)) return p;
                d = d.Parent;
            }
            throw new FileNotFoundException(rel);
        }

        [Fact]
        public void Frozen_presets_equal_pre_freeze_glob_expansion()
        {
            var m = WarTools.LoadManifest();
            using var doc = JsonDocument.Parse(File.ReadAllText(SpecPath(Path.Combine("unit", "preset-legacy.json")), Encoding.UTF8));
            var post = new HashSet<string>(doc.RootElement.GetProperty("postBaselineTools").EnumerateArray().Select(x => x.GetString()!), StringComparer.Ordinal);
            var baseline = m.Tools.Where(t => !post.Contains(t.Name)).ToList();
            var legacy = doc.RootElement.GetProperty("presets");
            foreach (var p in m.Presets)
            {
                var sel = legacy.GetProperty(p.Name).EnumerateArray().Select(x => x.GetString()!).ToList();
                var expanded = WarTools.ResolveSelectors(baseline, m.Presets, "none", sel).OrderBy(x => x, StringComparer.Ordinal).ToList();
                var frozen = p.Selectors.OrderBy(x => x, StringComparer.Ordinal).ToList();
                Assert.Equal(expanded, frozen);
            }
        }

        [Fact]
        public void Registry_domain_files_cover_manifest_domains()
        {
            var registered = ToolRegistry.Names.ToHashSet();
            foreach (var g in WarTools.LoadManifest().Tools.GroupBy(t => t.Domain))
                Assert.Contains(g, t => registered.Contains(t.Name));
        }
    }
}
