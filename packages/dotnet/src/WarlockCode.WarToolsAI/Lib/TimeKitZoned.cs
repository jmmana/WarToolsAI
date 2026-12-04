using System;
using System.Collections.Generic;
using System.Globalization;

namespace WarlockCode.WarToolsAI.Tools
{
    internal struct LocalParts
    {
        public long Year;
        public int Month;
        public int Day;
        public long Hour;
        public long Minute;
        public long Second;
        public long OffsetMs;
    }

    /// <summary>Zoned / DST half of TimeKit (PLAN A10): civil arithmetic, strict ISO parsing, wall&lt;-&gt;instant.</summary>
    internal static class TimeKitZoned
    {
        internal const long MsDay = 86400000L;

        // IANA -> Windows ids, so IANA ids resolve on hosts whose TimeZoneInfo only knows Windows ids.
        private static readonly Dictionary<string, string> WindowsIds = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            { "America/New_York", "Eastern Standard Time" },
            { "America/Chicago", "Central Standard Time" },
            { "America/Denver", "Mountain Standard Time" },
            { "America/Phoenix", "US Mountain Standard Time" },
            { "America/Los_Angeles", "Pacific Standard Time" },
            { "America/Anchorage", "Alaskan Standard Time" },
            { "America/Toronto", "Eastern Standard Time" },
            { "America/Bogota", "SA Pacific Standard Time" },
            { "America/Lima", "SA Pacific Standard Time" },
            { "America/Mexico_City", "Central Standard Time (Mexico)" },
            { "America/Sao_Paulo", "E. South America Standard Time" },
            { "America/Argentina/Buenos_Aires", "Argentina Standard Time" },
            { "America/Santiago", "Pacific SA Standard Time" },
            { "America/Caracas", "Venezuela Standard Time" },
            { "Europe/London", "GMT Standard Time" },
            { "Europe/Dublin", "GMT Standard Time" },
            { "Europe/Lisbon", "GMT Standard Time" },
            { "Europe/Madrid", "Romance Standard Time" },
            { "Europe/Paris", "Romance Standard Time" },
            { "Europe/Brussels", "Romance Standard Time" },
            { "Europe/Berlin", "W. Europe Standard Time" },
            { "Europe/Amsterdam", "W. Europe Standard Time" },
            { "Europe/Rome", "W. Europe Standard Time" },
            { "Europe/Zurich", "W. Europe Standard Time" },
            { "Europe/Stockholm", "W. Europe Standard Time" },
            { "Europe/Warsaw", "Central European Standard Time" },
            { "Europe/Athens", "GTB Standard Time" },
            { "Europe/Helsinki", "FLE Standard Time" },
            { "Europe/Istanbul", "Turkey Standard Time" },
            { "Europe/Moscow", "Russian Standard Time" },
            { "Asia/Tokyo", "Tokyo Standard Time" },
            { "Asia/Seoul", "Korea Standard Time" },
            { "Asia/Shanghai", "China Standard Time" },
            { "Asia/Hong_Kong", "China Standard Time" },
            { "Asia/Singapore", "Singapore Standard Time" },
            { "Asia/Kolkata", "India Standard Time" },
            { "Asia/Dubai", "Arabian Standard Time" },
            { "Asia/Jerusalem", "Israel Standard Time" },
            { "Australia/Sydney", "AUS Eastern Standard Time" },
            { "Australia/Melbourne", "AUS Eastern Standard Time" },
            { "Australia/Perth", "W. Australia Standard Time" },
            { "Pacific/Auckland", "New Zealand Standard Time" },
            { "Pacific/Honolulu", "Hawaiian Standard Time" },
            { "Africa/Cairo", "Egypt Standard Time" },
            { "Africa/Johannesburg", "South Africa Standard Time" },
            { "Africa/Lagos", "W. Central Africa Standard Time" },
            { "Africa/Nairobi", "E. Africa Standard Time" },
        };

        internal static TimeZoneInfo ResolveZone(string id)
        {
            if (id == "UTC" || id == "Etc/UTC") return TimeZoneInfo.Utc;
            try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
            catch (Exception) { /* fall through to the Windows-id fallback */ }
            string win;
            if (WindowsIds.TryGetValue(id, out win))
            {
                try { return TimeZoneInfo.FindSystemTimeZoneById(win); }
                catch (Exception) { /* unresolvable on this host */ }
            }
            throw new ToolExecutionException("INVALID_INPUT", "Unknown timezone \"" + id + "\".");
        }

        internal static long FloorDiv(long a, long b)
        {
            long q = a / b;
            if ((a % b != 0) && ((a < 0) != (b < 0))) q--;
            return q;
        }

        internal static long DaysFromCivil(long y, int m, int d)
        {
            if (m <= 2) y -= 1;
            long era = FloorDiv(y, 400);
            long yoe = y - era * 400;
            long doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
            long doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
            return era * 146097 + doe - 719468;
        }

        internal static void CivilFromDays(long z, out long y, out int m, out int d)
        {
            z += 719468;
            long era = FloorDiv(z, 146097);
            long doe = z - era * 146097;
            long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
            y = yoe + era * 400;
            long doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            long mp = (5 * doy + 2) / 153;
            d = (int)(doy - (153 * mp + 2) / 5 + 1);
            m = (int)(mp < 10 ? mp + 3 : mp - 9);
            if (m <= 2) y++;
        }

