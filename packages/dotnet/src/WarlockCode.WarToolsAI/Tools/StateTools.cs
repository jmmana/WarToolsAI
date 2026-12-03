using System;
using System.Collections.Generic;
using System.Globalization;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class StateTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("state.checkpoint", ToolRegistry.Sync(Checkpoint));
        }

        private static object Checkpoint(ToolContext c)
        {
            var input = c.Input; var store = c.Store; var sessionId = c.SessionId;
            var action = GetString(input, "action", "list");
            var cpName = GetString(input, "checkpointName", "default");
            var nowIso = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture);
            if (action == "save")
            {
                store.SaveCheckpoint(sessionId, new CheckpointRecord
                {
                    Name = cpName,
                    Timestamp = nowIso,
                    Kv = store.ListAllSessionKv(sessionId),
                    Scratchpad = store.GetScratchpad(sessionId)
                });
            }
            else if (action == "restore")
            {
                var cp = store.LoadCheckpoint(sessionId, cpName);
                if (cp == null) throw new ToolExecutionException("CHECKPOINT_NOT_FOUND", $"Checkpoint \"{cpName}\" does not exist.");
                store.ReplaceSessionKv(sessionId, cp.Kv);
                store.SaveScratchpad(sessionId, cp.Scratchpad);
            }
            return new { checkpointName = cpName, timestamp = nowIso, availableCheckpoints = store.ListCheckpointNames(sessionId) };
        }
    }
}
