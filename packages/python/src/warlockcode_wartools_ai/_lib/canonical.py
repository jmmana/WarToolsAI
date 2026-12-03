from __future__ import annotations

import hashlib
import json
import math
import re
from decimal import Decimal
from typing import Any, Dict

_LONE = re.compile(r"[\ud800-\udfff]")


def _err(message: str) -> Exception:
    from ..tools import ToolExecutionError  # lazy: avoids circular import

    return ToolExecutionError("INVALID_INPUT", message)


def _json_str(s: str) -> str:
    out = json.dumps(s, ensure_ascii=False)
    return _LONE.sub(lambda m: "\\u%04x" % ord(m.group()), out)


def _es_number(v: float) -> str:
    if not math.isfinite(v):
        raise _err("Non-finite number cannot be canonicalized.")
    if v == 0:
        return "0"
    sign = "-" if v < 0 else ""
    _, digit_tuple, exp = Decimal(repr(abs(v))).as_tuple()
    digits = "".join(str(d) for d in digit_tuple)
    stripped = digits.rstrip("0")
    exp += len(digits) - len(stripped)
    digits = stripped
    k = len(digits)
    n = k + exp
    if k <= n <= 21:
        body = digits + "0" * (n - k)
    elif 0 < n <= 21:
        body = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        body = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        es = ("+" if e >= 0 else "-") + str(abs(e))
        body = digits + "e" + es if k == 1 else digits[0] + "." + digits[1:] + "e" + es
    return sign + body


def canonicalize(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        if abs(value) > 9007199254740992:
            return _es_number(float(value))
        return str(value)
    if isinstance(value, float):
        return _es_number(value)
    if isinstance(value, str):
        return _json_str(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize(v) for v in value) + "]"
    if isinstance(value, dict):
        keys = sorted(value.keys(), key=lambda k: str(k).encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(_json_str(str(k)) + ":" + canonicalize(value[k]) for k in keys) + "}"
    raise _err("Unsupported value type for canonical JSON.")


def args_hash(data: Dict[str, Any]) -> str:
    copy = {k: v for k, v in (data or {}).items() if k not in ("sessionId", "approvalId")}
    return hashlib.sha256(canonicalize(copy).encode("utf-8")).hexdigest()[:16]
