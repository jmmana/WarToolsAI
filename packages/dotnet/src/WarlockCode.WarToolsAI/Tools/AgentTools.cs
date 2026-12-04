using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class AgentTools
    {
        private const int MaxWindow = 200;
        private const string Sep = "\u0000";

        private static readonly Dictionary<string, string> Actions = new Dictionary<string, string>
        {
            ["blind_retry_error"] = "Stop retrying the same failing call; change the arguments or use a different tool, then replan.",
            ["repeat_same_call"] = "The same call keeps returning; use its output or try a different approach.",
            ["cycle"] = "Break the cycle: replan the steps and avoid repeating this sequence of calls.",
            ["param_oscillation"] = "Stop oscillating between parameter values; decide from the previous results or ask for input.",
            ["stagnation"] = "Calls produce no new output; replan or ask for clarification.",
            ["none"] = "No loop detected; continue.",
        };

        private sealed class Call
        {
            public string Key = "";
            public string Tool = "";
            public bool Ok;
            public long? OutputLen;
        }

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["agent.detect_loop"] = ToolRegistry.Sync(DetectLoop);
        }

        private static ToolExecutionException Invalid(string m) => new ToolExecutionException("INVALID_INPUT", m);

        private static List<Call> Parse(Dictionary<string, JsonElement> input)
        {
            if (!input.TryGetValue("traceWindow", out var el) || el.ValueKind != JsonValueKind.Array)
                throw Invalid("traceWindow must be an array of { tool, argsHash, ok, outputLen? }.");
            if (el.GetArrayLength() > MaxWindow)
                throw Invalid("traceWindow must have at most " + MaxWindow + " entries.");
            var calls = new List<Call>();
            var i = 0;
            foreach (var o in el.EnumerateArray())
            {
                if (o.ValueKind != JsonValueKind.Object) throw Invalid("traceWindow[" + i + "] must be an object.");
                if (!o.TryGetProperty("tool", out var t) || t.ValueKind != JsonValueKind.String || t.GetString() == "")
                    throw Invalid("traceWindow[" + i + "].tool must be a non-empty string.");
                if (!o.TryGetProperty("argsHash", out var a) || a.ValueKind != JsonValueKind.String || a.GetString() == "")
                    throw Invalid("traceWindow[" + i + "].argsHash must be a non-empty string.");
                if (!o.TryGetProperty("ok", out var ok) || (ok.ValueKind != JsonValueKind.True && ok.ValueKind != JsonValueKind.False))
                    throw Invalid("traceWindow[" + i + "].ok must be a boolean.");
                long? outLen = null;
                if (o.TryGetProperty("outputLen", out var ol) && ol.ValueKind != JsonValueKind.Null)
                {
                    if (ol.ValueKind != JsonValueKind.Number || !ol.TryGetDouble(out var d) || d != Math.Floor(d) || d < 0)
                        throw Invalid("traceWindow[" + i + "].outputLen must be a non-negative integer.");
                    outLen = (long)d;
                }
                calls.Add(new Call { Tool = t.GetString()!, Key = t.GetString() + Sep + a.GetString(), Ok = ok.ValueKind == JsonValueKind.True, OutputLen = outLen });
                i++;
            }
            return calls;
        }

        private static (string Pattern, int Pct) Detect(List<Call> c)
        {
            var n = c.Count;
            var cands = new List<(string, int)>();
            var run = 0;
            while (run < n && c[n - 1 - run].Key == c[n - 1].Key) run++;
            if (n > 0 && !c[n - 1].Ok)
            {
                var fails = 0;
                while (fails < run && !c[n - 1 - fails].Ok) fails++;
                if (fails >= 2) cands.Add(("blind_retry_error", Math.Min(100, 40 + 20 * (fails - 1))));
            }
            if (run >= 3) cands.Add(("repeat_same_call", Math.Min(95, 30 + 20 * (run - 2))));
            for (var p = 2; p * 2 <= n; p++)
            {
                var t = p;
                while (t < n && c[n - 1 - t].Key == c[n - 1 - t + p].Key) t++;
                var k = t / p;
                if (k < 2) continue;
                var constant = true;
                for (var i = n - p; i < n; i++) if (c[i].Key != c[n - p].Key) constant = false;
                if (constant) continue;
                cands.Add(("cycle", Math.Min(100, 20 + 20 * k)));
                break;
            }
            var len = 0;
            while (len < n && c[n - 1 - len].Tool == c[n - 1].Tool) len++;
            if (len >= 4)
            {
                var distinct = new HashSet<string>();
                for (var i = n - len; i < n; i++) distinct.Add(c[i].Key);
                if (distinct.Count >= 2 && distinct.Count * 2 <= len) cands.Add(("param_oscillation", Math.Min(90, 30 + 10 * len)));
            }
            var s = 0;
            while (s < n)
            {
                var x = c[n - 1 - s];
                if (!x.Ok || x.OutputLen == null || x.OutputLen != c[n - 1].OutputLen) break;
                s++;
            }
            if (s >= 5) cands.Add(("stagnation", Math.Min(80, 20 + 10 * s)));
            var best = ("none", 0);
            foreach (var cd in cands) if (cd.Item2 > best.Item2) best = cd;
            return best;
        }

        private static object DetectLoop(ToolContext ctx)
        {
            var calls = Parse(ctx.Input);
            var (pattern, pct) = Detect(calls);
            return new Dictionary<string, object?>
            {
                ["loopProbability"] = pct / 100.0,
                ["pattern"] = pattern,
                ["recommendedAction"] = Actions[pattern],
            };
        }
    }
}
