using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class LogsTools
    {
        private const int MaxLines = 10000;
        private const int MaxClusters = 500;

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["logs.cluster_templates"] = ToolRegistry.Sync(ClusterTemplates);
        }

        private static object ClusterTemplates(ToolContext ctx)
        {
            if (!ctx.Input.TryGetValue("lines", out var el) || el.ValueKind != JsonValueKind.Array)
                throw new ToolExecutionException("INVALID_INPUT", "lines must be an array of strings.");
            var lines = new List<string>();
            foreach (var item in el.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.String)
                    throw new ToolExecutionException("INVALID_INPUT", "lines must be an array of strings.");
                lines.Add(item.GetString() ?? "");
            }
            if (lines.Count > MaxLines)
                throw new ToolExecutionException("INVALID_INPUT", "lines must have at most " + MaxLines + " entries.");
            var maxClusters = 50;
            if (ctx.Input.TryGetValue("maxClusters", out var mc) && mc.ValueKind != JsonValueKind.Null)
            {
                if (mc.ValueKind != JsonValueKind.Number || !mc.TryGetDouble(out var d) || d != Math.Floor(d) || d < 1 || d > MaxClusters)
                    throw new ToolExecutionException("INVALID_INPUT", "maxClusters must be an integer between 1 and " + MaxClusters + ".");
                maxClusters = (int)d;
            }
            var all = LogTemplate.ClusterLines(lines);
            var clusters = all.Take(maxClusters).Select(c => new Dictionary<string, object?>
            {
                ["template"] = c.Template,
                ["count"] = c.Count,
                ["firstIndex"] = c.FirstIndex,
                ["isRare"] = c.IsRare,
            }).ToList();
            var res = new Dictionary<string, object?>();
            res["clusters"] = clusters;
            res["totalClusters"] = all.Count;
            return res;
        }
    }
}