        internal static int Dim(long y, int m)
        {
            if (m == 2) return ((y % 4 == 0 && y % 100 != 0) || y % 400 == 0) ? 29 : 28;
            return (m == 4 || m == 6 || m == 9 || m == 11) ? 30 : 31;
        }

        internal static long OffsetMs(TimeZoneInfo tz, long t)
        {
            return (long)tz.GetUtcOffset(DateTimeOffset.FromUnixTimeMilliseconds(t)).TotalMilliseconds;
        }

        /// <summary>Wall time (as UTC ms) in tz -> instant. Gap: previous offset; ambiguous: first occurrence.</summary>
        internal static long ZonedLocalToInstant(TimeZoneInfo tz, long wall)
        {
            long oa = OffsetMs(tz, wall - MsDay);
            long ob = OffsetMs(tz, wall + MsDay);
            var cands = oa == ob ? new[] { oa } : new[] { oa, ob };
            bool any = false;
            long best = 0;
            foreach (var o in cands)
            {
                long t = wall - o;
                if (OffsetMs(tz, t) == o && (!any || t < best)) { best = t; any = true; }
            }
            return any ? best : wall - oa;
        }

        internal static LocalParts InstantToLocal(TimeZoneInfo tz, long t)
        {
            long off = OffsetMs(tz, t);
            long local = t + off;
            long day = FloorDiv(local, MsDay);
            long rem = local - day * MsDay;
            long y; int mo, d;
            CivilFromDays(day, out y, out mo, out d);
            var p = new LocalParts();
            p.Year = y; p.Month = mo; p.Day = d;
            p.Hour = rem / 3600000;
            p.Minute = (rem % 3600000) / 60000;
            p.Second = (rem % 60000) / 1000;
            p.OffsetMs = off;
            return p;
        }

        private static string P2(long n) => n.ToString("D2", CultureInfo.InvariantCulture);

        internal static string FormatLocalIso(LocalParts p)
        {
            long om = (long)Math.Round(Math.Abs(p.OffsetMs) / 60000.0, MidpointRounding.AwayFromZero);
            return p.Year.ToString("D4", CultureInfo.InvariantCulture) + "-" + P2(p.Month) + "-" + P2(p.Day) + "T" + P2(p.Hour) + ":" + P2(p.Minute) + ":" + P2(p.Second)
                + (p.OffsetMs < 0 ? "-" : "+") + P2(om / 60) + ":" + P2(om % 60);
        }

        private static bool Num(string s, int start, int len, out int v)
        {
            v = 0;
            if (start < 0 || start + len > s.Length) return false;
            for (int i = start; i < start + len; i++)
            {
                if (s[i] < '0' || s[i] > '9') return false;
                v = v * 10 + (s[i] - '0');
            }
            return true;
        }

        /// <summary>Strict ISO-8601 date-time with mandatory UTC offset -> instant (ms).</summary>
        internal static long ParseIsoInstant(string s, string label)
        {
            string shape = label + " must be an ISO-8601 date-time with a UTC offset.";
            int n = s.Length;
            int y, mo, d, h, mi;
            if (n < 17 || !Num(s, 0, 4, out y) || s[4] != '-' || !Num(s, 5, 2, out mo) || s[7] != '-' || !Num(s, 8, 2, out d)
                || s[10] != 'T' || !Num(s, 11, 2, out h) || s[13] != ':' || !Num(s, 14, 2, out mi))
                throw new ToolExecutionException("INVALID_INPUT", shape);
            int i = 16;
            int sec = 0;
            if (i < n && s[i] == ':')
            {
                if (!Num(s, i + 1, 2, out sec)) throw new ToolExecutionException("INVALID_INPUT", shape);
                i += 3;
                if (i < n && s[i] == '.')
                {
                    int j = i + 1;
                    while (j < n && s[j] >= '0' && s[j] <= '9') j++;
                    if (j == i + 1 || j - i - 1 > 9) throw new ToolExecutionException("INVALID_INPUT", shape);
                    i = j;
                }
            }
            int off = 0;
            int oh = 0, om = 0;
            if (i + 1 == n && s[i] == 'Z') { off = 0; }
            else if (i + 6 == n && (s[i] == '+' || s[i] == '-') && s[i + 3] == ':' && Num(s, i + 1, 2, out oh) && Num(s, i + 4, 2, out om))
            {
                if (oh > 23 || om > 59) throw new ToolExecutionException("INVALID_INPUT", label + " has an invalid offset.");
                off = (s[i] == '-' ? -1 : 1) * (oh * 60 + om);
            }
            else throw new ToolExecutionException("INVALID_INPUT", shape);
            if (mo < 1 || mo > 12 || d < 1 || d > Dim(y, mo) || h > 23 || mi > 59 || sec > 59)
                throw new ToolExecutionException("INVALID_INPUT", label + " is not a valid date-time.");
            return DaysFromCivil(y, mo, d) * MsDay + h * 3600000L + mi * 60000L + sec * 1000L - off * 60000L;
        }
    }
}
