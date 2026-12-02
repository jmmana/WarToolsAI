from __future__ import annotations

import base64
import csv
import hashlib
import html as html_lib
import ipaddress
import json
import math
import os
import re
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .models import SecurityConfig
from .stores import KvStore, TraceSink


class ToolExecutionError(Exception):
    def __init__(self, code: str, message: str, recoverable: bool = True) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.recoverable = recoverable


def _is_private_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return bool(ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_reserved)


def _domain_matches(hostname: str, patterns: List[str]) -> bool:
    host = hostname.lower()
    for pat in patterns:
        clean = pat.strip().lower()
        if not clean:
            continue
        if clean == "*":
            return True
        if host == clean or host.endswith(f".{clean}"):
            return True
    return False


class _RedirectStop(Exception):
    def __init__(self, location: str) -> None:
        self.location = location


class _NoAutoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        raise _RedirectStop(headers.get("Location") or newurl)


def _safe_fetch_text(
    raw_url: str,
    security: SecurityConfig,
    headers: Optional[Dict[str, Any]] = None,
    override_timeout_ms: Optional[float] = None,
) -> Dict[str, Any]:
    try:
        parsed = urllib.parse.urlparse(raw_url)
    except Exception:
        raise ToolExecutionError("INVALID_INPUT", "Provided URL is not valid.")

    if not parsed.scheme or not parsed.netloc:
        raise ToolExecutionError("INVALID_INPUT", "Provided URL is not valid.")

    timeout_ms = min(float(override_timeout_ms or security.timeout_ms or 10000), 15000.0)
    timeout_sec = max(0.01, timeout_ms / 1000.0)
    current_url = raw_url
    opener = urllib.request.build_opener(_NoAutoRedirectHandler())

    for _ in range(4):
        p = urllib.parse.urlparse(current_url)
        if p.scheme not in ("http", "https"):
            raise ToolExecutionError("UNSUPPORTED_PROTOCOL", "Only http and https URLs are permitted.")

        host = (p.hostname or "").lower()
        if security.http_block_domains and _domain_matches(host, security.http_block_domains):
            raise ToolExecutionError("DOMAIN_NOT_ALLOWED", f'Domain "{host}" is explicitly blocklisted.')
        if not _domain_matches(host, security.http_allow_domains):
            raise ToolExecutionError("DOMAIN_NOT_ALLOWED", f'Domain "{host}" is not in security.httpAllowDomains.')

        allow_test_loopback = bool(security.allow_private_test_loopback)
        is_literal_ip = False
        try:
            ipaddress.ip_address(host)
            is_literal_ip = True
        except ValueError:
            is_literal_ip = False

        if is_literal_ip:
            if _is_private_ip(host) and not (allow_test_loopback and host in ("127.0.0.1", "::1")):
                raise ToolExecutionError("PRIVATE_NETWORK_BLOCKED", "Private or loopback IP targets are blocked.")
        else:
            try:
                infos = socket.getaddrinfo(host, None)
                ips = {info[4][0] for info in infos if info[4]}
            except socket.gaierror:
                raise ToolExecutionError("DNS_RESOLUTION_FAILED", f'Could not resolve hostname "{host}".')
            if not ips:
                raise ToolExecutionError("DNS_RESOLUTION_FAILED", f'Could not resolve hostname "{host}".')
            if any(_is_private_ip(ip) for ip in ips):
                raise ToolExecutionError("PRIVATE_NETWORK_BLOCKED", "Target resolved to a private or loopback IP.")

        req_headers = {"User-Agent": "WarToolsAI/0.1"}
        if isinstance(headers, dict):
            for k, v in headers.items():
                req_headers[str(k)] = str(v)

        req = urllib.request.Request(current_url, headers=req_headers, method="GET")
        try:
            with opener.open(req, timeout=timeout_sec) as resp:
                max_bytes = max(security.max_output_chars * 4, 64000)
                raw_bytes = resp.read(max_bytes + 1)[:max_bytes]
                content_type = resp.headers.get("Content-Type") or "text/plain"
                return {
                    "statusCode": int(resp.status),
                    "contentType": content_type,
                    "body": raw_bytes.decode("utf-8", errors="replace"),
                    "finalUrl": current_url,
                }
        except _RedirectStop as redir:
            if not redir.location:
                raise ToolExecutionError("REDIRECT_ERROR", "Redirect response missing Location header.")
            current_url = urllib.parse.urljoin(current_url, redir.location)
            continue
        except urllib.error.URLError as err:
            if isinstance(err.reason, (socket.timeout, TimeoutError)) or "timed out" in str(err.reason).lower():
                raise ToolExecutionError("TIMEOUT", f"HTTP request exceeded {int(timeout_ms)}ms timeout.")
            raise ToolExecutionError("HTTP_REQUEST_FAILED", str(err.reason))
        except (socket.timeout, TimeoutError):
            raise ToolExecutionError("TIMEOUT", f"HTTP request exceeded {int(timeout_ms)}ms timeout.")
        except ToolExecutionError:
            raise
        except Exception as exc:
            if "timed out" in str(exc).lower():
                raise ToolExecutionError("TIMEOUT", f"HTTP request exceeded {int(timeout_ms)}ms timeout.")
            raise ToolExecutionError("HTTP_REQUEST_FAILED", str(exc))

    raise ToolExecutionError("TOO_MANY_REDIRECTS", "Exceeded maximum allowed redirects.")


def _resolve_sandbox_path(fs_root: str, relative_path: str = ".", for_write: bool = False) -> Tuple[str, str, str]:
    rel_input = relative_path or "."
    if "\x00" in rel_input:
        raise ToolExecutionError("SANDBOX_PATH_DENIED", "Null bytes are not permitted in sandbox paths.")
    if os.path.isabs(rel_input):
        raise ToolExecutionError("SANDBOX_PATH_DENIED", "Absolute paths are not permitted inside sandbox.")

    root_candidate = os.path.abspath(fs_root or "./workspace")
    os.makedirs(root_candidate, exist_ok=True)
    real_root = os.path.realpath(root_candidate)
    candidate = os.path.abspath(os.path.join(real_root, rel_input))
    initial_rel = os.path.relpath(candidate, real_root)

    if initial_rel.startswith("..") or os.path.isabs(initial_rel):
        raise ToolExecutionError("SANDBOX_PATH_DENIED", "Requested path escapes configured fsRoot.")

    check_path = candidate
    missing: List[str] = []
    while True:
        if os.path.lexists(check_path):
            if os.path.islink(check_path) and not os.path.exists(check_path):
                raise ToolExecutionError("SANDBOX_PATH_DENIED", "Symlink target escapes configured fsRoot.")
            real_checked = os.path.realpath(check_path)
            rel_real = os.path.relpath(real_checked, real_root)
            if rel_real.startswith("..") or os.path.isabs(rel_real):
                raise ToolExecutionError("SANDBOX_PATH_DENIED", "Symlink target escapes configured fsRoot.")
            target = os.path.join(real_checked, *reversed(missing)) if missing else real_checked
            display_rel = "." if initial_rel == "." else initial_rel.replace("\\", "/")
            return real_root, target, display_rel
        parent = os.path.dirname(check_path)
        if parent == check_path:
            raise ToolExecutionError("SANDBOX_PATH_DENIED", "Invalid sandbox path.")
        missing.append(os.path.basename(check_path))
        check_path = parent


