from __future__ import annotations

from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .._lib.timekit import format_iso_date, parse_iso_date, weekday_iso

MAX_SPAN_DAYS = 36500
MAX_ADD = 10000
MAX_HOLIDAYS = 1000


def _bad(msg: str) -> ToolExecutionError:
    return ToolExecutionError("INVALID_INPUT", msg)


def _date_arg(v: Any, name: str) -> int:
    if not isinstance(v, str):
        raise _bad(f"{name} must be a YYYY-MM-DD string.")
    d = parse_iso_date(v)
    if d is None:
        raise _bad(f"{name} must be a valid YYYY-MM-DD date.")
    return d


def _is_int(v: Any) -> bool:
    if isinstance(v, bool):
        return False
    if isinstance(v, int):
        return True
    return isinstance(v, float) and v == int(v)


def business_days(ctx: Any) -> Dict[str, Any]:
    inp = ctx.input
    start = _date_arg(inp.get("start"), "start")
    has_end = inp.get("end") is not None
    has_add = inp.get("add") is not None
    if has_end == has_add:
        raise _bad("Provide exactly one of end or add.")

    weekend = {6, 7}
    if inp.get("weekend") is not None:
        raw = inp["weekend"]
        if not isinstance(raw, list):
            raise _bad("weekend must be an array of ISO weekdays 1-7.")
        weekend = set()
        for w in raw:
            if not _is_int(w) or int(w) < 1 or int(w) > 7:
                raise _bad("weekend must contain integers 1-7.")
            weekend.add(int(w))
        if len(weekend) >= 7:
            raise _bad("weekend cannot cover every weekday.")
    holidays = set()
    if inp.get("holidays") is not None:
        hs = inp["holidays"]
        if not isinstance(hs, list):
            raise _bad("holidays must be an array of YYYY-MM-DD strings.")
        if len(hs) > MAX_HOLIDAYS:
            raise _bad(f"holidays supports at most {MAX_HOLIDAYS} entries.")
        for i, h in enumerate(hs):
            holidays.add(_date_arg(h, f"holidays[{i}]"))

    def is_business(d: int) -> bool:
        return weekday_iso(d) not in weekend and d not in holidays

    if has_end:
        end = _date_arg(inp.get("end"), "end")
        if "inclusive" in inp and inp["inclusive"] is not None and not isinstance(inp["inclusive"], bool):
            raise _bad("inclusive must be a boolean.")
        inclusive = inp.get("inclusive") is True
        if abs(end - start) > MAX_SPAN_DAYS:
            raise _bad(f"Range exceeds {MAX_SPAN_DAYS} days.")
        lo, hi = min(start, end), max(start, end)
        last = hi if inclusive else hi - 1
        count = sum(1 for d in range(lo, last + 1) if is_business(d))
        return {
            "start": format_iso_date(start),
            "end": format_iso_date(end),
            "inclusive": inclusive,
            "businessDays": count if end >= start else -count,
            "calendarDays": end - start,
        }

    if inp.get("inclusive") is not None:
        raise _bad("inclusive only applies with end.")
    add = inp.get("add")
    if not _is_int(add):
        raise _bad("add must be an integer.")
    n = int(add)
    if abs(n) > MAX_ADD:
        raise _bad(f"add must be within +/-{MAX_ADD}.")
    step = 1 if n >= 0 else -1
    remaining = abs(n)
    cur = start
    while remaining > 0:
        cur += step
        if is_business(cur):
            remaining -= 1
    return {
        "start": format_iso_date(start),
        "added": n,
        "result": format_iso_date(cur),
        "resultWeekday": weekday_iso(cur),
        "calendarDays": cur - start,
    }


HANDLERS = {"time.business_days": business_days}
