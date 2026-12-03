from __future__ import annotations

import base64
import json
import time
from datetime import datetime, timezone
from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def encoding_base64(ctx: ToolContext) -> Any:
    inp = ctx.input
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


def encoding_jwt_inspect(ctx: ToolContext) -> Any:
    inp = ctx.input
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


HANDLERS: Dict[str, Handler] = {
    "encoding.base64": encoding_base64,
    "encoding.jwt_inspect": encoding_jwt_inspect,
}
