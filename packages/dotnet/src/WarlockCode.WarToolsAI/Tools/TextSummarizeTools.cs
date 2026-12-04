using System;
using System.Collections.Generic;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TextSummarizeTools
    {
        private const int MaxChars = 200000;
        private const int MaxSentences = 1000;

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["text.summarize_extractive"] = ToolRegistry.Sync(Summarize);
        }

        private static object Summarize(ToolContext ctx)
        {
            if (!ctx.Input.TryGetValue("text", out var t) || t.ValueKind != JsonValueKind.String
                || string.IsNullOrWhiteSpace(t.GetString()) || t.GetString()!.Length > MaxChars)
                throw new ToolExecutionException("INVALID_INPUT", "text must be a non-empty string (max " + MaxChars + " chars).");
            var text = t.GetString()!;
            var maxSentences = 3;
            if (ctx.Input.TryGetValue("maxSentences", out var ms) && ms.ValueKind != JsonValueKind.Null)
            {
                if (ms.ValueKind != JsonValueKind.Number || !ms.TryGetDouble(out var d) || d != Math.Floor(d) || d < 1 || d > int.MaxValue)
                    throw new ToolExecutionException("INVALID_INPUT", "maxSentences must be an integer >= 1.");
                maxSentences = (int)d;
            }
            string? query = null;
            if (ctx.Input.TryGetValue("queryBias", out var qb) && qb.ValueKind != JsonValueKind.Null)
            {
                if (qb.ValueKind != JsonValueKind.String)
                    throw new ToolExecutionException("INVALID_INPUT", "queryBias must be a string.");
                query = qb.GetString();
            }
            var sentences = TextKit.SplitSentences(text);
            if (sentences.Count > MaxSentences)
                throw new ToolExecutionException("INVALID_INPUT", "text has more than " + MaxSentences + " sentences.");
            var selected = new List<int>();
            if (maxSentences >= sentences.Count)
            {
                for (var i = 0; i < sentences.Count; i++) selected.Add(i);
            }
            else
            {
                var raw = TextKit.SentenceScores(sentences, query);
                var scores = new double[raw.Length];
                for (var i = 0; i < raw.Length; i++) scores[i] = TextKit.Round4(raw[i]);
                var order = new List<int>();
                for (var i = 0; i < sentences.Count; i++) order.Add(i);
                order.Sort((a, b) =>
                {
                    var c = scores[b].CompareTo(scores[a]);
                    return c != 0 ? c : a.CompareTo(b);
                });
                for (var r = 0; r < maxSentences; r++) selected.Add(order[r]);
                selected.Sort();
            }
            var parts = new List<string>();
            foreach (var i in selected) parts.Add(sentences[i]);
            var compressed = string.Join(" ", parts);
            var res = new Dictionary<string, object?>();
            res["compressedText"] = compressed;
            res["compressionRatio"] = TextKit.Round4((double)TextKit.CodePointCount(compressed) / TextKit.CodePointCount(text));
            res["selectedIndices"] = selected;
            return res;
        }
    }
}
