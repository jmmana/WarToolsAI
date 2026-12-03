from __future__ import annotations

import csv
import re
from typing import Any, Dict, List, Optional, Tuple

from .._lib.common import clean_number
from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def parse_csv_lines(csv_text: str, explicit_delimiter: Optional[str] = None) -> Tuple[List[str], List[Dict[str, Any]]]:
    lines = [l for l in csv_text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if l.strip()]
    if not lines:
        return [], []
    delim = explicit_delimiter or ("\t" if "\t" in lines[0] else ";" if ";" in lines[0] else ",")
    reader = csv.reader(lines, delimiter=delim)
    parsed_rows = list(reader)
    headers = [h.strip() for h in parsed_rows[0]]
    rows: List[Dict[str, Any]] = []
    for raw_cols in parsed_rows[1:]:
        row: Dict[str, Any] = {}
        for idx, h in enumerate(headers):
            raw = raw_cols[idx].strip() if idx < len(raw_cols) else ""
            if raw == "":
                row[h] = None
            elif re.match(r"^-?\d+(\.\d+)?$", raw):
                row[h] = float(raw) if "." in raw else int(raw)
            elif raw in ("true", "false"):
                row[h] = raw == "true"
            else:
                row[h] = raw
        rows.append(row)
    return headers, rows


def csv_parse(ctx: ToolContext) -> Any:
    inp = ctx.input
    headers, rows = parse_csv_lines(str(inp.get("csvText") or ""), inp.get("delimiter"))
    offset = max(0, int(inp.get("offset") or 0))
    limit = max(1, min(int(inp.get("limit") or 100), 500))
    sliced = rows[offset : offset + limit]
    return {"headers": headers, "rows": sliced, "totalRows": len(rows), "returnedRows": len(sliced)}


def csv_summarize(ctx: ToolContext) -> Any:
    inp = ctx.input
    if not isinstance(inp.get("csvText"), str):
        raise ToolExecutionError("INVALID_INPUT", "csvText is required and must be a string.")
    sample_size = max(1, min(int(inp.get("sampleSize") or 5), 20))
    headers, rows = parse_csv_lines(str(inp.get("csvText") or ""))
    cols = []
    for name in headers:
        vals = [r.get(name) for r in rows]
        non_null = [v for v in vals if v is not None]
        if not non_null:
            inferred = "unknown"
        elif all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in non_null):
            inferred = "number"
        elif all(isinstance(v, bool) for v in non_null):
            inferred = "boolean"
        else:
            inferred = "string"
        samples: List[Any] = []
        for v in non_null:
            if v not in samples:
                samples.append(v)
            if len(samples) >= sample_size:
                break
        cols.append({"name": name, "inferredType": inferred, "nullCount": len(vals) - len(non_null), "sampleValues": samples})
    return {"rowCount": len(rows), "columns": cols}


def csv_filter_aggregate(ctx: ToolContext) -> Any:
    inp = ctx.input
    if not isinstance(inp.get("csvText"), str):
        raise ToolExecutionError("INVALID_INPUT", "csvText is required and must be a string.")
    _, rows = parse_csv_lines(str(inp.get("csvText") or ""))
    flt = inp.get("filter") if isinstance(inp.get("filter"), dict) else None
    if flt and flt.get("field"):
        field = flt["field"]
        op = flt.get("op")
        target_val = flt.get("value")
        filtered = []
        for r in rows:
            v = r.get(field)
            if op == "eq" and v == target_val:
                filtered.append(r)
            elif op == "gt" and v is not None and float(v) > float(target_val):  # type: ignore[arg-type]
                filtered.append(r)
            elif op == "lt" and v is not None and float(v) < float(target_val):  # type: ignore[arg-type]
                filtered.append(r)
            elif op == "contains" and str(target_val or "") in str(v or ""):
                filtered.append(r)
            elif op not in ("eq", "gt", "lt", "contains"):
                filtered.append(r)
    else:
        filtered = rows

    group_by = inp.get("groupBy") if isinstance(inp.get("groupBy"), str) and inp.get("groupBy") else None
    aggs = inp.get("aggregations") if isinstance(inp.get("aggregations"), list) else [{"field": "*", "op": "count"}]
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for r in filtered:
        g_key = str(r.get(group_by)) if group_by else "__all__"
        groups.setdefault(g_key, []).append(r)
    results: List[Dict[str, Any]] = []
    for g_val, g_rows in groups.items():
        row: Dict[str, Any] = {group_by: g_val} if group_by else {}
        for agg in aggs:
            af, aop = agg["field"], agg["op"]
            label = f"{aop}_{af}"
            if aop == "count":
                row[label] = len(g_rows)
            else:
                nums = [float(r[af]) for r in g_rows if isinstance(r.get(af), (int, float))]
                if aop == "sum":
                    row[label] = clean_number(sum(nums))
                elif aop == "avg":
                    row[label] = clean_number(round(sum(nums) / len(nums), 4)) if nums else 0
                elif aop == "min":
                    row[label] = clean_number(min(nums)) if nums else None
                elif aop == "max":
                    row[label] = clean_number(max(nums)) if nums else None
        results.append(row)
    return {"results": results, "matchedRows": len(filtered)}


HANDLERS: Dict[str, Handler] = {
    "csv.parse": csv_parse,
    "csv.summarize": csv_summarize,
    "csv.filter_aggregate": csv_filter_aggregate,
}
