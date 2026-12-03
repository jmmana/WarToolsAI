using System;
using System.Collections.Generic;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TimeBusinessTools
    {
        private const long MaxSpanDays = 36500;
        private const long MaxAdd = 10000;
        private const int MaxHolidays = 1000;

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["time.business_days"] = ToolRegistry.Sync(BusinessDays);
        }

        private static ToolExecutionException Bad(string msg) => new ToolExecutionException("INVALID_INPUT", msg);

        private static bool Has(Dictionary<string, JsonElement> i, string k) =>
            i.TryGetValue(k, out var e) && e.ValueKind != JsonValueKind.Null && e.ValueKind != JsonValueKind.Undefined;

        private static long DateArg(JsonElement e, string name)
        {
            if (e.ValueKind != JsonValueKind.String) throw Bad(name + " must be a YYYY-MM-DD string.");
            if (!TimeKit.TryParseIsoDate(e.GetString()!, out var d)) throw Bad(name + " must be a valid YYYY-MM-DD date.");
            return d;
        }

        private static bool IsInt(JsonElement e, out long v)
        {
            v = 0;
            if (e.ValueKind != JsonValueKind.Number) return false;
            var d = e.GetDouble();
            if (d != Math.Floor(d) || Math.Abs(d) > 1e15) return false;
            v = (long)d;
            return true;
        }

        private static object BusinessDays(ToolContext ctx)
        {
            var inp = ctx.Input;
            if (!inp.TryGetValue("start", out var startEl)) throw Bad("start must be a YYYY-MM-DD string.");
            var start = DateArg(startEl, "start");
            var hasEnd = Has(inp, "end");
            var hasAdd = Has(inp, "add");
            if (hasEnd == hasAdd) throw Bad("Provide exactly one of end or add.");

            var weekend = new HashSet<int> { 6, 7 };
            if (Has(inp, "weekend"))
            {
                var w = inp["weekend"];
                if (w.ValueKind != JsonValueKind.Array) throw Bad("weekend must be an array of ISO weekdays 1-7.");
                weekend = new HashSet<int>();
                foreach (var x in w.EnumerateArray())
                {
                    if (!IsInt(x, out var v) || v < 1 || v > 7) throw Bad("weekend must contain integers 1-7.");
                    weekend.Add((int)v);
                }
                if (weekend.Count >= 7) throw Bad("weekend cannot cover every weekday.");
            }
            var holidays = new HashSet<long>();
            if (Has(inp, "holidays"))
            {
                var h = inp["holidays"];
                if (h.ValueKind != JsonValueKind.Array) throw Bad("holidays must be an array of YYYY-MM-DD strings.");
                if (h.GetArrayLength() > MaxHolidays) throw Bad("holidays supports at most " + MaxHolidays + " entries.");
                var idx = 0;
                foreach (var x in h.EnumerateArray())
                {
                    holidays.Add(DateArg(x, "holidays[" + idx + "]"));
                    idx++;
                }
            }

            Func<long, bool> isBusiness = d => !weekend.Contains(TimeKit.WeekdayIso(d)) && !holidays.Contains(d);

            if (hasEnd)
            {
                var end = DateArg(inp["end"], "end");
                var inclusive = false;
                if (Has(inp, "inclusive"))
                {
                    var k = inp["inclusive"].ValueKind;
                    if (k != JsonValueKind.True && k != JsonValueKind.False) throw Bad("inclusive must be a boolean.");
                    inclusive = k == JsonValueKind.True;
                }
                if (Math.Abs(end - start) > MaxSpanDays) throw Bad("Range exceeds " + MaxSpanDays + " days.");
                var lo = Math.Min(start, end);
                var hi = Math.Max(start, end);
                var last = inclusive ? hi : hi - 1;
                long count = 0;
                for (var d = lo; d <= last; d++) if (isBusiness(d)) count++;
                return new Dictionary<string, object?>
                {
                    { "start", TimeKit.FormatIsoDate(start) },
                    { "end", TimeKit.FormatIsoDate(end) },
                    { "inclusive", inclusive },
                    { "businessDays", end >= start ? count : -count },
                    { "calendarDays", end - start }
                };
            }

            if (Has(inp, "inclusive")) throw Bad("inclusive only applies with end.");
            if (!IsInt(inp["add"], out var n)) throw Bad("add must be an integer.");
            if (Math.Abs(n) > MaxAdd) throw Bad("add must be within +/-" + MaxAdd + ".");
            var step = n >= 0 ? 1 : -1;
            var remaining = Math.Abs(n);
            var cur = start;
            while (remaining > 0)
            {
                cur += step;
                if (isBusiness(cur)) remaining--;
            }
            return new Dictionary<string, object?>
            {
                { "start", TimeKit.FormatIsoDate(start) },
                { "added", n },
                { "result", TimeKit.FormatIsoDate(cur) },
                { "resultWeekday", TimeKit.WeekdayIso(cur) },
                { "calendarDays", cur - start }
            };
        }
    }
}
