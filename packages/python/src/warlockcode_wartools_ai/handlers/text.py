from __future__ import annotations

import math
import re
from typing import Any, Callable, Dict, List

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def luhn_valid(digits: str) -> bool:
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


def text_chunk(ctx: ToolContext) -> Any:
    inp = ctx.input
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


def text_regex_extract(ctx: ToolContext) -> Any:
    inp = ctx.input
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


def text_count_tokens_approx(ctx: ToolContext) -> Any:
    inp = ctx.input
    if not isinstance(inp.get("text"), str):
        raise ToolExecutionError("INVALID_INPUT", "text must be a string.")
    text = inp["text"]
    chars = len(text)
    words = len(text.strip().split()) if text.strip() else 0
    lines = len(text.splitlines()) if text else 0
    return {"approxTokens": max(1 if words > 0 else 0, math.ceil(chars / 4)), "words": words, "lines": lines, "chars": chars}


def text_diff(ctx: ToolContext) -> Any:
    inp = ctx.input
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


def text_redact_pii(ctx: ToolContext) -> Any:
    inp = ctx.input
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
            if 13 <= len(digits) <= 19 and luhn_valid(digits):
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


def text_template_render(ctx: ToolContext) -> Any:
    inp = ctx.input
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


HANDLERS: Dict[str, Handler] = {
    "text.chunk": text_chunk,
    "text.regex_extract": text_regex_extract,
    "text.count_tokens_approx": text_count_tokens_approx,
    "text.diff": text_diff,
    "text.redact_pii": text_redact_pii,
    "text.template_render": text_template_render,
}
