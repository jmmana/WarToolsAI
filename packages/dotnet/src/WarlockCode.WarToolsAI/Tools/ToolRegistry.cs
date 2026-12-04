using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace WarlockCode.WarToolsAI.Tools
{
    internal delegate Task<object> ToolHandler(ToolContext ctx);

    internal static class ToolRegistry
    {
        private static readonly Dictionary<string, ToolHandler> Map = Build();

        private static Dictionary<string, ToolHandler> Build()
        {
            var map = new Dictionary<string, ToolHandler>(StringComparer.Ordinal);
            TimeTools.Register(map);
            TimeBusinessTools.Register(map);
            TimeCronTools.Register(map);
            KvTools.Register(map);
            ScratchpadTools.Register(map);
            WebTools.Register(map);
            JsonTools.Register(map);
            TextTools.Register(map);
            TextPatchTools.Register(map);
            TextRerankTools.Register(map);
            TextLanguageTools.Register(map);
            TextSummarizeTools.Register(map);
            LogsTools.Register(map);
            AgentTools.Register(map);
            MathTools.Register(map);
            CsvTools.Register(map);
            FsTools.Register(map);
            CryptoTools.Register(map);
            EncodingTools.Register(map);
            SecurityTools.Register(map);
            ValidateTools.Register(map);
            StateTools.Register(map);
            CatalogTools.Register(map);
            DocTools.Register(map);
            DocDetectTools.Register(map);
            TraceTools.Register(map);
            return map;
        }

        public static IReadOnlyCollection<string> Names => Map.Keys;

        internal static ToolHandler Sync(Func<ToolContext, object> f) => c => Task.FromResult(f(c));

        public static Task<object> DispatchAsync(string toolName, ToolContext ctx)
        {
            if (!Map.TryGetValue(toolName, out var handler))
                throw new ToolExecutionException("NOT_IMPLEMENTED", $"Handler for \"{toolName}\" is not wired.");
            return handler(ctx);
        }
    }
}
