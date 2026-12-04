from __future__ import annotations

from typing import Any

from .._lib.errors import ToolExecutionError
from .._lib.logtemplate import cluster_lines

MAX_LINES = 10000
MAX_CLUSTERS = 500


def cluster_templates(ctx: Any) -> Any:
    inp = ctx.input
    lines = inp.get("lines")
    if not isinstance(lines, list) or any(not isinstance(l, str) for l in lines):
        raise ToolExecutionError("INVALID_INPUT", "lines must be an array of strings.")
    if len(lines) > MAX_LINES:
        raise ToolExecutionError("INVALID_INPUT", f"lines must have at most {MAX_LINES} entries.")
    max_clusters = 50
    mc = inp.get("maxClusters")
    if mc is not None:
        if isinstance(mc, bool) or not isinstance(mc, (int, float)) or int(mc) != mc or mc < 1 or mc > MAX_CLUSTERS:
            raise ToolExecutionError("INVALID_INPUT", f"maxClusters must be an integer between 1 and {MAX_CLUSTERS}.")
        max_clusters = int(mc)
    all_clusters = cluster_lines(lines)
    return {"clusters": all_clusters[:max_clusters], "totalClusters": len(all_clusters)}


HANDLERS = {"logs.cluster_templates": cluster_templates}
