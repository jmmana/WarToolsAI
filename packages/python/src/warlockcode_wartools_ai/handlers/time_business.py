from __future__ import annotations

from typing import Any, Dict, Tuple

from .._lib.errors import ToolExecutionError
from .context import ToolContext

MAX_SPAN_DAYS = 36600
MAX_ADD = 10000
MAX_ITER = 200000
MAX_HOLIDAYS = 1000


def _bad(msg: str) -> ToolExecutionError:
    return ToolExecutionError("INVALID_INPUT", msg, True)


def _is_digits(s: str) -> bool:
    return len(s) > 0 and all("0" <= c <= "9" for c in s)


def _is_leap(y: int) -> bool:
    return (y % 4 == 0 and y % 100 != 0) or y % 400 == 0


def _dim(y: int, m: int) -> int:
    if m == 2:
        return 29 if _is_leap(y) else 28
    return 30 if m in (4, 6, 9, 11) else 31


def _days_from_civil(y0: int, m: int, d: int) -> int:
    y = y0 - 1 if m <= 2 else y0
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def _civil_from_days(z0: int) -> Tuple[int, int, int]:
    z = z0 + 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    y = yoe + era * 400
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d = doy - (153 * mp + 2) // 5 + 1
    m = mp + 3 if mp < 10 else mp - 9
    return (y + 1 if m <= 2 else y, m, d)


def _iso_weekday(days: int) -> int:
    return ((days + 3) % 7) + 1


def _fmt(days: int) -> str:
    y, m, d = _civil_from_days(days)
    return f"{y:04d}-{m:02d}-{d:02d}"


def _parse_date(v: Any, field: str) -> int:
    if not isinstance(v, str):
        raise _bad(f"{field} must be an ISO date string")
    s = v.strip()
    if len(s) < 10 or (len(s) > 10 and s[10] not in ("T", " ")):
        raise _bad(f"{field} must be YYYY-MM-DD or ISO datetime")
    ys, ms, ds = s[0:4], s[5:7], s[8:10]
    if not (_is_digits(ys) and _is_digits(ms) and _is_digits(ds)) or s[4] != "-" or s[7] != "-":
        raise _bad(f"{field} must be YYYY-MM-DD or ISO datetime")
    y, m, d = int(ys), int(ms), int(ds)
    if y < 1 or m < 1 or m > 12 or d < 1 or d > _dim(y, m):
        raise _bad(f"{field} is not a valid calendar date")
    return _days_from_civil(y, m, d)


def _is_int(v: Any) -> bool:
    if isinstance(v, bool):
        return False
    if isinstance(v, int):
        return True
    return isinstance(v, float) and v == int(v) if isinstance(v, float) and v == v and abs(v) != float("inf") else False


def _business_days(inp: Dict[str, Any]) -> Dict[str, Any]:
    has_end = inp.get("end") is not None
    has_add = inp.get("add") is not None
    if has_end == has_add:
        raise _bad('Provide exactly one of "end" or "add"')
    start = _parse_date(inp.get("start"), "start")

    weekend = set()
    raw_weekend = inp.get("weekend")
    if raw_weekend is not None:
        if not isinstance(raw_weekend, list):
            raise _bad("weekend must be an array of ISO weekdays 1-7")
        for w in raw_weekend:
            if not _is_int(w) or int(w) < 1 or int(w) > 7:
                raise _bad("weekend values must be integers 1-7")
            weekend.add(int(w))
        if len(weekend) >= 7:
            raise _bad("weekend cannot cover all 7 weekdays")
    else:
        weekend = {6, 7}

    holidays = set()
    raw_h = inp.get("holidays")
    if raw_h is not None:
        if not isinstance(raw_h, list):
            raise _bad("holidays must be an array of date strings")
        if len(raw_h) > MAX_HOLIDAYS:
            raise _bad(f"holidays supports at most {MAX_HOLIDAYS} entries")
        for h in raw_h:
            holidays.add(_parse_date(h, "holidays[]"))
    inclusive = inp.get("inclusive") is True

    def is_biz(d: int) -> bool:
        return _iso_weekday(d) not in weekend and d not in holidays

    if has_end:
        end = _parse_date(inp.get("end"), "end")
        if abs(end - start) > MAX_SPAN_DAYS:
            raise _bad(f"Date span exceeds {MAX_SPAN_DAYS} days")
        if end >= start:
            lo, hi, sign = start, (end if inclusive else end - 1), 1
        else:
            lo, hi, sign = end, (start if inclusive else start - 1), -1
        count = sum(1 for d in range(lo, hi + 1) if is_biz(d))
        return {
            "mode": "count",
            "startDate": _fmt(start),
            "endDate": _fmt(end),
            "businessDays": sign * count,
            "calendarDays": end - start,
            "endWeekday": _iso_weekday(end),
        }

    add = inp.get("add")
    if not _is_int(add):
        raise _bad("add must be an integer")
    add = int(add)
    if abs(add) > MAX_ADD:
        raise _bad(f"add must be within +/-{MAX_ADD}")
    step = -1 if add < 0 else 1
    remaining = abs(add)
    cur = start
    it = 0
    while remaining > 0:
        cur += step
        it += 1
        if it > MAX_ITER:
            raise _bad("Could not find enough business days")
        if is_biz(cur):
            remaining -= 1
    return {
        "mode": "add",
        "startDate": _fmt(start),
        "endDate": _fmt(cur),
        "businessDays": add,
        "calendarDays": cur - start,
        "endWeekday": _iso_weekday(cur),
    }


def _handler(ctx: ToolContext) -> Any:
    return _business_days(ctx.input)


HANDLERS = {"time.business_days": _handler}
