using System.Collections.Generic;
using System.Linq;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class CatalogTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("catalog.search", ToolRegistry.Sync(Search));
        }

        private static object Search(ToolContext c)
        {
            var input = c.Input; var catalog = c.Catalog; var activeTools = c.ActiveTools;
            var query = GetString(input, "query").ToLowerInvariant();
            var domain = GetString(input, "domain").ToLowerInvariant();
            var includeDisabled = GetBool(input, "includeDisabled", true);
            var results = catalog.Where(t =>
            {
                var enabled = activeTools.Contains(t.Name);
                if (!includeDisabled && !enabled) return false;
                if (!string.IsNullOrEmpty(domain) && t.Domain != domain) return false;
                return string.IsNullOrEmpty(query) || t.Name.ToLowerInvariant().Contains(query) || t.Summary.ToLowerInvariant().Contains(query) || t.Domain.ToLowerInvariant().Contains(query);
            }).Select(t => new { name = t.Name, domain = t.Domain, enabled = activeTools.Contains(t.Name), summary = t.Summary }).ToList();
            return new { results };
        }
    }
}
