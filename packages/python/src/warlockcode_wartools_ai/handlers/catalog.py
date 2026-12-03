from __future__ import annotations

from typing import Any, Dict

from .context import Handler, ToolContext


def catalog_search(ctx: ToolContext) -> Any:
    inp, catalog, active_tools = ctx.input, ctx.catalog, ctx.active_tools
    query = str(inp.get("query") or "").lower()
    domain = str(inp.get("domain")).lower() if isinstance(inp.get("domain"), str) and inp.get("domain") else None
    include_disabled = inp.get("includeDisabled") is not False
    results = []
    for t in catalog:
        enabled = t["name"] in active_tools
        if not include_disabled and not enabled:
            continue
        if domain and t["domain"] != domain:
            continue
        if not query or query in t["name"].lower() or query in t["summary"].lower() or query in t["domain"].lower():
            results.append({"name": t["name"], "domain": t["domain"], "enabled": enabled, "summary": t["summary"]})
    return {"results": results}


HANDLERS: Dict[str, Handler] = {
    "catalog.search": catalog_search,
}
