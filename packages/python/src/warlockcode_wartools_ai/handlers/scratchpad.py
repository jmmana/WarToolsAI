from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def scratchpad_set_plan(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


def scratchpad_update_step(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


def scratchpad_add_note(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


def scratchpad_get_workspace(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


HANDLERS: Dict[str, Handler] = {
    "scratchpad.set_plan": scratchpad_set_plan,
    "scratchpad.update_step": scratchpad_update_step,
    "scratchpad.add_note": scratchpad_add_note,
    "scratchpad.get_workspace": scratchpad_get_workspace,
}
