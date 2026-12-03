using System;
using System.Collections.Generic;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TextRerankTools
    {
        private const int MaxChunks = 1000;

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["text.rerank_chunks"] = ToolRegistry.Sync(Rerank);
        }

        private static object Rerank(ToolContext ctx)
        {
            if (!ctx.Input.TryGetValue("query", out var q) || q.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(q.GetString()))
                throw new ToolExecutionException("INVALID_INPUT", "query must be a non-empty string.");
            if (!ctx.Input.TryGetValue("chunks", out var ch) || ch.ValueKind != JsonValueKind.Array)
                throw new ToolExecutionException("INVALID_INPUT", "chunks must be a non-empty array (max " + MaxChunks + ").");
            var texts = new List<string>();
            var ids = new List<string?>();
            foreach (var c in ch.EnumerateArray())
            {
                if (c.ValueKind == JsonValueKind.String)
                {
                    texts.Add(c.GetString() ?? "");
                    ids.Add(null);
                }
                else if (c.ValueKind == JsonValueKind.Object && c.TryGetProperty("text", out var t) && t.ValueKind == JsonValueKind.String)
                {
                    texts.Add(t.GetString() ?? "");
                    ids.Add(c.TryGetProperty("id", out var idEl) && idEl.ValueKind == JsonValueKind.String ? idEl.GetString() : null);
                }
                else
                {
                    throw new ToolExecutionException("INVALID_INPUT", "Each chunk must be a string or an object with a string text.");
                }
            }
            if (texts.Count == 0 || texts.Count > MaxChunks)
                throw new ToolExecutionException("INVALID_INPUT", "chunks must be a non-empty array (max " + MaxChunks + ").");
            var topK = texts.Count;
            if (ctx.Input.TryGetValue("topK", out var tk) && tk.ValueKind != JsonValueKind.Null)
            {
                if (tk.ValueKind != JsonValueKind.Number || !tk.TryGetInt32(out var k) || k < 1)
                    throw new ToolExecutionException("INVALID_INPUT", "topK must be an integer >= 1.");
                topK = Math.Min(k, texts.Count);
            }
            var docs = new List<List<string>>();
            foreach (var t in texts) docs.Add(TextKit.Tokenize(t));
            var scores = TextKit.Bm25Scores(TextKit.Tokenize(q.GetString()!), docs);
            var order = new List<int>();
            for (var i = 0; i < texts.Count; i++) order.Add(i);
            order.Sort((a, b) =>
            {
                var c = scores[b].CompareTo(scores[a]);
                return c != 0 ? c : a.CompareTo(b);
            });
            var ranked = new List<object>();
            for (var r = 0; r < topK; r++)
            {
                var i = order[r];
                var item = new Dictionary<string, object?>();
                item["index"] = i;
                if (ids[i] != null) item["id"] = ids[i];
                item["score"] = TextKit.Round4(scores[i]);
                item["text"] = texts[i];
                ranked.Add(item);
            }
            var res = new Dictionary<string, object?>();
            res["ranked"] = ranked;
            res["totalChunks"] = texts.Count;
            return res;
        }
    }
}
