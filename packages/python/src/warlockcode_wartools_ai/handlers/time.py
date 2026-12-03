from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .._lib.common import clean_number, format_in_timezone, parse_iso_datetime
from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def time_now(ctx: ToolContext) -> Any:
    inp = ctx.input
    tz = inp.get("timezone") if isinstance(inp.get("timezone"), str) and inp.get("timezone") else "UTC"
    now = datetime.now(timezone.utc)
    fmt = format_in_timezone(now, tz)
    return {
        "iso": fmt["iso"],
        "unixMs": int(now.timestamp() * 1000),
        "date": fmt["date"],
        "time": fmt["time"],
        "weekday": fmt["weekday"],
        "timezone": tz,
    }


def time_diff(ctx: ToolContext) -> Any:
    inp = ctx.input
    start_dt = parse_iso_datetime(str(inp.get("start") or ""))
    end_dt = parse_iso_datetime(str(inp.get("end") or ""))
    diff_sec_float = (end_dt - start_dt).total_seconds()
    total_seconds = round(diff_sec_float)
    total_hours = clean_number(round(diff_sec_float / 3600.0, 4))
    total_days = clean_number(round(diff_sec_float / 86400.0, 4))
    abs_sec = abs(total_seconds)
    d, rem = divmod(abs_sec, 86400)
    h, rem = divmod(rem, 3600)
    m, s = divmod(rem, 60)
    sign = "-" if total_seconds < 0 else ""
    return {
        "totalSeconds": total_seconds,
        "totalHours": total_hours,
        "totalDays": total_days,
        "humanReadable": f"{sign}{d}d {h}h {m}m {s}s",
    }


def time_add(ctx: ToolContext) -> Any:
    inp = ctx.input
    try:
        amount = int(inp.get("amount"))  # type: ignore[arg-type]
    except Exception:
        raise ToolExecutionError("INVALID_INPUT", "amount must be a number.")
    unit = str(inp.get("unit") or "")
    base = parse_iso_datetime(str(inp["baseDate"])) if inp.get("baseDate") else datetime.now(timezone.utc)
    if unit == "minutes":
        result = base + timedelta(minutes=amount)
    elif unit == "hours":
        result = base + timedelta(hours=amount)
    elif unit == "days":
        result = base + timedelta(days=amount)
    elif unit == "weeks":
        result = base + timedelta(weeks=amount)
    elif unit == "months":
        month = base.month - 1 + amount
        year = base.year + month // 12
        month = month % 12 + 1
        day = min(base.day, 28)
        result = base.replace(year=year, month=month, day=day)
    else:
        raise ToolExecutionError("INVALID_INPUT", "unit must be minutes, hours, days, weeks, or months.")
    tz = inp.get("timezone") if isinstance(inp.get("timezone"), str) and inp.get("timezone") else "UTC"
    fmt = format_in_timezone(result, tz)
    return {"resultIso": fmt["iso"], "resultDate": fmt["date"], "weekday": fmt["weekday"]}


def time_convert_tz(ctx: ToolContext) -> Any:
    inp = ctx.input
    dt_raw = str(inp.get("dateTime") or "")
    from_tz = str(inp.get("fromTimezone") or "UTC")
    to_tz = str(inp.get("toTimezone") or "UTC")
    if not dt_raw:
        raise ToolExecutionError("INVALID_INPUT", "dateTime is required.")
    if re.search(r"([Zz]|[+-]\d{2}:?\d{2})$", dt_raw):
        instant = parse_iso_datetime(dt_raw)
    else:
        naive = datetime.fromisoformat(dt_raw.replace(" ", "T"))
        try:
            instant = naive.replace(tzinfo=ZoneInfo(from_tz))
        except ZoneInfoNotFoundError:
            raise ToolExecutionError("INVALID_TIMEZONE", f'Unknown IANA timezone "{from_tz}".')
    from_info = format_in_timezone(instant, from_tz)
    to_info = format_in_timezone(instant, to_tz)
    return {"convertedIso": to_info["iso"], "offsetChange": f"{from_info['offsetIso']} -> {to_info['offsetIso']}"}


HANDLERS: Dict[str, Handler] = {
    "time.now": time_now,
    "time.diff": time_diff,
    "time.add": time_add,
    "time.convert_tz": time_convert_tz,
}
