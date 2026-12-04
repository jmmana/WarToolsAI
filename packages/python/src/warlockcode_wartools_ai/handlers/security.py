from __future__ import annotations

import re
import urllib.parse
from typing import Any, Dict, List

from .._lib.errors import ToolExecutionError
from .._lib.net import is_private_ip
from .._lib.patterns import MAX_INPUT_CHARS, redact_secrets
from ..runtime.vault import PLACEHOLDER_PREFIX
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


def _vault(ctx: ToolContext) -> Any:
    if ctx.vault is None:
        raise ToolExecutionError("INTERNAL_ERROR", "Secret vault is not available.")
    return ctx.vault


def security_restore_secrets(ctx: ToolContext) -> Any:
    text = ctx.input.get("text")
    if not isinstance(text, str):
        raise ToolExecutionError("INVALID_INPUT", "text is required and must be a string.")
    if len(text) > MAX_INPUT_CHARS:
        raise ToolExecutionError("INVALID_INPUT", "text exceeds %d characters." % MAX_INPUT_CHARS)
    vault_id = ctx.input.get("vaultId")
    if vault_id is not None and not isinstance(vault_id, str):
        raise ToolExecutionError("INVALID_INPUT", "vaultId must be a string.")
    return {"restoredText": _vault(ctx).restore(ctx.session_id, vault_id, text)}


def security_vault_clear(ctx: ToolContext) -> Any:
    return {"cleared": _vault(ctx).clear(ctx.session_id)}


def security_redact_secrets(ctx: ToolContext) -> Any:
    text = ctx.input.get("text")
    if not isinstance(text, str):
        raise ToolExecutionError("INVALID_INPUT", "text is required and must be a string.")
    if len(text) > MAX_INPUT_CHARS:
        raise ToolExecutionError("INVALID_INPUT", "text exceeds %d characters." % MAX_INPUT_CHARS)
    use_vault = ctx.input.get("vault")
    if use_vault is not None and not isinstance(use_vault, bool):
        raise ToolExecutionError("INVALID_INPUT", "vault must be a boolean.")
    if use_vault:
        vault = _vault(ctx)
        # A literal <SECRET_n> in the input would be indistinguishable from a vault placeholder on restore.
        if PLACEHOLDER_PREFIX in text:
            raise ToolExecutionError("INVALID_INPUT", "text already contains a <SECRET_n> placeholder.")
        vault_id = vault.open(ctx.session_id)
        redacted, findings = redact_secrets(text, lambda _t, value: vault.add(ctx.session_id, value))
        return {"redactedText": redacted, "count": sum(f["count"] for f in findings), "findings": findings, "vaultId": vault_id}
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
    "security.restore_secrets": security_restore_secrets,
    "security.vault_clear": security_vault_clear,
    "security.url_inspect": security_url_inspect,
}
