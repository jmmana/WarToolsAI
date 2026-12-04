from __future__ import annotations

import re
import urllib.parse
from typing import Any, Dict, List

from .._lib.errors import ToolExecutionError
from .._lib.net import is_private_ip
from .._lib.patterns import MAX_INPUT_CHARS, redact_secrets
from .context import Handler, ToolContext


def security_scan_prompt_injection(ctx: ToolContext) -> Any:
    inp = ctx.input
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


def security_redact_secrets(ctx: ToolContext) -> Any:
    text = ctx.input.get("text")
    if not isinstance(text, str):
        raise ToolExecutionError("INVALID_INPUT", "text is required and must be a string.")
    if len(text) > MAX_INPUT_CHARS:
        raise ToolExecutionError("INVALID_INPUT", "text exceeds %d characters." % MAX_INPUT_CHARS)
    redacted, findings = redact_secrets(text)
    return {"redactedText": redacted, "count": sum(f["count"] for f in findings), "findings": findings}


def security_url_inspect(ctx: ToolContext) -> Any:
    inp = ctx.input
    raw_url = str(inp.get("url") or "")
    p = urllib.parse.urlparse(raw_url)
    if not p.scheme or not p.netloc:
        return {"valid": False, "protocol": "", "host": "", "isPrivateNetwork": False, "isPunycode": False, "queryParams": {}}
    host = (p.hostname or "").lower()
    is_local = host == "localhost" or host.endswith(".local") or host.endswith(".internal") or is_private_ip(host)
    query_params = {k: v[0] if v else "" for k, v in urllib.parse.parse_qs(p.query, keep_blank_values=True).items()}
    return {
        "valid": True,
        "protocol": p.scheme,
        "host": host,
        "isPrivateNetwork": is_local,
        "isPunycode": "xn--" in host,
        "queryParams": query_params,
    }


HANDLERS: Dict[str, Handler] = {
    "security.scan_prompt_injection": security_scan_prompt_injection,
    "security.redact_secrets": security_redact_secrets,
    "security.url_inspect": security_url_inspect,
}
