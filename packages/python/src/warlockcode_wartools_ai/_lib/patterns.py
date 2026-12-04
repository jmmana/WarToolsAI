"""PatternEngine (A6, part 1): secret detection + masking. Output only ever contains masks.

Every regex is linear: bounded quantifiers, no nested repetition, input capped at MAX_INPUT_CHARS.
"""
from __future__ import annotations

import re
from typing import Any, Callable, Dict, List, Optional, Tuple

MAX_INPUT_CHARS = 200_000

_PLACEHOLDER_START = re.compile(r"^[<${*\[%]")
_HAS_DIGIT_OR_SYMBOL = re.compile(r"[0-9]|[^A-Za-z0-9]", re.ASCII)


def _credential_ok(v: str) -> bool:
    return not _PLACEHOLDER_START.match(v) and bool(_HAS_DIGIT_OR_SYMBOL.search(v))


# (type, regex, value_only, validator) - order = priority for equal starts.
_PATTERNS: List[Tuple[str, "re.Pattern[str]", bool, Optional[Callable[[str], bool]]]] = [
    ("PRIVATE_KEY", re.compile(r"-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?-----END [A-Z ]{0,30}PRIVATE KEY-----", re.ASCII), False, None),
    ("AWS_ACCESS_KEY", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b", re.ASCII), False, None),
    ("GITHUB_TOKEN", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})", re.ASCII), False, None),
    ("SLACK_TOKEN", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,200}", re.ASCII), False, None),
    ("API_KEY", re.compile(r"\bsk-(?:ant-)?[A-Za-z0-9_-]{20,200}", re.ASCII), False, None),
    ("JWT", re.compile(r"\beyJ[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{5,2000}", re.ASCII), False, None),
    ("BEARER_TOKEN", re.compile(r"\bBearer[ \t]+([A-Za-z0-9._~+/-]{20,500}=*)", re.ASCII), True, None),
    (
        "CREDENTIAL_ASSIGNMENT",
        re.compile(
            r"\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|token)\b[ \t]{0,5}[:=][ \t]{0,5}[\"']?([^\s\"']{8,200})",
            re.ASCII | re.IGNORECASE,
        ),
        True,
        _credential_ok,
    ),
]


def redact_secrets(text: str) -> Tuple[str, List[Dict[str, Any]]]:
    if len(text) > MAX_INPUT_CHARS:
        raise ValueError("input too large")
    spans: List[Tuple[int, int, int, str]] = []
    for prio, (typ, rx, value_only, validate) in enumerate(_PATTERNS):
        for m in rx.finditer(text):
            if m.end() == m.start():
                continue
            s, e = m.start(), m.end()
            if value_only:
                value = m.group(1) or ""
                if validate is not None and not validate(value):
                    continue
                s = e - len(value)
            spans.append((s, e, prio, typ))
    spans.sort(key=lambda x: (x[0], -x[1], x[2]))
    out: List[str] = []
    pos = 0
    counts: Dict[str, int] = {}
    for s, e, _p, typ in spans:
        if s < pos:
            continue
        out.append(text[pos:s])
        out.append("[REDACTED_%s]" % typ)
        pos = e
        counts[typ] = counts.get(typ, 0) + 1
    out.append(text[pos:])
    findings = [{"type": t, "count": counts[t]} for t in sorted(counts)]
    return "".join(out), findings