# filePattern semantics (identical in Node/Python/.NET): optional simple glob matched against the file's
# path relative to the search directory (resolved relativePath), '/' separators, case-sensitive.
# Tokens: '*' (any chars except '/'), '?' (one char except '/'), '**' (any chars incl. '/'; '**' + '/'
# also matches zero dirs). Everything else is literal. A pattern without '/' matches the base filename only.
# Matched with an O(pattern*path) DP (never compiled to a regex, so no ReDoS). Invalid: non-string, empty,
# >256 chars, NUL, backslash, '..' segment, leading '/'.
def _validate_file_pattern(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise ToolExecutionError("INVALID_INPUT", "filePattern must be a string.")
    if raw == "":
        raise ToolExecutionError("INVALID_INPUT", "filePattern must not be empty.")
    if len(raw) > 256:
        raise ToolExecutionError("INVALID_INPUT", "filePattern must be at most 256 characters.")
    if "\0" in raw or "\\" in raw:
        raise ToolExecutionError("INVALID_INPUT", "filePattern contains forbidden characters.")
    if raw.startswith("/") or ".." in raw.split("/"):
        raise ToolExecutionError("INVALID_INPUT", 'filePattern must be relative and must not contain ".." segments.')
    return raw


def _match_file_pattern(pattern: str, rel_path: str) -> bool:
    subject = rel_path if "/" in pattern else rel_path.rsplit("/", 1)[-1]
    toks: List[Any] = []  # (kind, char): L literal, Q '?', S '*', D '**', X '**/'
    i = 0
    while i < len(pattern):
        c = pattern[i]
        if c == "*" and pattern[i + 1 : i + 2] == "*":
            if pattern[i + 2 : i + 3] == "/":
                toks.append(("X", ""))
                i += 3
            else:
                toks.append(("D", ""))
                i += 2
            continue
        toks.append(("S", "") if c == "*" else ("Q", "") if c == "?" else ("L", c))
        i += 1
    m = len(subject)
    nxt = [False] * (m + 1)
    nxt[m] = True
    for kind, ch in reversed(toks):
        cur = [False] * (m + 1)
        e = False
        for j in range(m, -1, -1):
            if kind == "L":
                cur[j] = j < m and subject[j] == ch and nxt[j + 1]
            elif kind == "Q":
                cur[j] = j < m and subject[j] != "/" and nxt[j + 1]
            elif kind == "S":
                cur[j] = nxt[j] or (j < m and subject[j] != "/" and cur[j + 1])
            elif kind == "D":
                cur[j] = nxt[j] or (j < m and cur[j + 1])
            else:
                e = j < m and ((subject[j] == "/" and nxt[j + 1]) or e)
                cur[j] = nxt[j] or e
        nxt = cur
    return nxt[0]


# Offsets are minute-precision; pre-standard-time (LMT) sub-minute offsets are not normalized across runtimes.
def _format_in_timezone(dt: datetime, tz_name: str) -> Dict[str, str]:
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
    weekday = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][local_dt.weekday()]
    return {
        "iso": f"{date_str}T{time_str}{offset_iso}",
        "date": date_str,
        "time": time_str,
        "weekday": weekday,
        "offsetIso": offset_iso,
    }


def _parse_iso_datetime(raw: str) -> datetime:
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


def _evaluate_math_ast(expression: str) -> float:
    src = expression.strip()
    if not src:
        raise ToolExecutionError("EXPRESSION_ERROR", "Expression cannot be empty.")
    pos = 0

    def skip_ws() -> None:
        nonlocal pos
        while pos < len(src) and src[pos].isspace():
            pos += 1

    def peek() -> Optional[str]:
        skip_ws()
        return src[pos] if pos < len(src) else None

    def parse_expression() -> float:
        return parse_add_sub()

    def parse_add_sub() -> float:
        left = parse_mul_div()
        while True:
            ch = peek()
            if ch == "+":
                nonlocal pos
                pos += 1
                left += parse_mul_div()
            elif ch == "-":
                pos += 1
                left -= parse_mul_div()
            else:
                break
        return left

    def parse_mul_div() -> float:
        nonlocal pos
        left = parse_power()
        while True:
            ch = peek()
            if ch == "*":
                pos += 1
                left *= parse_power()
            elif ch == "/":
                pos += 1
                d = parse_power()
                if d == 0:
                    raise ToolExecutionError("DIVISION_BY_ZERO", "Division by zero.")
                left /= d
            elif ch == "%":
                pos += 1
                d = parse_power()
                if d == 0:
                    raise ToolExecutionError("DIVISION_BY_ZERO", "Modulo by zero.")
                left %= d
            else:
                break
        return left

    def parse_power() -> float:
        nonlocal pos
        base = parse_unary()
        if peek() == "^":
            pos += 1
            return math.pow(base, parse_power())
        return base

    def parse_unary() -> float:
        nonlocal pos
        ch = peek()
        if ch == "-":
            pos += 1
            return -parse_unary()
        if ch == "+":
            pos += 1
            return parse_unary()
        return parse_primary()

    def parse_primary() -> float:
        nonlocal pos
        ch = peek()
        if ch == "(":
            pos += 1
            val = parse_expression()
            if peek() != ")":
                raise ToolExecutionError("EXPRESSION_ERROR", "Missing closing parenthesis.")
            pos += 1
            return val
        if ch is not None and (ch.isdigit() or ch == "."):
            start = pos
            while pos < len(src) and (src[pos].isdigit() or src[pos] == "."):
                pos += 1
            try:
                return float(src[start:pos])
            except ValueError:
                raise ToolExecutionError("EXPRESSION_ERROR", "Invalid number literal.")
        if ch is not None and (ch.isalpha() or ch == "_"):
            start = pos
            while pos < len(src) and (src[pos].isalnum() or src[pos] == "_"):
                pos += 1
            ident = src[start:pos].lower()
            if ident == "pi":
                return math.pi
            if ident == "e":
                return math.e
            if peek() != "(":
                raise ToolExecutionError("EXPRESSION_ERROR", f'Unknown identifier "{ident}".')
            pos += 1
            args: List[float] = []
            if peek() != ")":
                while True:
                    args.append(parse_expression())
                    if peek() == ",":
                        pos += 1
                    else:
                        break
            if peek() != ")":
                raise ToolExecutionError("EXPRESSION_ERROR", f'Expected ")" after {ident}.')
            pos += 1
            if ident == "round":
                digits = int(args[1]) if len(args) > 1 else 0
                return round(args[0], digits)
            if ident == "ceil":
                return float(math.ceil(args[0]))
            if ident == "floor":
                return float(math.floor(args[0]))
            if ident == "sqrt":
                if args[0] < 0:
                    raise ToolExecutionError("EXPRESSION_ERROR", "sqrt input must be non-negative.")
                return math.sqrt(args[0])
            if ident == "abs":
                return abs(args[0])
            if ident == "min":
                return min(args)
            if ident == "max":
                return max(args)
            raise ToolExecutionError("EXPRESSION_ERROR", f'Unsupported function "{ident}".')
        raise ToolExecutionError("EXPRESSION_ERROR", f'Unexpected character "{ch or "EOF"}".')

    res = parse_expression()
    skip_ws()
    if pos < len(src):
        raise ToolExecutionError("EXPRESSION_ERROR", f'Unexpected token "{src[pos:]}".')
    return res


def _clean_number(v: float) -> Any:
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def _parse_csv_lines(csv_text: str, explicit_delimiter: Optional[str] = None) -> Tuple[List[str], List[Dict[str, Any]]]:
    lines = [l for l in csv_text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if l.strip()]
    if not lines:
        return [], []
    delim = explicit_delimiter or ("\t" if "\t" in lines[0] else ";" if ";" in lines[0] else ",")
    reader = csv.reader(lines, delimiter=delim)
    parsed_rows = list(reader)
    headers = [h.strip() for h in parsed_rows[0]]
    rows: List[Dict[str, Any]] = []
    for raw_cols in parsed_rows[1:]:
        row: Dict[str, Any] = {}
        for idx, h in enumerate(headers):
            raw = raw_cols[idx].strip() if idx < len(raw_cols) else ""
            if raw == "":
                row[h] = None
            elif re.match(r"^-?\d+(\.\d+)?$", raw):
                row[h] = float(raw) if "." in raw else int(raw)
            elif raw in ("true", "false"):
                row[h] = raw == "true"
            else:
                row[h] = raw
        rows.append(row)
    return headers, rows


def _luhn_valid(digits: str) -> bool:
    total = 0
    alt = False
    for ch in reversed(digits):
        n = int(ch)
        if alt:
            n *= 2
            if n > 9:
                n -= 9
        total += n
        alt = not alt
    return total % 10 == 0


