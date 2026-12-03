from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def state_checkpoint(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


HANDLERS: Dict[str, Handler] = {
    "state.checkpoint": state_checkpoint,
}
