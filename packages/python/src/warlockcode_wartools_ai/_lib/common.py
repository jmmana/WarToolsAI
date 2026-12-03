from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .errors import ToolExecutionError


def clean_number(v: float) -> Any:
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def format_in_timezone(dt: datetime, tz_name: str) -> Dict[str, str]:
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        raise ToolExecutionError("INVALID_TIMEZONE", f'Unknown IANA timezone "{tz_name}".')
    local_dt = dt.astimezone(tz)
    offset = local_dt.utcoffset() or timedelta(0)
    total_mins = int(offset.total_seconds() // 60)
    if total_mins == 0:
        offset_iso = "Z"
    else:
        sign = "+" if total_mins >= 0 else "-"
        abs_m = abs(total_mins)
        offset_iso = f"{sign}{abs_m // 60:02d}:{abs_m % 60:02d}"
    date_str = local_dt.strftime("%Y-%m-%d")
    time_str = local_dt.strftime("%H:%M:%S")
    weekday = local_dt.strftime("%A")
    return {
        "iso": f"{date_str}T{time_str}{offset_iso}",
        "date": date_str,
        "time": time_str,
        "weekday": weekday,
        "offsetIso": offset_iso,
    }


def parse_iso_datetime(raw: str) -> datetime:
    if not raw or not isinstance(raw, str):
        raise ToolExecutionError("INVALID_INPUT", "Timestamp must be a valid ISO-8601 string.")
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        raise ToolExecutionError("INVALID_INPUT", f'Invalid ISO-8601 timestamp "{raw}".')
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt
