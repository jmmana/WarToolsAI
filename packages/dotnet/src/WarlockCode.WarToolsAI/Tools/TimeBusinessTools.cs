using System;
using System.Collections.Generic;
using System.Text.Json;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TimeBusinessTools
    {
        private const int MaxSpanDays = 36600;
        private const int MaxAdd = 10000;
        private const int MaxIter = 200000;
        private const int MaxHolidays = 1000;

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["time.business_days"] = ToolRegistry.Sync(Run);
        }

        private static ToolExecutionException Bad(string msg) => new ToolExecutionException("INVALID_INPUT", msg, true);

        private static bool IsDigits(string s)
        {
            if (s.Length == 0) return false;
            foreach (var c in s) if (c < '0' || c > '9') return false;
            return true;
        }

        private static bool IsLeap(int y) => (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;

        private static int Dim(int y, int m)
        {
            if (m == 2) return IsLeap(y) ? 29 : 28;
            return m == 4 || m == 6 || m == 9 || m == 11 ? 30 : 31;
        }

        private static long FloorDiv(long a, long b)
        {
            var q = a / b;
            if ((a % b != 0) && ((a < 0) != (b < 0))) q--;
            return q;
        }

        private static long DaysFromCivil(int y0, int m, int d)
        {
            long y = m <= 2 ? y0 - 1 : y0;
            long era = FloorDiv(y, 400);
            long yoe = y - era * 400;
            long doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
            long doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
            return era * 146097 + doe - 719468;
        }

        private static void CivilFromDays(long z0, out long y, out long m, out long d)
        {
            long z = z0 + 719468;
            long era = FloorDiv(z, 146097);
            long doe = z - era * 146097;
            long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
            y = yoe + era * 400;
            long doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            long mp = (5 * doy + 2) / 153;
            d = doy - (153 * mp + 2) / 5 + 1;
            m = mp < 10 ? mp + 3 : mp - 9;
            if (m <= 2) y++;
        }

        private static int IsoWeekday(long days)
        {
            long r = ((days + 3) % 7 + 7) % 7;
            return (int)r + 1;
        }

        private static string Fmt(long days)
        {
            CivilFromDays(days, out var y, out var m, out var d);
            return y.ToString("D4") + "-" + m.ToString("D2") + "-" + d.ToString("D2");
        }

        private static long ParseDate(JsonElement v, string field)
        {
            if (v.ValueKind != JsonValueKind.String) throw Bad(field + " must be an ISO date string");
            var s = (v.GetString() ?? string.Empty).Trim();
            if (s.Length < 10 || (s.Length > 10 && s[10] != 'T' && s[10] != ' '))
                throw Bad(field + " must be YYYY-MM-DD or ISO datetime");
            var ys = s.Substring(0, 4);
            var ms = s.Substring(5, 2);
            var ds = s.Substring(8, 2);
            if (!IsDigits(ys) || !IsDigits(ms) || !IsDigits(ds) || s[4] != '-' || s[7] != '-')
                throw Bad(field + " must be YYYY-MM-DD or ISO datetime");
            int y = int.Parse(ys), m = int.Parse(ms), d = int.Parse(ds);
            if (y < 1 || m < 1 || m > 12 || d < 1 || d > Dim(y, m))
                throw Bad(field + " is not a valid calendar date");
            return DaysFromCivil(y, m, d);
        }

        private static bool TryInt(JsonElement v, out long value)
        {
            value = 0;
            if (v.ValueKind != JsonValueKind.Number) return false;
            var dbl = v.GetDouble();
            if (double.IsNaN(dbl) || double.IsInfinity(dbl) || Math.Floor(dbl) != dbl || Math.Abs(dbl) > 1e15) return false;
            value = (long)dbl;
            return true;
        }

        private static bool Present(Dictionary<string, JsonElement> input, string key, out JsonElement v)
        {
            if (input.TryGetValue(key, out v) && v.ValueKind != JsonValueKind.Null && v.ValueKind != JsonValueKind.Undefined) return true;
            return false;
        }

        private static object Run(ToolContext ctx)
        {
            var input = ctx.Input;
            bool hasEnd = Present(input, "end", out var endEl);
            bool hasAdd = Present(input, "add", out var addEl);
            if (hasEnd == hasAdd) throw Bad("Provide exactly one of \"end\" or \"add\"");
            if (!Present(input, "start", out var startEl)) throw Bad("start must be an ISO date string");
            long start = ParseDate(startEl, "start");

            var weekend = new HashSet<int>();
            if (Present(input, "weekend", out var wEl))
            {
                if (wEl.ValueKind != JsonValueKind.Array) throw Bad("weekend must be an array of ISO weekdays 1-7");
                foreach (var w in wEl.EnumerateArray())
                {
                    if (!TryInt(w, out var wi) || wi < 1 || wi > 7) throw Bad("weekend values must be integers 1-7");
                    weekend.Add((int)wi);
                }
                if (weekend.Count >= 7) throw Bad("weekend cannot cover all 7 weekdays");
            }
            else
            {
                weekend.Add(6);
                weekend.Add(7);
            }

            var holidays = new HashSet<long>();
            if (Present(input, "holidays", out var hEl))
            {
                if (hEl.ValueKind != JsonValueKind.Array) throw Bad("holidays must be an array of date strings");
                if (hEl.GetArrayLength() > MaxHolidays) throw Bad("holidays supports at most " + MaxHolidays + " entries");
                foreach (var h in hEl.EnumerateArray()) holidays.Add(ParseDate(h, "holidays[]"));
            }
            bool inclusive = input.TryGetValue("inclusive", out var incEl) && incEl.ValueKind == JsonValueKind.True;
            bool IsBiz(long d) => !weekend.Contains(IsoWeekday(d)) && !holidays.Contains(d);

            if (hasEnd)
            {
                long end = ParseDate(endEl, "end");
                if (Math.Abs(end - start) > MaxSpanDays) throw Bad("Date span exceeds " + MaxSpanDays + " days");
                long lo, hi; int sign;
                if (end >= start) { lo = start; hi = inclusive ? end : end - 1; sign = 1; }
                else { lo = end; hi = inclusive ? start : start - 1; sign = -1; }
                long count = 0;
                for (long d = lo; d <= hi; d++) if (IsBiz(d)) count++;
                return new Dictionary<string, object>
                {
                    ["mode"] = "count",
                    ["startDate"] = Fmt(start),
                    ["endDate"] = Fmt(end),
                    ["businessDays"] = sign * count,
                    ["calendarDays"] = end - start,
                    ["endWeekday"] = IsoWeekday(end),
                };
            }

            if (!TryInt(addEl, out var add)) throw Bad("add must be an integer");
            if (Math.Abs(add) > MaxAdd) throw Bad("add must be within +/-" + MaxAdd);
            int step = add < 0 ? -1 : 1;
            long remaining = Math.Abs(add);
            long cur = start;
            int iter = 0;
            while (remaining > 0)
            {
                cur += step;
                if (++iter > MaxIter) throw Bad("Could not find enough business days");
                if (IsBiz(cur)) remaining--;
            }
            return new Dictionary<string, object>
            {
                ["mode"] = "add",
                ["startDate"] = Fmt(start),
                ["endDate"] = Fmt(cur),
                ["businessDays"] = add,
                ["calendarDays"] = cur - start,
                ["endWeekday"] = IsoWeekday(cur),
            };
        }
    }
}
