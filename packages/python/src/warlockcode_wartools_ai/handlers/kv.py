from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any, Dict

from .._lib.common import clean_number
from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def kv_set(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


def kv_get(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
    key = str(inp.get("key") or "")
    if not key:
        raise ToolExecutionError("INVALID_INPUT", "key is required.")
    namespace = str(inp.get("namespace") or "default")
    entry = store.get(session_id, namespace, key)
    if not entry:
        return {"found": False, "key": key, "value": None, "updatedAt": None}
    return {"found": True, "key": key, "value": entry["value"], "updatedAt": entry["updatedAt"]}


def kv_delete(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
    key = str(inp.get("key") or "")
    if not key:
        raise ToolExecutionError("INVALID_INPUT", "key is required.")
    namespace = str(inp.get("namespace") or "default")
    return {"deleted": store.delete(session_id, namespace, key), "key": key}


def kv_list(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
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


def kv_incr(ctx: ToolContext) -> Any:
    inp, store, session_id = ctx.input, ctx.store, ctx.session_id
    key = str(inp.get("key") or "")
    if not key:
        raise ToolExecutionError("INVALID_INPUT", "key is required.")
    delta = inp.get("delta") if isinstance(inp.get("delta"), (int, float)) else 1
    namespace = str(inp.get("namespace") or "default")
    existing = store.get(session_id, namespace, key)
    current_num = existing["value"] if existing and isinstance(existing.get("value"), (int, float)) and not isinstance(existing.get("value"), bool) else 0
    next_num = clean_number(current_num + delta)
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


HANDLERS: Dict[str, Handler] = {
    "kv.set": kv_set,
    "kv.get": kv_get,
    "kv.delete": kv_delete,
    "kv.list": kv_list,
    "kv.incr": kv_incr,
}
