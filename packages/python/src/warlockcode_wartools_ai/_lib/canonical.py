from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any, Dict, NoReturn

# JS numbers are IEEE doubles; .NET reads numbers with GetDouble(). Integers beyond 2^53 must be rounded the same way.
_MAX_SAFE_INT = 2**53
_SURROGATES = re.compile("[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]")


def _invalid(message: str) -> NoReturn:
    # Lazy import: _lib must not import the tools facade at module load time (circular import).
    from ..tools import ToolExecutionError

    raise ToolExecutionError("INVALID_INPUT", message)


def _es_float(v: float) -> str:
    """ECMAScript Number::toString from Python's shortest round-trip repr (same algorithm as .NET CanonicalJson.Number)."""
    if math.isnan(v) or math.isinf(v):
        _invalid("Non-finite number cannot be canonicalized.")
    if v == 0:
        return "0"
    neg = v < 0
    mant, _, exp = repr(abs(v)).partition("e")
    e = int(exp) if exp else 0
    ip, _, fp = mant.partition(".")
    digits = ip + fp
    n = len(ip) + e
    stripped = digits.lstrip("0")
    n -= len(digits) - len(stripped)
    digits = stripped.rstrip("0") or "0"
    k = len(digits)
    if k <= n <= 21:
        body = digits + "0" * (n - k)
    elif 0 < n <= 21:
        body = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        body = "0." + "0" * (-n) + digits
    else:
        ee = n - 1
        es = ("+" if ee >= 0 else "-") + str(abs(ee))
        body = digits + "e" + es if k == 1 else digits[0] + "." + digits[1:] + "e" + es
    return "-" + body if neg else body


def _num(v: Any) -> str:
    if isinstance(v, int):
        if abs(v) <= _MAX_SAFE_INT:
            return str(v)
        try:
            v = float(v)
        except OverflowError:
            _invalid("Non-finite number cannot be canonicalized.")
    return _es_float(float(v))


def _fix_surrogates(m: "re.Match[str]") -> str:
    t = m.group()
    if len(t) == 2:
        return chr(0x10000 + ((ord(t[0]) - 0xD800) << 10) + (ord(t[1]) - 0xDC00))
    return "\\u%04x" % ord(t)


def _str(s: str) -> str:
    # Same as JSON.stringify / .NET writer: no non-ASCII escaping, lone surrogates escaped as lowercase \uXXXX.
    return _SURROGATES.sub(_fix_surrogates, json.dumps(s, ensure_ascii=False))


def canonicalize(value: Any) -> str:
    """Canonical JSON (JCS-style): keys sorted by UTF-16 code units, ES number format, no non-ASCII escaping."""
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, str):
        return _str(value)
    if isinstance(value, (int, float)):
        return _num(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize(x) for x in value) + "]"
    if isinstance(value, dict):
        keys = sorted(value.keys(), key=lambda k: str(k).encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(_str(str(k)) + ":" + canonicalize(value[k]) for k in keys) + "}"
    _invalid("Unsupported value type for canonical JSON.")


def args_hash(inp: Dict[str, Any]) -> str:
    """sha256(canon(args without sessionId/approvalId)) first 16 hex chars."""
    copy = {k: v for k, v in (inp or {}).items() if k not in ("sessionId", "approvalId")}
    return hashlib.sha256(canonicalize(copy).encode("utf-8", "surrogatepass")).hexdigest()[:16]
