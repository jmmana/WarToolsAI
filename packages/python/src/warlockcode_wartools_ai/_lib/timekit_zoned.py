from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Dict, Tuple

from .errors import ToolExecutionError

# Zoned / DST half of TimeKit (PLAN A10): civil arithmetic, strict ISO parsing, wall<->instant.

MS_DAY = 86400000
_ISO = re.compile(
    r'([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:[.][0-9]{1,9})?)?(Z|[+-][0-9]{2}:[0-9]{2})'
)


def days_from_civil(y: int, m: int, d: int) -> int:
    y -= 1 if m <= 2 else 0
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def civil_from_days(z: int) -> Tuple[int, int, int]:
    z += 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    y = yoe + era * 400
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d = doy - (153 * mp + 2) // 5 + 1
    m = mp + 3 if mp < 10 else mp - 9
    return (y + 1 if m <= 2 else y), m, d


def days_in_month(y: int, m: int) -> int:
    if m == 2:
        return 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28
    return 30 if m in (4, 6, 9, 11) else 31


def resolve_zone(name: str) -> Any:
    """Resolve an IANA zone. Unknown zone -> INVALID_INPUT; missing tz database -> explicit error."""
    if name == 'UTC':
        return timezone.utc
    try:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    except ImportError:
        raise ToolExecutionError('INTERNAL_ERROR', 'IANA timezone support (zoneinfo) is unavailable on this host.')
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, KeyError, OSError):
        raise ToolExecutionError('INVALID_INPUT', 'Unknown timezone "' + name + '".')


def zone_offset_ms(tz: Any, t: int) -> int:
    dt = datetime.fromtimestamp(t // 1000, tz)
    return int(dt.utcoffset().total_seconds()) * 1000


def zoned_local_to_instant(tz: Any, wall: int) -> int:
    """Wall time (as UTC ms) in tz -> instant. Gap: previous offset; ambiguous: first occurrence."""
    oa = zone_offset_ms(tz, wall - MS_DAY)
    ob = zone_offset_ms(tz, wall + MS_DAY)
    cands = [oa] if oa == ob else [oa, ob]
    valid = [wall - o for o in cands if zone_offset_ms(tz, wall - o) == o]
    if not valid:
        return wall - oa
    return min(valid)


def instant_to_local(tz: Any, t: int) -> Dict[str, int]:
    off = zone_offset_ms(tz, t)
    local = t + off
    day = local // MS_DAY
    rem = local - day * MS_DAY
    y, mo, d = civil_from_days(day)
    return {
        'year': y, 'month': mo, 'day': d,
        'hour': rem // 3600000,
        'minute': (rem % 3600000) // 60000,
        'second': (rem % 60000) // 1000,
        'offsetMs': off,
    }


def format_local_iso(p: Dict[str, int]) -> str:
    off = p['offsetMs']
    om = round(abs(off) / 60000)
    sign = '-' if off < 0 else '+'
    return '%04d-%02d-%02dT%02d:%02d:%02d%s%02d:%02d' % (
        p['year'], p['month'], p['day'], p['hour'], p['minute'], p['second'], sign, om // 60, om % 60)


def parse_iso_instant(s: str, label: str) -> int:
    m = _ISO.fullmatch(s)
    if not m:
        raise ToolExecutionError('INVALID_INPUT', label + ' must be an ISO-8601 date-time with a UTC offset.')
    y, mo, d, h, mi = int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4)), int(m.group(5))
    sec = int(m.group(6)) if m.group(6) else 0
    if mo < 1 or mo > 12 or d < 1 or d > days_in_month(y, mo) or h > 23 or mi > 59 or sec > 59:
        raise ToolExecutionError('INVALID_INPUT', label + ' is not a valid date-time.')
    off = 0
    z = m.group(7)
    if z != 'Z':
        oh, om = int(z[1:3]), int(z[4:6])
        if oh > 23 or om > 59:
            raise ToolExecutionError('INVALID_INPUT', label + ' has an invalid offset.')
        off = (-1 if z[0] == '-' else 1) * (oh * 60 + om)
    return days_from_civil(y, mo, d) * MS_DAY + h * 3600000 + mi * 60000 + sec * 1000 - off * 60000
