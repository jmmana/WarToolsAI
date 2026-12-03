using System.Linq;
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
        public void Registry_domain_files_cover_manifest_domains()
        {
            var registered = ToolRegistry.Names.ToHashSet();
            foreach (var g in WarTools.LoadManifest().Tools.GroupBy(t => t.Domain))
                Assert.Contains(g, t => registered.Contains(t.Name));
        }
    }
}
