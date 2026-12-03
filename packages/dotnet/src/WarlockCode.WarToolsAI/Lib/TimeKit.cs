using System;
using System.Globalization;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>TimeKit (A10): strict ISO date parsing and civil-calendar arithmetic.</summary>
    internal static class TimeKit
    {
        private static long FDiv(long a, long b)
        {
            var q = a / b;
            if ((a % b != 0) && ((a < 0) != (b < 0))) q--;
            return q;
        }

        public static bool IsLeap(long y) => (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;

        public static int DaysInMonth(long y, int m)
        {
            if (m == 2) return IsLeap(y) ? 29 : 28;
            return m == 4 || m == 6 || m == 9 || m == 11 ? 30 : 31;
        }

        public static long DaysFromCivil(long y0, int m, int d)
        {
            var y = m <= 2 ? y0 - 1 : y0;
            var era = FDiv(y, 400);
            var yoe = y - era * 400;
            var doy = FDiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1;
            var doe = yoe * 365 + FDiv(yoe, 4) - FDiv(yoe, 100) + doy;
            return era * 146097 + doe - 719468;
        }

        public static void CivilFromDays(long z0, out long year, out int month, out int day)
        {
            var z = z0 + 719468;
            var era = FDiv(z, 146097);
            var doe = z - era * 146097;
            var yoe = FDiv(doe - FDiv(doe, 1460) + FDiv(doe, 36524) - FDiv(doe, 146096), 365);
            var y = yoe + era * 400;
            var doy = doe - (365 * yoe + FDiv(yoe, 4) - FDiv(yoe, 100));
            var mp = FDiv(5 * doy + 2, 153);
            day = (int)(doy - FDiv(153 * mp + 2, 5) + 1);
            month = (int)(mp < 10 ? mp + 3 : mp - 9);
            year = month <= 2 ? y + 1 : y;
        }

        private static bool Digits(string s, int from, int len)
        {
            for (var i = from; i < from + len; i++)
                if (s[i] < '0' || s[i] > '9') return false;
            return true;
        }

        public static bool TryParseIsoDate(string s, out long days)
        {
            days = 0;
            if (s == null || s.Length != 10 || s[4] != '-' || s[7] != '-') return false;
            if (!Digits(s, 0, 4) || !Digits(s, 5, 2) || !Digits(s, 8, 2)) return false;
            var y = int.Parse(s.Substring(0, 4), CultureInfo.InvariantCulture);
            var m = int.Parse(s.Substring(5, 2), CultureInfo.InvariantCulture);
            var d = int.Parse(s.Substring(8, 2), CultureInfo.InvariantCulture);
            if (m < 1 || m > 12 || d < 1 || d > DaysInMonth(y, m)) return false;
            days = DaysFromCivil(y, m, d);
            return true;
        }

        public static string FormatIsoDate(long days)
        {
            CivilFromDays(days, out var y, out var m, out var d);
            return y.ToString("D4", CultureInfo.InvariantCulture) + "-" + m.ToString("D2", CultureInfo.InvariantCulture) + "-" + d.ToString("D2", CultureInfo.InvariantCulture);
        }

        /// <summary>ISO weekday 1 (Monday) .. 7 (Sunday).</summary>
        public static int WeekdayIso(long days) => (int)(((days + 3) % 7 + 7) % 7 + 1);
    }
}