def _strip_html(raw_html: str) -> str:
    s = re.sub(r"<script[\s\S]*?</script>", " ", raw_html, flags=re.IGNORECASE)
    s = re.sub(r"<style[\s\S]*?</style>", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"<nav[\s\S]*?</nav>", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _html_to_markdown(raw_html: str, include_links: bool = True) -> Tuple[str, str]:
    title_match = re.search(r"<title[^>]*>([\s\S]*?)</title>", raw_html, flags=re.IGNORECASE)
    title = _strip_html(title_match.group(1)) if title_match else "Untitled"
    clean = re.sub(r"<script[\s\S]*?</script>", "", raw_html, flags=re.IGNORECASE)
    clean = re.sub(r"<style[\s\S]*?</style>", "", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<nav[\s\S]*?</nav>", "", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<h1[^>]*>([\s\S]*?)</h1>", r"\n# \1\n", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<h2[^>]*>([\s\S]*?)</h2>", r"\n## \1\n", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<h3[^>]*>([\s\S]*?)</h3>", r"\n### \1\n", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<li[^>]*>([\s\S]*?)</li>", r"\n- \1", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<p[^>]*>([\s\S]*?)</p>", r"\n\1\n", clean, flags=re.IGNORECASE)
    if include_links:
        clean = re.sub(r'<a[^>]*href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>', r"[\2](\1)", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<[^>]+>", "", clean)
    clean = html_lib.unescape(clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return title, clean


def _validate_json_schema_simple(data: Any, schema: Dict[str, Any], cur_path: str = "$") -> List[Dict[str, str]]:
    errors: List[Dict[str, str]] = []
    expected_type = schema.get("type")
    if expected_type:
        if data is None:
            actual = "null"
        elif isinstance(data, bool):
            actual = "boolean"
        elif isinstance(data, (int, float)):
            actual = "number"
        elif isinstance(data, str):
            actual = "string"
        elif isinstance(data, list):
            actual = "array"
        elif isinstance(data, dict):
            actual = "object"
        else:
            actual = type(data).__name__
        expected = "number" if expected_type == "integer" else expected_type
        if actual != expected:
            errors.append({"path": cur_path, "message": f"Expected {expected_type}, got {actual}"})
            return errors

    if isinstance(data, (int, float)) and not isinstance(data, bool):
        if "minimum" in schema and data < schema["minimum"]:
            errors.append({"path": cur_path, "message": f"Value {data} is less than minimum {schema['minimum']}"})
        if "maximum" in schema and data > schema["maximum"]:
            errors.append({"path": cur_path, "message": f"Value {data} exceeds maximum {schema['maximum']}"})
    if isinstance(data, str):
        if "minLength" in schema and len(data) < schema["minLength"]:
            errors.append({"path": cur_path, "message": f"Length must be >= {schema['minLength']}"})
        if "maxLength" in schema and len(data) > schema["maxLength"]:
            errors.append({"path": cur_path, "message": f"Length must be <= {schema['maxLength']}"})
    if isinstance(schema.get("enum"), list) and data not in schema["enum"]:
        errors.append({"path": cur_path, "message": f"Value must be one of: {', '.join(map(str, schema['enum']))}"})
    if isinstance(data, dict):
        for req_key in schema.get("required") or []:
            if req_key not in data or data[req_key] is None:
                errors.append({"path": f"{cur_path}.{req_key}", "message": "Required field is missing"})
        for k, prop_schema in (schema.get("properties") or {}).items():
            if k in data and isinstance(prop_schema, dict):
                errors.extend(_validate_json_schema_simple(data[k], prop_schema, f"{cur_path}.{k}"))
    return errors


def _query_json_path(root: Any, expr: str) -> List[Any]:
    clean = re.sub(r"^\$\.?", "", expr.strip())
    if not clean:
        return [root]
    tokens = [t for t in re.sub(r"\[(\d+|\*)\]", r".\1", clean).split(".") if t]
    current: List[Any] = [root]
    for tok in tokens:
        nxt: List[Any] = []
        for item in current:
            if tok == "*":
                if isinstance(item, list):
                    nxt.extend(item)
                elif isinstance(item, dict):
                    nxt.extend(item.values())
            elif tok.isdigit() and isinstance(item, list):
                idx = int(tok)
                if idx < len(item):
                    nxt.append(item[idx])
            elif isinstance(item, dict) and tok in item:
                nxt.append(item[tok])
        current = nxt
    return current


def dispatch_tool(
    tool_name: str,
    inp: Dict[str, Any],
    security: SecurityConfig,
    store: KvStore,
    trace_sink: TraceSink,
    catalog: List[Dict[str, Any]],
    active_tools: set[str],
) -> Any:
    session_id = inp.get("sessionId") if isinstance(inp.get("sessionId"), str) and inp.get("sessionId") else "default"

    if tool_name == "time.now":
        tz = inp.get("timezone") if isinstance(inp.get("timezone"), str) and inp.get("timezone") else "UTC"
        now = datetime.now(timezone.utc)
        fmt = _format_in_timezone(now, tz)
        return {
            "iso": fmt["iso"],
            "unixMs": int(now.timestamp() * 1000),
            "date": fmt["date"],
            "time": fmt["time"],
            "weekday": fmt["weekday"],
            "timezone": tz,
        }

    if tool_name == "time.diff":
        start_dt = _parse_iso_datetime(str(inp.get("start") or ""))
        end_dt = _parse_iso_datetime(str(inp.get("end") or ""))
        diff_sec_float = (end_dt - start_dt).total_seconds()
        total_seconds = round(diff_sec_float)
        total_hours = _clean_number(round(diff_sec_float / 3600.0, 4))
        total_days = _clean_number(round(diff_sec_float / 86400.0, 4))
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

    if tool_name == "time.add":
        try:
            amount = int(inp.get("amount"))  # type: ignore[arg-type]
        except Exception:
            raise ToolExecutionError("INVALID_INPUT", "amount must be a number.")
        unit = str(inp.get("unit") or "")
        base = _parse_iso_datetime(str(inp["baseDate"])) if inp.get("baseDate") else datetime.now(timezone.utc)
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
        fmt = _format_in_timezone(result, tz)
        return {"resultIso": fmt["iso"], "resultDate": fmt["date"], "weekday": fmt["weekday"]}

    if tool_name == "time.convert_tz":
        dt_raw = str(inp.get("dateTime") or "")
        from_tz = str(inp.get("fromTimezone") or "UTC")
        to_tz = str(inp.get("toTimezone") or "UTC")
        if not dt_raw:
            raise ToolExecutionError("INVALID_INPUT", "dateTime is required.")
        if re.search(r"([Zz]|[+-]\d{2}:?\d{2})$", dt_raw):
            instant = _parse_iso_datetime(dt_raw)
        else:
            naive = datetime.fromisoformat(dt_raw.replace(" ", "T"))
            try:
                instant = naive.replace(tzinfo=ZoneInfo(from_tz))
            except ZoneInfoNotFoundError:
                raise ToolExecutionError("INVALID_TIMEZONE", f'Unknown IANA timezone "{from_tz}".')
        from_info = _format_in_timezone(instant, from_tz)
        to_info = _format_in_timezone(instant, to_tz)
        return {"convertedIso": to_info["iso"], "offsetChange": f"{from_info['offsetIso']} -> {to_info['offsetIso']}"}

    if tool_name == "kv.set":
        key = str(inp.get("key") or "")
        if not key:
            raise ToolExecutionError("INVALID_INPUT", "key is required.")
        namespace = str(inp.get("namespace") or "default")
        ttl = inp.get("ttlSeconds")
        expires_at_ms = int(time.time() * 1000 + float(ttl) * 1000) if isinstance(ttl, (int, float)) and ttl > 0 else None
        store.set(
            session_id,
            namespace,
            key,
            {
                "value": inp.get("value"),
                "updatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "expiresAtMs": expires_at_ms,
            },
        )
        expires_iso = (
            datetime.fromtimestamp(expires_at_ms / 1000, tz=timezone.utc).isoformat().replace("+00:00", "Z")
            if expires_at_ms is not None
            else None
        )
        return {"key": key, "namespace": namespace, "expiresAt": expires_iso, "stored": True}

    if tool_name == "kv.get":
        key = str(inp.get("key") or "")
        if not key:
            raise ToolExecutionError("INVALID_INPUT", "key is required.")
        namespace = str(inp.get("namespace") or "default")
        entry = store.get(session_id, namespace, key)
        if not entry:
            return {"found": False, "key": key, "value": None, "updatedAt": None}
        return {"found": True, "key": key, "value": entry["value"], "updatedAt": entry["updatedAt"]}

    if tool_name == "kv.delete":
        key = str(inp.get("key") or "")
        if not key:
            raise ToolExecutionError("INVALID_INPUT", "key is required.")
        namespace = str(inp.get("namespace") or "default")
        return {"deleted": store.delete(session_id, namespace, key), "key": key}

    if tool_name == "kv.list":
        if (
            (inp.get("limit") is not None and (isinstance(inp["limit"], bool) or not isinstance(inp["limit"], (int, float))))
            or (inp.get("namespace") is not None and not isinstance(inp["namespace"], str))
            or (inp.get("prefix") is not None and not isinstance(inp["prefix"], str))
        ):
            raise ToolExecutionError("INVALID_INPUT", "namespace and prefix must be strings and limit a number.")
        namespace = str(inp.get("namespace") or "default")
        prefix = str(inp.get("prefix") or "")
        limit = max(1, min(int(inp.get("limit") or 100), 500))
        keys = store.list(session_id, namespace, prefix)[:limit]
        return {"keys": keys, "count": len(keys)}

    if tool_name == "kv.incr":
        key = str(inp.get("key") or "")
        if not key:
            raise ToolExecutionError("INVALID_INPUT", "key is required.")
        delta = inp.get("delta") if isinstance(inp.get("delta"), (int, float)) else 1
        namespace = str(inp.get("namespace") or "default")
        existing = store.get(session_id, namespace, key)
        current_num = existing["value"] if existing and isinstance(existing.get("value"), (int, float)) and not isinstance(existing.get("value"), bool) else 0
        next_num = _clean_number(current_num + delta)
        store.set(
            session_id,
            namespace,
            key,
            {
                "value": next_num,
                "updatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "expiresAtMs": existing.get("expiresAtMs") if existing else None,
            },
        )
        return {"key": key, "value": next_num}

    if tool_name == "scratchpad.set_plan":
        goal = str(inp.get("goal") or "")
        raw_steps = inp.get("steps") if isinstance(inp.get("steps"), list) else []
        if not goal or not raw_steps:
            raise ToolExecutionError("INVALID_INPUT", "goal and non-empty steps array are required.")
        sp = store.get_scratchpad(session_id)
        steps = [
            {"id": str(s.get("id") or f"step_{i+1}"), "title": str(s.get("title") or f"Step {i+1}"), "status": "pending"}
            for i, s in enumerate(raw_steps)
            if isinstance(s, dict)
        ]
        store.save_scratchpad(session_id, {"goal": goal, "steps": steps, "notes": sp["notes"]})
        return {"goal": goal, "steps": steps}

    if tool_name == "scratchpad.update_step":
        step_id = str(inp.get("stepId") or "")
        status = str(inp.get("status") or "")
        if not step_id or status not in {"pending", "in_progress", "completed", "blocked", "skipped"}:
            raise ToolExecutionError("INVALID_INPUT", "Valid stepId and status are required.")
        sp = store.get_scratchpad(session_id)
        target = next((s for s in sp["steps"] if s["id"] == step_id), None)
        if not target:
            raise ToolExecutionError("STEP_NOT_FOUND", f'Step "{step_id}" not found.')
        target["status"] = status
        if isinstance(inp.get("resultSummary"), str):
            target["resultSummary"] = inp["resultSummary"]
        store.save_scratchpad(session_id, sp)
        total = len(sp["steps"]) or 1
        done = sum(1 for s in sp["steps"] if s["status"] in ("completed", "skipped"))
        nxt = next((s for s in sp["steps"] if s["status"] == "pending"), None)
        return {"updated": True, "progressPercent": round((done / total) * 100), "nextPendingStep": nxt}

    if tool_name == "scratchpad.add_note":
        content = str(inp.get("content") or "")
        if not content:
            raise ToolExecutionError("INVALID_INPUT", "content is required.")
        sp = store.get_scratchpad(session_id)
        note = {
            "noteId": f"note_{len(sp['notes']) + 1}",
            "tag": str(inp.get("tag") or "general"),
            "content": content,
            "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }
        sp["notes"].append(note)
        store.save_scratchpad(session_id, sp)
        return {"noteId": note["noteId"], "totalNotes": len(sp["notes"])}

    if tool_name == "scratchpad.get_workspace":
        include_notes = inp.get("includeNotes") is not False
        sp = store.get_scratchpad(session_id)
        total = len(sp["steps"])
        done = sum(1 for s in sp["steps"] if s["status"] in ("completed", "skipped"))
        return {
            "goal": sp["goal"],
            "steps": sp["steps"],
            "notes": sp["notes"] if include_notes else [],
            "progressPercent": round((done / total) * 100) if total > 0 else 0,
        }

    if tool_name == "web.fetch_markdown":
        max_chars = min(int(inp.get("maxChars") or security.max_output_chars or 16000), 32000)
        include_links = inp.get("includeLinks") is not False
        res = _safe_fetch_text(str(inp.get("url") or ""), security)
        title, md = _html_to_markdown(res["body"], include_links)
        truncated = len(md) > max_chars
        out = md[:max_chars] if truncated else md
        return {"url": res["finalUrl"], "title": title, "markdown": out, "truncated": truncated, "charCount": len(out)}

    if tool_name == "web.fetch_json":
        res = _safe_fetch_text(str(inp.get("url") or ""), security, inp.get("headers"), inp.get("timeoutMs"))
        try:
            parsed = json.loads(res["body"])
        except Exception:
            raise ToolExecutionError("INVALID_JSON_RESPONSE", "Remote endpoint did not return valid JSON.")
        return {"statusCode": res["statusCode"], "data": parsed, "contentType": res["contentType"]}

    if tool_name == "web.extract_links":
        same_domain_only = bool(inp.get("sameDomainOnly"))
        filter_pattern = str(inp.get("filterPattern") or "")
        res = _safe_fetch_text(str(inp.get("url") or ""), security)
        base_host = urllib.parse.urlparse(res["finalUrl"]).hostname or ""
        links: List[Dict[str, str]] = []
        for match in re.finditer(r'<a[^>]*href=["\']([^"\'#][^"\']*)["\'][^>]*>([\s\S]*?)</a>', res["body"], re.IGNORECASE):
            if len(links) >= 100:
                break
            resolved = urllib.parse.urljoin(res["finalUrl"], match.group(1))
            r_host = urllib.parse.urlparse(resolved).hostname or ""
            if same_domain_only and r_host != base_host:
                continue
            text = _strip_html(match.group(2))
            if filter_pattern and filter_pattern not in resolved and filter_pattern not in text:
                continue
            links.append({"text": text or resolved, "href": resolved})
        return {"baseUrl": res["finalUrl"], "links": links, "count": len(links)}

    if tool_name == "web.extract_metadata":
        res = _safe_fetch_text(str(inp.get("url") or ""), security)
        body = res["body"]

        def get_meta(attr: str) -> Optional[str]:
            m = re.search(rf'<meta[^>]+(?:name|property)=["\']{re.escape(attr)}["\'][^>]+content=["\']([^"\']*)["\']', body, re.IGNORECASE)
            return m.group(1) if m else None

        title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", body, re.IGNORECASE)
        lang_m = re.search(r'<html[^>]+lang=["\']([^"\']+)["\']', body, re.IGNORECASE)
        return {
            "title": _strip_html(title_m.group(1)) if title_m else "",
            "description": get_meta("description") or get_meta("og:description") or "",
            "author": get_meta("author"),
            "publishedAt": get_meta("article:published_time"),
            "language": lang_m.group(1) if lang_m else None,
        }

    if tool_name == "json.query":
        parsed = inp.get("data")
        if isinstance(parsed, str):
            try:
                parsed = json.loads(parsed)
            except Exception:
                raise ToolExecutionError("INVALID_INPUT", "data string is not valid JSON.")
        matches = _query_json_path(parsed, str(inp.get("expression") or "$"))
        return {"matches": matches, "count": len(matches)}

    if tool_name == "json.repair":
        raw = str(inp.get("rawText") or "")
        fixes: List[str] = []
        fenced = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", raw, re.IGNORECASE)
        if fenced:
            raw = fenced.group(1)
            fixes.append("stripped_markdown_fence")
        raw = raw.strip()
        if re.search(r",\s*[}\]]", raw):
            raw = re.sub(r",\s*([}\]])", r"\1", raw)
            fixes.append("removed_trailing_commas")
        if "'" in raw and '"' not in raw:
            raw = raw.replace("'", '"')
            fixes.append("normalized_single_quotes")
        open_braces = raw.count("{") - raw.count("}")
        if open_braces > 0:
            raw += "}" * open_braces
            fixes.append("closed_missing_braces")
        open_brackets = raw.count("[") - raw.count("]")
        if open_brackets > 0:
            raw += "]" * open_brackets
            fixes.append("closed_missing_brackets")
        try:
            return {"repaired": True, "data": json.loads(raw), "fixesApplied": fixes}
        except Exception:
            raise ToolExecutionError("REPAIR_FAILED", "Could not repair malformed JSON input.")

    if tool_name == "json.validate":
        schema = inp.get("schema")
        if not isinstance(schema, dict):
            raise ToolExecutionError("INVALID_INPUT", "schema object is required.")
        errs = _validate_json_schema_simple(inp.get("data"), schema)
        return {"valid": len(errs) == 0, "errors": errs}

    if tool_name == "json.diff":
        if not isinstance(inp.get("before"), dict) or not isinstance(inp.get("after"), dict):
            raise ToolExecutionError("INVALID_INPUT", "before and after must be JSON objects.")
        before = inp["before"]
        after = inp["after"]
        added: Dict[str, Any] = {}
        removed: Dict[str, Any] = {}
        modified: Dict[str, Any] = {}
        for k, v in after.items():
            if k not in before:
                added[k] = v
            elif json.dumps(before[k], sort_keys=True) != json.dumps(v, sort_keys=True):
                modified[k] = {"before": before[k], "after": v}
        for k, v in before.items():
            if k not in after:
                removed[k] = v
        return {"hasChanges": bool(added or removed or modified), "added": added, "removed": removed, "modified": modified}

    if tool_name == "json.flatten":
        data = inp.get("data")
        if not isinstance(data, dict):
            raise ToolExecutionError("INVALID_INPUT", "data must be a JSON object.")
        mode = "unflatten" if inp.get("mode") == "unflatten" else "flatten"
        sep = str(inp.get("separator") or ".")
        if mode == "flatten":
            out: Dict[str, Any] = {}

            def walk(obj: Dict[str, Any], prefix: str = "") -> None:
                for k, v in obj.items():
                    key = f"{prefix}{sep}{k}" if prefix else k
                    if isinstance(v, dict):
                        walk(v, key)
                    else:
                        out[key] = v

            walk(data)
            return {"result": out}
        out_unflat: Dict[str, Any] = {}
        for flat_k, val in data.items():
            parts = flat_k.split(sep)
            cur = out_unflat
            for p in parts[:-1]:
                if p not in cur or not isinstance(cur[p], dict):
                    cur[p] = {}
                cur = cur[p]
            cur[parts[-1]] = val
        return {"result": out_unflat}

    if tool_name == "text.chunk":
        text = str(inp.get("text") or "")
        max_chars = max(20, int(inp.get("maxChars") or 500))
        overlap = max(0, min(int(inp.get("overlapChars") or 0), max_chars // 2))
        strategy = str(inp.get("strategy") or "paragraph")
        if strategy == "markdown":
            units = [u for u in re.split(r"(?=^#{1,6}\s)", text, flags=re.MULTILINE) if u]
        elif strategy == "sentence":
            units = [u for u in re.split(r"(?<=[.!?])\s+", text) if u]
        else:
            units = [u for u in re.split(r"\n{2,}", text) if u]
        chunks: List[Dict[str, Any]] = []
        buf = ""
        for u in units:
            if len(buf) + len(u) + 1 <= max_chars:
                buf = f"{buf}\n{u}" if buf else u
            else:
                if buf:
                    chunks.append({"index": len(chunks), "text": buf, "charCount": len(buf)})
                tail = buf[-overlap:] if overlap > 0 and buf else ""
                buf = (f"{tail}\n{u}" if tail else u)[:max_chars]
        if buf:
            chunks.append({"index": len(chunks), "text": buf, "charCount": len(buf)})
        return {"chunks": chunks, "totalChunks": len(chunks)}

    if tool_name == "text.regex_extract":
        text = str(inp.get("text") or "")[:100000]
        pattern = str(inp.get("pattern") or "")
        if not pattern:
            raise ToolExecutionError("INVALID_INPUT", "pattern is required.")
        raw_flags = str(inp.get("flags") or "g")
        py_flags = 0
        if "i" in raw_flags:
            py_flags |= re.IGNORECASE
        if "m" in raw_flags:
            py_flags |= re.MULTILINE
        if "s" in raw_flags:
            py_flags |= re.DOTALL
        try:
            compiled = re.compile(pattern, py_flags)
        except re.error:
            raise ToolExecutionError("INVALID_REGEX", "Invalid regular expression pattern.")
        max_matches = min(int(inp.get("maxMatches") or 50), 200)
        matches = []
        for m in compiled.finditer(text):
            if len(matches) >= max_matches:
                break
            matches.append({"fullMatch": m.group(0), "groups": [g or "" for g in m.groups()], "index": m.start()})
        return {"matches": matches, "count": len(matches)}

    if tool_name == "text.count_tokens_approx":
        if not isinstance(inp.get("text"), str):
            raise ToolExecutionError("INVALID_INPUT", "text must be a string.")
        text = inp["text"]
        chars = len(text)
        words = len(text.strip().split()) if text.strip() else 0
        lines = len(text.splitlines()) if text else 0
        return {"approxTokens": max(1 if words > 0 else 0, math.ceil(chars / 4)), "words": words, "lines": lines, "chars": chars}

    if tool_name == "text.diff":
        if not isinstance(inp.get("original"), str) or not isinstance(inp.get("updated"), str):
            raise ToolExecutionError("INVALID_INPUT", "original and updated must be strings.")
        a = inp["original"].split("\n")
        b = inp["updated"].split("\n")
        lines = ["--- original", "+++ updated"]
        additions = 0
        deletions = 0
        for i in range(max(len(a), len(b))):
            va = a[i] if i < len(a) else None
            vb = b[i] if i < len(b) else None
            if va == vb:
                if va is not None:
                    lines.append(f" {va}")
            else:
                if va is not None:
                    lines.append(f"-{va}")
                    deletions += 1
                if vb is not None:
                    lines.append(f"+{vb}")
                    additions += 1
        return {"unifiedDiff": "\n".join(lines), "additions": additions, "deletions": deletions}

    if tool_name == "text.redact_pii":
        if not isinstance(inp.get("text"), str):
            raise ToolExecutionError("INVALID_INPUT", "text must be a string.")
        text = inp["text"]
        types = inp.get("types")
        allowed = set(types) if isinstance(types, list) and types else {"email", "phone", "card", "ip", "secret"}
        detected: List[str] = []
        findings = 0

        def mark(kind: str, replacement: str) -> Callable[[re.Match[str]], str]:
            def _sub(_: re.Match[str]) -> str:
                nonlocal findings
                if kind not in detected:
                    detected.append(kind)
                findings += 1
                return replacement
            return _sub

        if "email" in allowed:
            text = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", mark("email", "[REDACTED_EMAIL]"), text)
        if "secret" in allowed:
            text = re.sub(r"\b(?:sk_(?:live|test)_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{16,})\b", mark("secret", "[REDACTED_SECRET]"), text)
        if "card" in allowed:
            def _card_sub(m: re.Match[str]) -> str:
                nonlocal findings
                digits = re.sub(r"\D", "", m.group(0))
                if 13 <= len(digits) <= 19 and _luhn_valid(digits):
                    if "card" not in detected:
                        detected.append("card")
                    findings += 1
                    return "[REDACTED_CARD]"
                return m.group(0)
            text = re.sub(r"\b(?:\d[ -]*?){13,19}\b", _card_sub, text)
        if "ip" in allowed:
            def _ip_sub(m: re.Match[str]) -> str:
                nonlocal findings
                if all(int(part) <= 255 for part in m.group(0).split(".")):
                    if "ip" not in detected:
                        detected.append("ip")
                    findings += 1
                    return "[REDACTED_IP]"
                return m.group(0)
            text = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", _ip_sub, text)
        if "phone" in allowed:
            text = re.sub(r"(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}", mark("phone", "[REDACTED_PHONE]"), text)
        return {"redactedText": text, "findingsCount": findings, "typesDetected": detected}

    if tool_name == "text.template_render":
        template = str(inp.get("template") or "")
        variables = inp.get("variables") if isinstance(inp.get("variables"), dict) else {}
        strict = bool(inp.get("strict"))
        missing: List[str] = []

        def _rep(m: re.Match[str]) -> str:
            key = m.group(1)
            if key in variables and variables[key] is not None:
                return str(variables[key])
            missing.append(key)
            return ""

        rendered = re.sub(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}", _rep, template)
        if strict and missing:
            raise ToolExecutionError("MISSING_TEMPLATE_VARIABLES", f"Missing template variables: {', '.join(missing)}")
        return {"rendered": rendered, "missingVariables": missing}

    if tool_name == "math.eval":
        val = _evaluate_math_ast(str(inp.get("expression") or ""))
        prec_raw = inp.get("precision")
        if isinstance(prec_raw, (int, float)):
            prec = max(0, min(int(prec_raw), 12))
            numeric = _clean_number(round(val, prec))
            return {"result": f"{val:.{prec}f}", "numeric": numeric}
        cleaned = _clean_number(val)
        return {"result": str(cleaned), "numeric": cleaned}

    if tool_name == "math.stats":
        raw_vals = inp.get("values")
        if not isinstance(raw_vals, list) or not raw_vals:
            raise ToolExecutionError("INVALID_INPUT", "values must be a non-empty number array.")
        nums = sorted(float(v) for v in raw_vals)
        count = len(nums)
        total = sum(nums)
        mean = total / count
        mid = count // 2
        median = (nums[mid - 1] + nums[mid]) / 2.0 if count % 2 == 0 else nums[mid]
        variance = sum((v - mean) ** 2 for v in nums) / count
        p95_idx = min(count - 1, math.ceil(0.95 * count) - 1)
        return {
            "count": count,
            "sum": _clean_number(round(total, 6)),
            "mean": _clean_number(round(mean, 6)),
            "median": _clean_number(median),
            "min": _clean_number(nums[0]),
            "max": _clean_number(nums[-1]),
            "stdDev": _clean_number(round(math.sqrt(variance), 6)),
            "p95": _clean_number(nums[p95_idx]),
        }

    if tool_name == "math.convert_unit":
        try:
            value = float(inp.get("value"))  # type: ignore[arg-type]
        except Exception:
            raise ToolExecutionError("INVALID_INPUT", "value, fromUnit, and toUnit are required.")
        from_unit = str(inp.get("fromUnit") or "")
        to_unit = str(inp.get("toUnit") or "")
        if not from_unit or not to_unit:
            raise ToolExecutionError("INVALID_INPUT", "value, fromUnit, and toUnit are required.")
        if from_unit.upper() in {"C", "F", "K"} and to_unit.upper() in {"C", "F", "K"}:
            f, t = from_unit.upper(), to_unit.upper()
            c = value if f == "C" else (value - 32.0) * 5.0 / 9.0 if f == "F" else value - 273.15
            out = c if t == "C" else (c * 9.0 / 5.0) + 32.0 if t == "F" else c + 273.15
            return {"value": _clean_number(round(out, 6)), "unit": to_unit}
        tables = [
            {"m": 1.0, "km": 1000.0, "cm": 0.01, "mm": 0.001, "mi": 1609.344, "ft": 0.3048, "in": 0.0254},
            {"kg": 1.0, "g": 0.001, "mg": 1e-6, "lb": 0.45359237, "oz": 0.028349523125},
            {"s": 1.0, "ms": 0.001, "min": 60.0, "h": 3600.0, "d": 86400.0},
            {"B": 1.0, "KB": 1000.0, "MB": 1e6, "GB": 1e9, "TB": 1e12, "KiB": 1024.0, "MiB": float(1024**2), "GiB": float(1024**3), "TiB": float(1024**4)},
        ]
        group = next((tbl for tbl in tables if from_unit in tbl and to_unit in tbl), None)
        if not group:
            raise ToolExecutionError("UNSUPPORTED_UNIT", f'Cannot convert "{from_unit}" to "{to_unit}".')
        return {"value": _clean_number(round((value * group[from_unit]) / group[to_unit], 6)), "unit": to_unit}

    if tool_name == "csv.parse":
        headers, rows = _parse_csv_lines(str(inp.get("csvText") or ""), inp.get("delimiter"))
        offset = max(0, int(inp.get("offset") or 0))
        limit = max(1, min(int(inp.get("limit") or 100), 500))
        sliced = rows[offset : offset + limit]
        return {"headers": headers, "rows": sliced, "totalRows": len(rows), "returnedRows": len(sliced)}

    if tool_name == "csv.summarize":
        if not isinstance(inp.get("csvText"), str):
            raise ToolExecutionError("INVALID_INPUT", "csvText is required and must be a string.")
        sample_size = max(1, min(int(inp.get("sampleSize") or 5), 20))
        headers, rows = _parse_csv_lines(str(inp.get("csvText") or ""))
        cols = []
        for name in headers:
            vals = [r.get(name) for r in rows]
            non_null = [v for v in vals if v is not None]
            if not non_null:
                inferred = "unknown"
            elif all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in non_null):
                inferred = "number"
            elif all(isinstance(v, bool) for v in non_null):
                inferred = "boolean"
            else:
                inferred = "string"
            samples: List[Any] = []
            for v in non_null:
                if v not in samples:
                    samples.append(v)
                if len(samples) >= sample_size:
                    break
            cols.append({"name": name, "inferredType": inferred, "nullCount": len(vals) - len(non_null), "sampleValues": samples})
        return {"rowCount": len(rows), "columns": cols}

    if tool_name == "csv.filter_aggregate":
        if not isinstance(inp.get("csvText"), str):
            raise ToolExecutionError("INVALID_INPUT", "csvText is required and must be a string.")
        _, rows = _parse_csv_lines(str(inp.get("csvText") or ""))
        flt = inp.get("filter") if isinstance(inp.get("filter"), dict) else None
        if flt and flt.get("field"):
            field = flt["field"]
            op = flt.get("op")
            target_val = flt.get("value")
            filtered = []
            for r in rows:
                v = r.get(field)
                if op == "eq" and v == target_val:
                    filtered.append(r)
                elif op == "gt" and v is not None and float(v) > float(target_val):  # type: ignore[arg-type]
                    filtered.append(r)
                elif op == "lt" and v is not None and float(v) < float(target_val):  # type: ignore[arg-type]
                    filtered.append(r)
                elif op == "contains" and str(target_val or "") in str(v or ""):
                    filtered.append(r)
                elif op not in ("eq", "gt", "lt", "contains"):
                    filtered.append(r)
        else:
            filtered = rows

        group_by = inp.get("groupBy") if isinstance(inp.get("groupBy"), str) and inp.get("groupBy") else None
        aggs = inp.get("aggregations") if isinstance(inp.get("aggregations"), list) else [{"field": "*", "op": "count"}]
        groups: Dict[str, List[Dict[str, Any]]] = {}
        for r in filtered:
            g_key = str(r.get(group_by)) if group_by else "__all__"
            groups.setdefault(g_key, []).append(r)
        results: List[Dict[str, Any]] = []
        for g_val, g_rows in groups.items():
            row: Dict[str, Any] = {group_by: g_val} if group_by else {}
            for agg in aggs:
                af, aop = agg["field"], agg["op"]
                label = f"{aop}_{af}"
                if aop == "count":
                    row[label] = len(g_rows)
                else:
                    nums = [float(r[af]) for r in g_rows if isinstance(r.get(af), (int, float))]
                    if aop == "sum":
                        row[label] = _clean_number(sum(nums))
                    elif aop == "avg":
                        row[label] = _clean_number(round(sum(nums) / len(nums), 4)) if nums else 0
                    elif aop == "min":
                        row[label] = _clean_number(min(nums)) if nums else None
                    elif aop == "max":
                        row[label] = _clean_number(max(nums)) if nums else None
            results.append(row)
        return {"results": results, "matchedRows": len(filtered)}

    if tool_name == "fs.list_dir":
        _, target, rel = _resolve_sandbox_path(security.fs_root, str(inp.get("relativePath") or "."))
        recursive = bool(inp.get("recursive"))
        max_depth = max(1, min(int(inp.get("maxDepth") or 2), 5))
        entries: List[Dict[str, Any]] = []

        def walk(d: str, prefix: str, depth: int) -> None:
            for item in sorted(os.scandir(d), key=lambda e: e.name):
                display = f"{prefix}/{item.name}" if prefix else item.name
                if item.is_dir(follow_symlinks=False):
                    entries.append({"name": display, "type": "dir", "sizeBytes": 0})
                    if recursive and depth < max_depth:
                        walk(item.path, display, depth + 1)
                elif item.is_file(follow_symlinks=False):
                    entries.append({"name": display, "type": "file", "sizeBytes": item.stat().st_size})

        walk(target, "", 1)
        return {"path": rel, "entries": entries}

    if tool_name == "fs.read_file":
        rel_inp = str(inp.get("relativePath") or "")
        if not rel_inp:
            raise ToolExecutionError("INVALID_INPUT", "relativePath is required.")
        _, target, rel = _resolve_sandbox_path(security.fs_root, rel_inp)
        if not os.path.isfile(target):
            raise ToolExecutionError("FILE_NOT_FOUND", f'File "{rel}" does not exist in sandbox.')
        content = Path(target).read_text(encoding="utf-8")
        all_lines = content.split("\n")
        start_line = max(1, int(inp.get("startLine") or 1))
        end_line = min(len(all_lines), int(inp.get("endLine") or len(all_lines)))
        max_chars = min(int(inp.get("maxChars") or security.max_output_chars or 16000), 32000)
        sliced = "\n".join(all_lines[start_line - 1 : end_line])
        truncated = len(sliced) > max_chars or end_line < len(all_lines)
        return {"path": rel, "content": sliced[:max_chars], "totalLines": len(all_lines), "truncated": truncated}

    if tool_name == "fs.write_file":
        rel_inp = str(inp.get("relativePath") or "")
        content = inp.get("content")
        if not isinstance(content, str):
            raise ToolExecutionError("INVALID_INPUT", "content is required and must be a string.")
        if not rel_inp:
            raise ToolExecutionError("INVALID_INPUT", "relativePath is required.")
        _, target, rel = _resolve_sandbox_path(security.fs_root, rel_inp, for_write=True)
        overwrite = inp.get("overwrite") is not False
        existed = os.path.exists(target)
        if existed and not overwrite:
            raise ToolExecutionError("FILE_EXISTS", f'File "{rel}" already exists.')
        os.makedirs(os.path.dirname(target), exist_ok=True)
        Path(target).write_text(content, encoding="utf-8")
        return {"path": rel, "bytesWritten": len(content.encode("utf-8")), "created": not existed}

    if tool_name == "fs.search_text":
        query = str(inp.get("query") or "")
        if not query:
            raise ToolExecutionError("INVALID_INPUT", "query is required.")
        real_root, target, _ = _resolve_sandbox_path(security.fs_root, str(inp.get("relativePath") or "."))
        max_results = min(int(inp.get("maxResults") or 50), 200)
        file_pattern = _validate_file_pattern(inp.get("filePattern"))
        matches: List[Dict[str, Any]] = []

        def scan(d: str) -> None:
            for item in sorted(os.scandir(d), key=lambda e: e.name):
                if len(matches) >= max_results:
                    return
                if item.is_dir(follow_symlinks=False):
                    scan(item.path)
                elif item.is_file(follow_symlinks=False):
                    if file_pattern is not None and not _match_file_pattern(
                        file_pattern, os.path.relpath(item.path, target).replace("\\", "/")
                    ):
                        continue
                    try:
                        txt = Path(item.path).read_text(encoding="utf-8")
                    except Exception:
                        continue
                    for idx, line in enumerate(txt.split("\n"), start=1):
                        if len(matches) >= max_results:
                            return
                        if query in line:
                            matches.append(
                                {
                                    "file": os.path.relpath(item.path, real_root).replace("\\", "/"),
                                    "line": idx,
                                    "snippet": line.strip()[:160],
                                }
                            )

        scan(target)
        return {"matches": matches, "totalMatches": len(matches)}

    if tool_name == "crypto.hash":
        algo = str(inp.get("algorithm") or "sha256").lower()
        if algo not in {"sha256", "sha384", "sha512"}:
            raise ToolExecutionError("INVALID_INPUT", "algorithm must be sha256, sha384, or sha512.")
        enc = "base64" if inp.get("encoding") == "base64" else "utf8"
        raw_content = str(inp.get("content") or "")
        data_bytes = base64.b64decode(raw_content) if enc == "base64" else raw_content.encode("utf-8")
        digest = hashlib.new(algo, data_bytes).digest()
        return {"algorithm": algo, "hex": digest.hex(), "base64": base64.b64encode(digest).decode("ascii")}

    if tool_name == "crypto.uuid":
        version = inp.get("version")
        if version is None:
            version = "v4"
        if not isinstance(version, str) or version not in ("v4", "v7", "ulid"):
            raise ToolExecutionError("INVALID_INPUT", "version must be v4, v7, or ulid.")
        count = max(1, min(int(inp.get("count") or 1), 50))
        ids: List[str] = []
        for _ in range(count):
            if version == "v7":
                ts_ms = int(time.time() * 1000)
                rand = bytearray(os.urandom(16))
                rand[0:6] = ts_ms.to_bytes(6, "big")
                rand[6] = (rand[6] & 0x0F) | 0x70
                rand[8] = (rand[8] & 0x3F) | 0x80
                h = rand.hex()
                ids.append(f"{h[0:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:32]}")
            elif version == "ulid":
                alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
                t = int(time.time() * 1000)
                tp = ""
                for _ in range(10):
                    tp = alphabet[t % 32] + tp
                    t //= 32
                rp = "".join(alphabet[b % 32] for b in os.urandom(16))
                ids.append(tp + rp)
            else:
                ids.append(str(uuid.uuid4()))
        return {"ids": ids}

    if tool_name == "encoding.base64":
        raw = str(inp.get("input") or "")
        action = str(inp.get("action") or "encode")
        url_safe = bool(inp.get("urlSafe"))
        if action == "encode":
            b = raw.encode("utf-8")
            encoded = base64.urlsafe_b64encode(b).decode("ascii").rstrip("=") if url_safe else base64.b64encode(b).decode("ascii")
            return {"output": encoded}
        if action == "decode":
            if url_safe:
                padded = raw + "=" * (-len(raw) % 4)
                return {"output": base64.urlsafe_b64decode(padded).decode("utf-8")}
            return {"output": base64.b64decode(raw).decode("utf-8")}
        raise ToolExecutionError("INVALID_INPUT", "action must be encode or decode.")

    if tool_name == "encoding.jwt_inspect":
        parts = str(inp.get("token") or "").split(".")
        if len(parts) < 2:
            raise ToolExecutionError("INVALID_JWT", "Token must contain header and payload.")
        try:
            def _b64url_json(seg: str) -> Any:
                padded = seg + "=" * (-len(seg) % 4)
                return json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))

            header = _b64url_json(parts[0])
            payload = _b64url_json(parts[1])
            exp = payload.get("exp")
            exp_ms = exp * 1000 if isinstance(exp, (int, float)) else None
            return {
                "header": header,
                "payload": payload,
                "isExpired": int(time.time() * 1000) >= exp_ms if exp_ms is not None else False,
                "expiresAt": datetime.fromtimestamp(exp_ms / 1000, tz=timezone.utc).isoformat().replace("+00:00", "Z") if exp_ms is not None else None,
            }
        except Exception:
            raise ToolExecutionError("INVALID_JWT", "Could not decode JWT header or payload.")

    if tool_name == "security.scan_prompt_injection":
        text = str(inp.get("text") or "")
        flags: List[str] = []
        if re.search(r"ignore (?:all |previous |prior )+instructions", text, re.IGNORECASE):
            flags.append("instruction_override_phrase")
        if re.search(r"(?:reveal|print|dump|leak).{0,24}(?:system prompt|secret|api key)", text, re.IGNORECASE):
            flags.append("secret_or_prompt_exfiltration")
        if re.search(r"(?:^|\n)\s*(?:system|developer|assistant)\s*:", text, re.IGNORECASE) or re.search(r"<\|im_start\|>", text, re.IGNORECASE):
            flags.append("role_impersonation_marker")
        if re.search(r"[\u200B-\u200F\u202A-\u202E\uFEFF]", text):
            flags.append("hidden_unicode_control_chars")
        risk = "high" if len(flags) >= 2 else "medium" if len(flags) == 1 else "low"
        sanitized = re.sub(r"[\u200B-\u200F\u202A-\u202E\uFEFF]", "", text)
        return {"riskLevel": risk, "flags": flags, "sanitizedText": sanitized}

    if tool_name == "security.url_inspect":
        raw_url = str(inp.get("url") or "")
        p = urllib.parse.urlparse(raw_url)
        if not p.scheme or not p.netloc:
            return {"valid": False, "protocol": "", "host": "", "isPrivateNetwork": False, "isPunycode": False, "queryParams": {}}
        host = (p.hostname or "").lower()
        is_local = host == "localhost" or host.endswith(".local") or host.endswith(".internal") or _is_private_ip(host)
        query_params = {k: v[0] if v else "" for k, v in urllib.parse.parse_qs(p.query, keep_blank_values=True).items()}
        return {
            "valid": True,
            "protocol": p.scheme,
            "host": host,
            "isPrivateNetwork": is_local,
            "isPunycode": "xn--" in host,
            "queryParams": query_params,
        }

    if tool_name == "validate.batch_rules":
        records = inp.get("records") if isinstance(inp.get("records"), list) else []
        rules = inp.get("rules") if isinstance(inp.get("rules"), dict) else {}
        errors: List[Dict[str, Any]] = []
        valid_count = 0
        for idx, rec in enumerate(records):
            ok = True
            rec_obj = rec if isinstance(rec, dict) else {}
            for field, rule in rules.items():
                if not isinstance(rule, dict):
                    continue
                val = rec_obj.get(field)
                if rule.get("required") and (val is None or val == ""):
                    errors.append({"index": idx, "field": field, "message": "Field is required"})
                    ok = False
                    continue
                if val is None:
                    continue
                if isinstance(rule.get("min"), (int, float)) and float(val) < float(rule["min"]):
                    errors.append({"index": idx, "field": field, "message": f"Must be >= {rule['min']}"})
                    ok = False
                if isinstance(rule.get("max"), (int, float)) and float(val) > float(rule["max"]):
                    errors.append({"index": idx, "field": field, "message": f"Must be <= {rule['max']}"})
                    ok = False
                if rule.get("email") and not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", str(val)):
                    errors.append({"index": idx, "field": field, "message": "Invalid email format"})
                    ok = False
                if rule.get("iso_date"):
                    try:
                        _parse_iso_datetime(str(val))
                    except ToolExecutionError:
                        errors.append({"index": idx, "field": field, "message": "Invalid ISO date"})
                        ok = False
                if isinstance(rule.get("enum"), list) and val not in rule["enum"]:
                    errors.append({"index": idx, "field": field, "message": f"Must be one of: {', '.join(map(str, rule['enum']))}"})
                    ok = False
                if isinstance(rule.get("regex"), str) and not re.search(rule["regex"], str(val)):
                    errors.append({"index": idx, "field": field, "message": f"Does not match pattern {rule['regex']}"})
                    ok = False
            if ok:
                valid_count += 1
        return {"validCount": valid_count, "invalidCount": len(records) - valid_count, "errors": errors}

    if tool_name == "state.checkpoint":
        action = str(inp.get("action") or "list")
        cp_name = str(inp.get("checkpointName") or "default")
        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        if action == "save":
            store.save_checkpoint(
                session_id,
                {
                    "name": cp_name,
                    "timestamp": now_iso,
                    "kv": store.list_all_session_kv(session_id),
                    "scratchpad": store.get_scratchpad(session_id),
                },
            )
        elif action == "restore":
            cp = store.load_checkpoint(session_id, cp_name)
            if not cp:
                raise ToolExecutionError("CHECKPOINT_NOT_FOUND", f'Checkpoint "{cp_name}" does not exist.')
            store.replace_session_kv(session_id, cp["kv"])
            store.save_scratchpad(session_id, cp["scratchpad"])
        return {
            "checkpointName": cp_name,
            "timestamp": now_iso,
            "availableCheckpoints": [c["name"] for c in store.list_checkpoints(session_id)],
        }

    if tool_name == "catalog.search":
        query = str(inp.get("query") or "").lower()
        domain = str(inp.get("domain")).lower() if isinstance(inp.get("domain"), str) and inp.get("domain") else None
        include_disabled = inp.get("includeDisabled") is not False
        results = []
        for t in catalog:
            enabled = t["name"] in active_tools
            if not include_disabled and not enabled:
                continue
            if domain and t["domain"] != domain:
                continue
            if not query or query in t["name"].lower() or query in t["summary"].lower() or query in t["domain"].lower():
                results.append({"name": t["name"], "domain": t["domain"], "enabled": enabled, "summary": t["summary"]})
        return {"results": results}

    if tool_name == "doc.extract_tables":
        content = str(inp.get("content") or "")
        fmt = str(inp.get("format") or "markdown")
        tables: List[Dict[str, Any]] = []
        if fmt == "markdown":
            lines = [l.strip() for l in content.split("\n")]
            i = 0
            while i < len(lines) - 1:
                if lines[i].startswith("|") and re.match(r"^\|[\s:|-]+\|?$", lines[i + 1]):
                    headers = [c.strip() for c in lines[i].split("|")[1:-1]]
                    rows: List[Dict[str, str]] = []
                    j = i + 2
                    while j < len(lines) and lines[j].startswith("|"):
                        cells = [c.strip() for c in lines[j].split("|")[1:-1]]
                        rows.append({h: (cells[idx] if idx < len(cells) else "") for idx, h in enumerate(headers)})
                        j += 1
                    tables.append({"headers": headers, "rows": rows})
                    i = j
                else:
                    i += 1
        else:
            for tbl in re.findall(r"<table[\s\S]*?</table>", content, re.IGNORECASE):
                tr_list = re.findall(r"<tr[\s\S]*?</tr>", tbl, re.IGNORECASE)
                if not tr_list:
                    continue
                def _cells(tr: str) -> List[str]:
                    return [_strip_html(c) for c in re.findall(r"<t[hd][^>]*>([\s\S]*?)</t[hd]>", tr, re.IGNORECASE)]
                headers = _cells(tr_list[0])
                rows = []
                for tr in tr_list[1:]:
                    cs = _cells(tr)
                    rows.append({h: (cs[idx] if idx < len(cs) else "") for idx, h in enumerate(headers)})
                tables.append({"headers": headers, "rows": rows})
        return {"tables": tables, "tableCount": len(tables)}

    if tool_name == "doc.to_markdown_report":
        title = str(inp.get("title") or "Report")
        summary = inp.get("summary") if isinstance(inp.get("summary"), str) else ""
        sections = inp.get("sections") if isinstance(inp.get("sections"), list) else []
        out = [f"# {title}", ""]
        if summary:
            out.extend([summary, ""])
        for sec in sections:
            if not isinstance(sec, dict):
                continue
            if sec.get("heading"):
                out.extend([f"## {sec['heading']}", ""])
            if sec.get("body"):
                out.extend([str(sec["body"]), ""])
            tbl = sec.get("table")
            if isinstance(tbl, list) and tbl and isinstance(tbl[0], dict):
                cols = list(tbl[0].keys())
                out.append(f"| {' | '.join(cols)} |")
                out.append(f"| {' | '.join('---' for _ in cols)} |")
                for row in tbl:
                    out.append(f"| {' | '.join(str(row.get(c, '')) for c in cols)} |")
                out.append("")
        md = "\n".join(out).strip()
        return {"markdown": md, "charCount": len(md)}

    if tool_name == "trace.log_event":
        step = str(inp.get("step") or "")
        message = str(inp.get("message") or "")
        if not step or not message:
            raise ToolExecutionError("INVALID_INPUT", "step and message are required.")
        level = str(inp.get("level")) if inp.get("level") in ("info", "warn", "error") else "info"
        ts = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        count = trace_sink.record(
            session_id,
            {
                "timestamp": ts,
                "level": level,
                "step": step,
                "message": message,
                "metadata": inp.get("metadata") if isinstance(inp.get("metadata"), dict) else None,
            },
        )
        return {"recorded": True, "timestamp": ts, "eventCount": count}

    raise ToolExecutionError("NOT_IMPLEMENTED", f'Handler for "{tool_name}" is not wired.')
