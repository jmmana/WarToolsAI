using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class ScratchpadTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("scratchpad.set_plan", ToolRegistry.Sync(SetPlan));
            map.Add("scratchpad.update_step", ToolRegistry.Sync(UpdateStep));
            map.Add("scratchpad.add_note", ToolRegistry.Sync(AddNote));
            map.Add("scratchpad.get_workspace", ToolRegistry.Sync(GetWorkspace));
        }

        private static object SetPlan(ToolContext c)
        {
            var input = c.Input; var store = c.Store; var sessionId = c.SessionId;
            var goal = GetString(input, "goal");
            if (string.IsNullOrEmpty(goal) || !input.TryGetValue("steps", out var stepsEl) || stepsEl.ValueKind != JsonValueKind.Array || stepsEl.GetArrayLength() == 0)
                throw new ToolExecutionException("INVALID_INPUT", "goal and non-empty steps array are required.");
            var sp = store.GetScratchpad(sessionId);
            var steps = new List<ScratchpadStep>();
            var idx = 0;
            foreach (var item in stepsEl.EnumerateArray())
            {
                idx++;
                steps.Add(new ScratchpadStep
                {
                    Id = item.TryGetProperty("id", out var idP) && idP.ValueKind == JsonValueKind.String ? (idP.GetString() ?? $"step_{idx}") : $"step_{idx}",
                    Title = item.TryGetProperty("title", out var tP) && tP.ValueKind == JsonValueKind.String ? (tP.GetString() ?? $"Step {idx}") : $"Step {idx}",
                    Status = "pending"
                });
            }
            store.SaveScratchpad(sessionId, new ScratchpadState { Goal = goal, Steps = steps, Notes = sp.Notes });
            return new { goal, steps };
        }

        private static object UpdateStep(ToolContext c)
        {
            var input = c.Input; var store = c.Store; var sessionId = c.SessionId;
            var stepId = GetString(input, "stepId");
            var status = GetString(input, "status");
            var valid = new HashSet<string>(StringComparer.Ordinal) { "pending", "in_progress", "completed", "blocked", "skipped" };
            if (string.IsNullOrEmpty(stepId) || !valid.Contains(status))
                throw new ToolExecutionException("INVALID_INPUT", "Valid stepId and status are required.");
            var sp = store.GetScratchpad(sessionId);
            var target = sp.Steps.FirstOrDefault(s => s.Id == stepId);
            if (target == null) throw new ToolExecutionException("STEP_NOT_FOUND", $"Step \"{stepId}\" not found.");
            target.Status = status;
            var summary = GetString(input, "resultSummary");
            if (!string.IsNullOrEmpty(summary)) target.ResultSummary = summary;
            store.SaveScratchpad(sessionId, sp);
            var done = sp.Steps.Count(s => s.Status == "completed" || s.Status == "skipped");
            var total = Math.Max(1, sp.Steps.Count);
            var next = sp.Steps.FirstOrDefault(s => s.Status == "pending");
            return new { updated = true, progressPercent = (int)Math.Round(done * 100.0 / total), nextPendingStep = next };
        }

        private static object AddNote(ToolContext c)
        {
            var input = c.Input; var store = c.Store; var sessionId = c.SessionId;
            var content = GetString(input, "content");
            if (string.IsNullOrEmpty(content)) throw new ToolExecutionException("INVALID_INPUT", "content is required.");
            var sp = store.GetScratchpad(sessionId);
            var tag = GetString(input, "tag", "general");
            var note = new ScratchpadNote
            {
                NoteId = $"note_{sp.Notes.Count + 1}",
                Tag = string.IsNullOrEmpty(tag) ? "general" : tag,
                Content = content,
                CreatedAt = DateTimeOffset.UtcNow.ToString("o", CultureInfo.InvariantCulture)
            };
            sp.Notes.Add(note);
            store.SaveScratchpad(sessionId, sp);
            return new { noteId = note.NoteId, totalNotes = sp.Notes.Count };
        }

        private static object GetWorkspace(ToolContext c)
        {
            var includeNotes = GetBool(c.Input, "includeNotes", true);
            var sp = c.Store.GetScratchpad(c.SessionId);
            var done = sp.Steps.Count(s => s.Status == "completed" || s.Status == "skipped");
            var pct = sp.Steps.Count > 0 ? (int)Math.Round(done * 100.0 / sp.Steps.Count) : 0;
            return new
            {
                goal = sp.Goal,
                steps = sp.Steps,
                notes = includeNotes ? sp.Notes : new List<ScratchpadNote>(),
                progressPercent = pct
            };
        }
    }
}
