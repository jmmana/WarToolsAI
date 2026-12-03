using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using WarlockCode.WarToolsAI.Lib;
using static WarlockCode.WarToolsAI.Lib.JsonInput;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TimeTools
    {
        internal static void Register(IDictionary<string, ToolHandler> map)
        {
            map.Add("time.now", ToolRegistry.Sync(Now));
            map.Add("time.diff", ToolRegistry.Sync(Diff));
            map.Add("time.add", ToolRegistry.Sync(Add));
            map.Add("time.convert_tz", ToolRegistry.Sync(ConvertTz));
        }

        private static readonly Dictionary<string, string> WindowsTzFallback = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["UTC"] = "UTC",
            ["America/Bogota"] = "SA Pacific Standard Time",
            ["America/New_York"] = "Eastern Standard Time",
            ["Europe/London"] = "GMT Standard Time",
            ["Europe/Madrid"] = "Romance Standard Time"
        };

        private static TimeZoneInfo ResolveTz(string tz)
        {
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById(tz);
            }
            catch
            {
                if (WindowsTzFallback.TryGetValue(tz, out var mapped))
                {
                    try { return TimeZoneInfo.FindSystemTimeZoneById(mapped); } catch { }
                }
                throw new ToolExecutionException("INVALID_TIMEZONE", $"Unknown IANA timezone \"{tz}\".");
            }
        }

        private static string FormatOffset(TimeSpan offset)
        {
            if (offset == TimeSpan.Zero) return "Z";
            var sign = offset < TimeSpan.Zero ? "-" : "+";
            var abs = offset.Duration();
            return $"{sign}{abs.Hours:D2}:{abs.Minutes:D2}";
        }

        private static object Now(ToolContext c)
        {
            var input = c.Input;
            var tz = GetString(input, "timezone", "UTC");
            if (string.IsNullOrEmpty(tz)) tz = "UTC";
            var tzInfo = ResolveTz(tz);
            var now = DateTimeOffset.UtcNow;
            var local = TimeZoneInfo.ConvertTime(now, tzInfo);
            return new
            {
                iso = $"{local:yyyy-MM-ddTHH:mm:ss}{FormatOffset(local.Offset)}",
                unixMs = now.ToUnixTimeMilliseconds(),
                date = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                time = local.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
                weekday = local.ToString("dddd", CultureInfo.InvariantCulture),
                timezone = tz
            };
        }

        private static object Diff(ToolContext c)
        {
            var input = c.Input;
            var startStr = GetString(input, "start");
            var endStr = GetString(input, "end");
            if (!DateTimeOffset.TryParse(startStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var startDt) ||
                !DateTimeOffset.TryParse(endStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var endDt))
            {
                throw new ToolExecutionException("INVALID_INPUT", "start and end must be valid ISO-8601 strings.");
            }
            var span = endDt - startDt;
            var totalSeconds = (long)Math.Round(span.TotalSeconds);
            var absSec = Math.Abs(totalSeconds);
            return new
            {
                totalSeconds,
                totalHours = Math.Round(span.TotalHours, 4),
                totalDays = Math.Round(span.TotalDays, 4),
                humanReadable = $"{(totalSeconds < 0 ? "-" : "")}{absSec / 86400}d {(absSec % 86400) / 3600}h {(absSec % 3600) / 60}m {absSec % 60}s"
            };
        }

        private static object Add(ToolContext c)
        {
            var input = c.Input;
            var amount = GetDouble(input, "amount") ?? throw new ToolExecutionException("INVALID_INPUT", "amount must be a number.");
            var unit = GetString(input, "unit");
            var baseStr = GetString(input, "baseDate");
            DateTimeOffset baseDt = DateTimeOffset.UtcNow;
            if (!string.IsNullOrEmpty(baseStr) && !DateTimeOffset.TryParse(baseStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out baseDt))
                throw new ToolExecutionException("INVALID_INPUT", "baseDate is invalid.");
            var res = unit switch
            {
                "minutes" => baseDt.AddMinutes(amount),
                "hours" => baseDt.AddHours(amount),
                "days" => baseDt.AddDays(amount),
                "weeks" => baseDt.AddDays(amount * 7),
                "months" => baseDt.AddMonths((int)amount),
                _ => throw new ToolExecutionException("INVALID_INPUT", "unit must be minutes, hours, days, weeks, or months.")
            };
            var tz = GetString(input, "timezone", "UTC");
            if (string.IsNullOrEmpty(tz)) tz = "UTC";
            var local = TimeZoneInfo.ConvertTime(res, ResolveTz(tz));
            return new
            {
                resultIso = $"{local:yyyy-MM-ddTHH:mm:ss}{FormatOffset(local.Offset)}",
                resultDate = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                weekday = local.ToString("dddd", CultureInfo.InvariantCulture)
            };
        }

        private static object ConvertTz(ToolContext c)
        {
            var input = c.Input;
            var dtRaw = GetString(input, "dateTime");
            var fromTz = GetString(input, "fromTimezone", "UTC");
            var toTz = GetString(input, "toTimezone", "UTC");
            if (string.IsNullOrEmpty(dtRaw)) throw new ToolExecutionException("INVALID_INPUT", "dateTime is required.");
            DateTimeOffset instant;
            if (!DateTime.TryParse(dtRaw, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed))
                throw new ToolExecutionException("INVALID_INPUT", "Invalid dateTime.");
            if (parsed.Kind != DateTimeKind.Unspecified)
            {
                // Explicit offset or Z: keep the stated offset instead of converting to host-local time.
                if (!DateTimeOffset.TryParse(dtRaw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out instant))
                    throw new ToolExecutionException("INVALID_INPUT", "Invalid dateTime.");
            }
            else
            {
                var srcZone = ResolveTz(fromTz);
                TimeSpan offset;
                if (srcZone.IsInvalidTime(parsed))
                    offset = srcZone.GetUtcOffset(parsed.AddDays(-1)); // DST gap: pre-transition offset
                else if (srcZone.IsAmbiguousTime(parsed))
                    offset = srcZone.GetAmbiguousTimeOffsets(parsed).Max(); // fall-back: first (DST) occurrence
                else
                    offset = srcZone.GetUtcOffset(parsed);
                instant = new DateTimeOffset(parsed, offset);
            }
            var fromLocal = TimeZoneInfo.ConvertTime(instant, ResolveTz(fromTz));
            var toLocal = TimeZoneInfo.ConvertTime(instant, ResolveTz(toTz));
            return new
            {
                convertedIso = $"{toLocal:yyyy-MM-ddTHH:mm:ss}{FormatOffset(toLocal.Offset)}",
                offsetChange = $"{FormatOffset(fromLocal.Offset)} -> {FormatOffset(toLocal.Offset)}"
            };
        }
    }
}
