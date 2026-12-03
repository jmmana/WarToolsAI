"""TimeKit (A10): strict ISO date parsing and civil-calendar arithmetic (no datetime, no timezones)."""
from __future__ import annotations

import re
from typing import Optional, Tuple

_DATE_RE = re.compile(r"^([0-9]{4})-([0-9]{2})-([0-9]{2})$")


def is_leap(y: int) -> bool:
    return (y % 4 == 0 and y % 100 != 0) or y % 400 == 0


def days_in_month(y: int, m: int) -> int:
    if m == 2:
        return 29 if is_leap(y) else 28
    return 30 if m in (4, 6, 9, 11) else 31


def days_from_civil(y: int, m: int, d: int) -> int:
    if m <= 2:
        y -= 1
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
    return (y + 1 if m <= 2 else y, m, d)


def parse_iso_date(s: str) -> Optional[int]:
    mt = _DATE_RE.match(s)
    if not mt or s.endswith("\n"):
        return None
    y, m, d = int(mt.group(1)), int(mt.group(2)), int(mt.group(3))
    if m < 1 or m > 12 or d < 1 or d > days_in_month(y, m):
        return None
    return days_from_civil(y, m, d)


def format_iso_date(days: int) -> str:
    y, m, d = civil_from_days(days)
    return f"{y:04d}-{m:02d}-{d:02d}"


def weekday_iso(days: int) -> int:
    return ((days + 3) % 7) + 1
