using System;
using System.Collections.Generic;
using System.Globalization;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TraceTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("trace.log_event", ToolRegistry.Sync(LogEvent));
        }

        private static object LogEvent(ToolContext c)
        {
            var input = c.Input;
            var step = GetString(input, "step");
            var message = GetString(input, "message");
            if (string.IsNullOrEmpty(step) || string.IsNullOrEmpty(message))
                throw new ToolExecutionException("INVALID_INPUT", "step and message are required.");
            var level = GetString(input, "level", "info");
            if (level != "info" && level != "warn" && level != "error") level = "info";
            var ts = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture);
            object? meta = input.TryGetValue("metadata", out var mEl) ? ElementToObject(mEl) : null;
            var count = c.TraceSink.Record(c.SessionId, new TraceEvent { Timestamp = ts, Level = level, Step = step, Message = message, Metadata = meta });
            return new { recorded = true, timestamp = ts, eventCount = count };
        }
    }
}
