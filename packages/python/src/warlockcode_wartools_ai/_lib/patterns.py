"""PatternEngine (A6, part 1): secret detection + masking. Output only ever contains masks.

Parity contract (Node/Python/.NET use the same regex sources): ASCII-only explicit classes (no \\b, \\s, \\w, \\d),
lookbehind guards so a token run can only start a match at its first character, and unbounded runs only where the
runs of two different start positions cannot overlap. Every scan is linear; input is capped at MAX_INPUT_CHARS.
"""
from __future__ import annotations

import re
from typing import Any, Callable, Dict, List, Optional, Tuple

MAX_INPUT_CHARS = 200_000

_NOT_LETTER = re.compile(r"[^A-Za-z]")


def _credential_ok(v: str) -> bool:
    # Plain words are not credentials: require a digit, symbol or space.
    return bool(_NOT_LETTER.search(v))


_A = re.ASCII

# (type, regex, value_only, validator) - order = priority for equal starts.
# Overlapping detections are merged into one mask (never partially kept).
_PATTERNS: List[Tuple[str, "re.Pattern[str]", bool, Optional[Callable[[str], bool]]]] = [
    (
        "PRIVATE_KEY",
        re.compile(r"-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----[^-]*(?:-{1,4}[^-]+)*-----END [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----", _A),
        False,
        None,
    ),
    # Unterminated block (truncated log line, cut trace): mask the header and the PEM-looking body.
    (
        "PRIVATE_KEY",
        re.compile(r"-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----[A-Za-z0-9+/=:, \t\r\n\\]*(?:-{1,4}[A-Za-z0-9+/=:, \t\r\n\\]+)*", _A),
        False,
        None,
    ),
    ("AWS_ACCESS_KEY", re.compile(r"(?<![A-Za-z0-9_])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9_])", _A), False, None),
    ("GITHUB_TOKEN", re.compile(r"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})", _A), False, None),
    ("SLACK_TOKEN", re.compile(r"(?<![A-Za-z0-9_-])xox[abeprs]-[A-Za-z0-9-]{10,}", _A), False, None),
    ("GOOGLE_API_KEY", re.compile(r"(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{35,}", _A), False, None),
    ("API_KEY", re.compile(r"(?<![A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{20,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,})", _A), False, None),
    ("JWT", re.compile(r"(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*", _A), False, None),
    ("BEARER_TOKEN", re.compile(r"(?<![A-Za-z0-9_])[Bb]earer[ \t]{1,10}([A-Za-z0-9._~+/-]{20,}=*)", _A), True, None),
    (
        "BASIC_AUTH",
        re.compile(r"(?<![A-Za-z0-9_])[Aa]uthorization[\"']?[ \t]{0,5}[:=][ \t]{0,5}[\"']?[Bb]asic[ \t]{1,10}([A-Za-z0-9+/]{4,}={0,2})", _A),
        True,
        None,
    ),
    # scheme://user:password@host - the password is everything up to the last '@' of the authority.
    ("URL_PASSWORD", re.compile(r"://[^ \t\r\n:/?#\"'<>]*:(?![<${*\[%])([^ \t\r\n/?#\"'<>]+)(?=@)", _A), True, None),
    (
        # Key may end a longer identifier (DB_PASSWORD, client_secret, "apiKey", SECRET_KEY_BASE) and be quoted (JSON).
        # Placeholders/references ($X, ${X}, <x>, ***, [REDACTED_..], %X%) are skipped inside the regex.
        "CREDENTIAL_ASSIGNMENT",
        re.compile(
            r"(?:passw(?:or)?d|passphrase|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|token|credentials?)(?:[_.-]?(?:key|value|base|hash|id|v?[0-9]{1,3})){0,2}[\"']?[ \t]{0,5}[:=][ \t]{0,5}"
            r"(?:\"(?![<${*\[%])([^\"\r\n]{6,})|'(?![<${*\[%])([^'\r\n]{6,})|(?![<${*\[%])([^ \t\r\n\"']{8,}))",
            _A | re.IGNORECASE,
        ),
        True,
        _credential_ok,
    ),
]


def redact_secrets(text: str, mask: Optional[Callable[[str, str], str]] = None) -> Tuple[str, List[Dict[str, Any]]]:
    if len(text) > MAX_INPUT_CHARS:
        raise ValueError("input too large")
    spans: List[Tuple[int, int, int, str]] = []
    for prio, (typ, rx, value_only, validate) in enumerate(_PATTERNS):
        pos = 0
        while True:
            m = rx.search(text, pos)
            if m is None:
                break
            s, e = m.start(), m.end()
            if e == s:
                pos = e + 1
                continue
            pos = e
            if value_only:
                value = m.group(m.lastindex) if m.lastindex else ""
                if validate is not None and not validate(value):
                    # Rejected: rescan from the next start so a rejected value never hides a later secret.
                    pos = s + 1
                    continue
                s = e - len(value)
            spans.append((s, e, prio, typ))
    spans.sort(key=lambda x: (x[0], -x[1], x[2]))
    out: List[str] = []
    pos = 0
    counts: Dict[str, int] = {}
    i = 0
    while i < len(spans):
        s, end, _p, typ = spans[i]
        i += 1
        while i < len(spans) and spans[i][0] < end:
            end = max(end, spans[i][1])
            i += 1
        out.append(text[pos:s])
        out.append(mask(typ, text[s:end]) if mask else "[REDACTED_%s]" % typ)
        pos = end
        counts[typ] = counts.get(typ, 0) + 1
    out.append(text[pos:])
    findings = [{"type": t, "count": counts[t]} for t in sorted(counts)]
    return "".join(out), findings


_ASCII_SPACE = " \t\n\r\f\v"


def redact_truncating(s: str) -> str:
    """Redacts a string of any length. Past MAX_INPUT_CHARS it truncates, never keeping a token cut in half."""
    if len(s) <= MAX_INPUT_CHARS:
        return redact_secrets(s)[0]
    cut = MAX_INPUT_CHARS
    # A secret split by the cut no longer matches its pattern: drop the partial run instead of leaking it.
    if s[cut] not in _ASCII_SPACE:
        while cut > 0 and s[cut - 1] not in _ASCII_SPACE:
            cut -= 1
    return redact_secrets(s[:cut])[0] + "[TRUNCATED]"
