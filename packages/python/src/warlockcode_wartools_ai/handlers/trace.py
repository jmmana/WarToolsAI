from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def trace_log_event(ctx: ToolContext) -> Any:
    inp = ctx.input
    step = str(inp.get("step") or "")
    message = str(inp.get("message") or "")
    if not step or not message:
        raise ToolExecutionError("INVALID_INPUT", "step and message are required.")
    level = str(inp.get("level")) if inp.get("level") in ("info", "warn", "error") else "info"
    ts = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    count = ctx.trace_sink.record(
        ctx.session_id,
        {
            "timestamp": ts,
            "level": level,
            "step": step,
            "message": message,
            "metadata": inp.get("metadata") if isinstance(inp.get("metadata"), dict) else None,
        },
    )
    return {"recorded": True, "timestamp": ts, "eventCount": count}


HANDLERS: Dict[str, Handler] = {
    "trace.log_event": trace_log_event,
}
