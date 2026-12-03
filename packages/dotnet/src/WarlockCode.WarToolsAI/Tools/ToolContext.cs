using System.Collections.Generic;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal sealed class ToolContext
    {
        public Dictionary<string, JsonElement> Input { get; }
        public string SessionId { get; }
        public WarToolsSecurityConfig Security { get; }
        public IKvStore Store { get; }
        public ITraceSink TraceSink { get; }
        public IReadOnlyList<ToolDescriptor> Catalog { get; }
        public HashSet<string> ActiveTools { get; }

        public ToolContext(
            Dictionary<string, JsonElement> input,
            WarToolsSecurityConfig security,
            IKvStore store,
            ITraceSink traceSink,
            IReadOnlyList<ToolDescriptor> catalog,
            HashSet<string> activeTools)
        {
            Input = input;
            Security = security;
            Store = store;
            TraceSink = traceSink;
            Catalog = catalog;
            ActiveTools = activeTools;
            var sid = JsonInput.GetString(input, "sessionId");
            SessionId = string.IsNullOrEmpty(sid) ? "default" : sid;
        }
    }
}
