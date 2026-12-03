using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TimeCronTools
    {
        private const long MsDay = TimeKitZoned.MsDay;
        private static readonly string[] MonN = { "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec" };
        private static readonly string[] DowN = { "sun", "mon", "tue", "wed", "thu", "fri", "sat" };
        private static readonly string[] MonA = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };
        private static readonly string[] DayF = { "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday" };
        private static readonly string[] Kinds = { "min", "hour", "dom", "mon", "dow" };

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["time.cron_next"] = ToolRegistry.Sync(c => Run(c.Input));
        }

        private static ToolExecutionException Bad(string m) => new ToolExecutionException("INVALID_INPUT", m);

        private static string Macro(string m)
        {
            switch (m)
            {
                case "@yearly": case "@annually": return "0 0 1 1 *";
                case "@monthly": return "0 0 1 * *";
                case "@weekly": return "0 0 * * 0";
                case "@daily": case "@midnight": return "0 0 * * *";
                case "@hourly": return "0 * * * *";
                default: return null;
            }
        }

        private static void Range(string kind, out int min, out int max)
        {
            switch (kind)
            {
                case "min": min = 0; max = 59; break;
                case "hour": min = 0; max = 23; break;
                case "dom": min = 1; max = 31; break;
                case "mon": min = 1; max = 12; break;
                default: min = 0; max = 7; break;
            }
        }

        private static bool IsDigits(string s, int lo, int hi)
        {
            if (s.Length < lo || s.Length > hi) return false;
            foreach (var c in s) if (c < '0' || c > '9') return false;
            return true;
        }

        private static int ValueOf(string tok, string kind)
        {
            if (IsDigits(tok, 1, 4)) return int.Parse(tok, CultureInfo.InvariantCulture);
            if ((kind == "mon" || kind == "dow") && tok.Length == 3 && tok.All(c => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')))
            {
                int i = Array.IndexOf(kind == "mon" ? MonN : DowN, tok.ToLowerInvariant());
                if (i >= 0) return kind == "mon" ? i + 1 : i;
            }
            throw Bad("Invalid cron value \"" + tok + "\".");
        }

        private static bool[] ParseField(string text, string kind)
        {
            int min, max;
            Range(kind, out min, out max);
            var set = new bool[max + 1];
            if (text.Length == 0) throw Bad("Empty cron field.");
            foreach (var item in text.Split(','))
            {
                if (item.Length == 0) throw Bad("Empty cron list item.");
                var sp = item.Split('/');
                if (sp.Length > 2) throw Bad("Invalid cron step.");
                int step = 1;
                bool hasStep = false;
                if (sp.Length == 2)
                {
                    if (!IsDigits(sp[1], 1, 3)) throw Bad("Invalid cron step.");
                    step = int.Parse(sp[1], CultureInfo.InvariantCulture);
                    if (step < 1) throw Bad("Cron step must be >= 1.");
                    hasStep = true;
                }
                int a, b;
                if (sp[0] == "*") { a = min; b = max; }
                else
                {
                    var r = sp[0].Split('-');
                    if (r.Length > 2) throw Bad("Invalid cron range.");
                    a = ValueOf(r[0], kind);
                    b = r.Length == 2 ? ValueOf(r[1], kind) : (hasStep ? max : a);
                }
                if (a < min || b > max || a > b) throw Bad("Cron value out of range for " + kind + ".");
                for (int v = a; v <= b; v += step) set[v] = true;
            }
            if (kind == "dow" && set[7]) set[0] = true;
            return set;
        }

        private static string Ord(int n)
        {
            int r = n % 100;
            if (r >= 11 && r <= 13) return n + "th";
            int l = n % 10;
            return n + (l == 1 ? "st" : l == 2 ? "nd" : l == 3 ? "rd" : "th");
        }

        private static string Label(string kind, int v)
        {
            if (kind == "mon") return MonA[v - 1];
            if (kind == "dow") return DayF[v % 7];
            return v.ToString(CultureInfo.InvariantCulture);
        }

        private static string RenderItem(string item, string kind)
        {
            var sp = item.Split('/');
            int step = sp.Length == 2 ? int.Parse(sp[1], CultureInfo.InvariantCulture) : 0;
            if (sp[0] == "*") return step > 0 ? "every " + Ord(step) : "any";
            var r = sp[0].Split('-');
            int a = ValueOf(r[0], kind);
            bool hasB = r.Length == 2;
            int b = hasB ? ValueOf(r[1], kind) : 0;
            if (step > 0)
            {
                int mn, mx;
                Range(kind, out mn, out mx);
                return "every " + Ord(step) + " from " + Label(kind, a) + " through " + Label(kind, hasB ? b : mx);
            }
            return hasB ? Label(kind, a) + " through " + Label(kind, b) : Label(kind, a);
        }

        private static string Render(string field, string kind)
        {
            return string.Join(", ", field.Split(',').Select(i => RenderItem(i, kind)));
        }

        private static string Describe(string[] f)
        {
            string s;
            if (IsDigits(f[0], 1, 4) && IsDigits(f[1], 1, 4))
            {
                s = "At " + int.Parse(f[1], CultureInfo.InvariantCulture).ToString("D2", CultureInfo.InvariantCulture) + ":" + int.Parse(f[0], CultureInfo.InvariantCulture).ToString("D2", CultureInfo.InvariantCulture);
            }
            else
            {
                string mp = f[0] == "*" ? "every minute" : "minute " + Render(f[0], "min");
                string hp = f[1] == "*" ? "every hour" : "hour " + Render(f[1], "hour");
                s = "At " + mp + " past " + hp;
            }
            if (!f[2].StartsWith("*", StringComparison.Ordinal) && !f[4].StartsWith("*", StringComparison.Ordinal))
            {
                s += ", on day-of-month " + Render(f[2], "dom") + " or " + Render(f[4], "dow");
                if (f[3] != "*") s += ", in " + Render(f[3], "mon");
                return s;
            }
            if (f[2] != "*") s += ", on day-of-month " + Render(f[2], "dom");
            if (f[3] != "*") s += ", in " + Render(f[3], "mon");
            if (f[4] != "*") s += ", on " + Render(f[4], "dow");
            return s;
        }

        private static string GetString(IReadOnlyDictionary<string, JsonElement> inp, string key, string what, out bool present)
        {
            present = false;
            JsonElement el;
            if (!inp.TryGetValue(key, out el) || el.ValueKind == JsonValueKind.Null || el.ValueKind == JsonValueKind.Undefined) return null;
            if (el.ValueKind != JsonValueKind.String) throw Bad(what + " must be a string.");
            present = true;
            return el.GetString();
        }

        internal static object Run(IReadOnlyDictionary<string, JsonElement> inp)
        {
            bool present;
            string expr = GetString(inp, "expression", "expression", out present);
            if (!present) throw Bad("expression must be a string.");
            var parts = expr.Replace((char)9, ' ').Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 1 && parts[0].StartsWith("@", StringComparison.Ordinal))
            {
                var mac = Macro(parts[0]);
                if (mac == null) throw Bad("Unsupported cron macro \"" + parts[0] + "\".");
                parts = mac.Split(' ');
            }
            if (parts.Length != 5) throw Bad("Cron expression must have exactly 5 fields.");
            var sets = new bool[5][];
            for (int i = 0; i < 5; i++) sets[i] = ParseField(parts[i], Kinds[i]);

            string tzName = "UTC";
            string tzv = GetString(inp, "timezone", "timezone", out present);
            if (present)
            {
                if (tzv.Length == 0) throw Bad("timezone must be a non-empty string.");
                tzName = tzv;
            }
            TimeZoneInfo tz = TimeKitZoned.ResolveZone(tzName);

            // count: any integral JSON number 1..100 (3 and 3.0 are the same value in every SDK).
            int count = 1;
            JsonElement cel;
            if (inp.TryGetValue("count", out cel) && cel.ValueKind != JsonValueKind.Null && cel.ValueKind != JsonValueKind.Undefined)
            {
                double cd;
                if (cel.ValueKind != JsonValueKind.Number || !cel.TryGetDouble(out cd) || cd != Math.Floor(cd) || cd < 1 || cd > 100)
                    throw Bad("count must be an integer between 1 and 100.");
                count = (int)cd;
            }
            long fromMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            string fromS = GetString(inp, "from", "from", out present);
            if (present) fromMs = TimeKitZoned.ParseIsoInstant(fromS, "from");

            long startMs = (TimeKitZoned.FloorDiv(fromMs, 60000) + 1) * 60000;
            long startLocal = startMs + TimeKitZoned.OffsetMs(tz, startMs);
            long day0 = TimeKitZoned.FloorDiv(startLocal, MsDay) - 1;
            long ly; int lm, ld;
            TimeKitZoned.CivilFromDays(day0 + 1, out ly, out lm, out ld);
            long lastYear = ly + 5;
            bool domStar = parts[2].StartsWith("*", StringComparison.Ordinal);
            bool dowStar = parts[4].StartsWith("*", StringComparison.Ordinal);
            var hours = new List<int>();
            var minutes = new List<int>();
            for (int i = 0; i < sets[1].Length; i++) if (sets[1][i]) hours.Add(i);
            for (int i = 0; i < sets[0].Length; i++) if (sets[0][i]) minutes.Add(i);

            var results = new List<long>();
            bool exhausted = false;
            bool done = false;
            for (long day = day0; !done; day++)
            {
                long y; int mo, d;
                TimeKitZoned.CivilFromDays(day, out y, out mo, out d);
                if (y > lastYear) { exhausted = true; break; }
                if (!sets[3][mo]) continue;
                int wd = (int)(((day + 4) % 7 + 7) % 7);
                bool domOk = sets[2][d];
                bool dowOk = sets[4][wd];
                bool ok = (!domStar && !dowStar) ? (domOk || dowOk) : (domOk && dowOk);
                if (!ok) continue;
                var ts = new List<long>();
                foreach (var h in hours)
                    foreach (var m in minutes)
                    {
                        long t = TimeKitZoned.ZonedLocalToInstant(tz, day * MsDay + h * 3600000L + m * 60000L);
                        if (t >= startMs) ts.Add(t);
                    }
                ts.Sort();
                long prev = long.MinValue;
                foreach (var t in ts)
                {
                    if (t == prev) continue;
                    prev = t;
                    results.Add(t);
                    if (results.Count >= count) { done = true; break; }
                }
            }

            var next = new List<string>();
            foreach (var t in results) next.Add(TimeKitZoned.FormatLocalIso(TimeKitZoned.InstantToLocal(tz, t)));
            var data = new Dictionary<string, object>();
            data["expression"] = expr;
            data["timezone"] = tzName;
            data["next"] = next;
            data["exhausted"] = exhausted;
            data["description"] = Describe(parts);
            return data;
        }
    }
}
