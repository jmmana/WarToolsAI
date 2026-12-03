using System.Collections.Generic;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TextPatchTools
    {
        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["text.apply_patch"] = ToolRegistry.Sync(ApplyPatch);
        }

        private static string? Str(ToolContext ctx, string key)
        {
            if (ctx.Input.TryGetValue(key, out var el) && el.ValueKind == JsonValueKind.String) return el.GetString();
            return null;
        }

        private static object ApplyPatch(ToolContext ctx)
        {
            var original = Str(ctx, "original");
            var patch = Str(ctx, "patch");
            if (original == null) throw new ToolExecutionException("INVALID_INPUT", "\"original\" must be a string.");
            if (patch == null) throw new ToolExecutionException("INVALID_INPUT", "\"patch\" must be a string.");
            try
            {
                var hunks = ApplyPatchEngine.ParsePatch(patch);
                var patched = ApplyPatchEngine.Apply(original, hunks, out var additions, out var deletions);
                return new Dictionary<string, object>
                {
                    ["patched"] = patched,
                    ["hunksApplied"] = hunks.Count,
                    ["additions"] = additions,
                    ["deletions"] = deletions
                };
            }
            catch (ApplyPatchException ex)
            {
                throw new ToolExecutionException(ex.Conflict ? "PATCH_CONFLICT" : "INVALID_INPUT", ex.Message);
            }
        }
    }
}
