from __future__ import annotations

import json
import re
from typing import Any, Dict, List

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def validate_json_schema_simple(data: Any, schema: Dict[str, Any], cur_path: str = "$") -> List[Dict[str, str]]:
    errors: List[Dict[str, str]] = []
    expected_type = schema.get("type")
    if expected_type:
        if data is None:
            actual = "null"
        elif isinstance(data, bool):
            actual = "boolean"
        elif isinstance(data, (int, float)):
            actual = "number"
        elif isinstance(data, str):
            actual = "string"
        elif isinstance(data, list):
            actual = "array"
        elif isinstance(data, dict):
            actual = "object"
        else:
            actual = type(data).__name__
        expected = "number" if expected_type == "integer" else expected_type
        if actual != expected:
            errors.append({"path": cur_path, "message": f"Expected {expected_type}, got {actual}"})
            return errors

    if isinstance(data, (int, float)) and not isinstance(data, bool):
        if "minimum" in schema and data < schema["minimum"]:
            errors.append({"path": cur_path, "message": f"Value {data} is less than minimum {schema['minimum']}"})
        if "maximum" in schema and data > schema["maximum"]:
            errors.append({"path": cur_path, "message": f"Value {data} exceeds maximum {schema['maximum']}"})
    if isinstance(data, str):
        if "minLength" in schema and len(data) < schema["minLength"]:
            errors.append({"path": cur_path, "message": f"Length must be >= {schema['minLength']}"})
        if "maxLength" in schema and len(data) > schema["maxLength"]:
            errors.append({"path": cur_path, "message": f"Length must be <= {schema['maxLength']}"})
    if isinstance(schema.get("enum"), list) and data not in schema["enum"]:
        errors.append({"path": cur_path, "message": f"Value must be one of: {', '.join(map(str, schema['enum']))}"})
    if isinstance(data, dict):
        for req_key in schema.get("required") or []:
            if req_key not in data or data[req_key] is None:
                errors.append({"path": f"{cur_path}.{req_key}", "message": "Required field is missing"})
        for k, prop_schema in (schema.get("properties") or {}).items():
            if k in data and isinstance(prop_schema, dict):
                errors.extend(validate_json_schema_simple(data[k], prop_schema, f"{cur_path}.{k}"))
    return errors


def query_json_path(root: Any, expr: str) -> List[Any]:
    clean = re.sub(r"^\$\.?", "", expr.strip())
    if not clean:
        return [root]
    tokens = [t for t in re.sub(r"\[(\d+|\*)\]", r".\1", clean).split(".") if t]
    current: List[Any] = [root]
    for tok in tokens:
        nxt: List[Any] = []
        for item in current:
            if tok == "*":
                if isinstance(item, list):
                    nxt.extend(item)
                elif isinstance(item, dict):
                    nxt.extend(item.values())
            elif tok.isdigit() and isinstance(item, list):
                idx = int(tok)
                if idx < len(item):
                    nxt.append(item[idx])
            elif isinstance(item, dict) and tok in item:
                nxt.append(item[tok])
        current = nxt
    return current


def json_query(ctx: ToolContext) -> Any:
    inp = ctx.input
    parsed = inp.get("data")
    if isinstance(parsed, str):
        try:
            parsed = json.loads(parsed)
        except Exception:
            raise ToolExecutionError("INVALID_INPUT", "data string is not valid JSON.")
    matches = query_json_path(parsed, str(inp.get("expression") or "$"))
    return {"matches": matches, "count": len(matches)}


def _escape_newlines_in_strings(raw: str) -> str:
    out: List[str] = []
    in_str = False
    esc = False
    for ch in raw:
        if in_str:
            if esc:
                esc = False
                out.append(ch)
            elif ch == "\\":
                esc = True
                out.append(ch)
            elif ch == '"':
                in_str = False
                out.append(ch)
            elif ch == "\n":
                out.append("\\n")
            elif ch == "\r":
                out.append("\\r")
            else:
                out.append(ch)
        else:
            if ch == '"':
                in_str = True
            out.append(ch)
    return "".join(out)


def json_repair(ctx: ToolContext) -> Any:
    inp = ctx.input
    raw = str(inp.get("rawText") or "")
    fixes: List[str] = []
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", raw, re.IGNORECASE)
    if fenced:
        raw = fenced.group(1)
        fixes.append("stripped_markdown_fence")
    raw = raw.strip()
    if re.search(r",\s*[}\]]", raw):
        raw = re.sub(r",\s*([}\]])", r"\1", raw)
        fixes.append("removed_trailing_commas")
    if "'" in raw and '"' not in raw:
        raw = raw.replace("'", '"')
        fixes.append("normalized_single_quotes")
    escaped = _escape_newlines_in_strings(raw)
    if escaped != raw:
        raw = escaped
        fixes.append("escaped_newlines_in_strings")
    open_braces = raw.count("{") - raw.count("}")
    if open_braces > 0:
        raw += "}" * open_braces
        fixes.append("closed_missing_braces")
    open_brackets = raw.count("[") - raw.count("]")
    if open_brackets > 0:
        raw += "]" * open_brackets
        fixes.append("closed_missing_brackets")
    try:
        return {"repaired": True, "data": json.loads(raw), "fixesApplied": fixes, "repairsApplied": list(fixes)}
    except Exception:
        raise ToolExecutionError("REPAIR_FAILED", "Could not repair malformed JSON input.")


def json_validate(ctx: ToolContext) -> Any:
    inp = ctx.input
    schema = inp.get("schema")
    if not isinstance(schema, dict):
        raise ToolExecutionError("INVALID_INPUT", "schema object is required.")
    errs = validate_json_schema_simple(inp.get("data"), schema)
    return {"valid": len(errs) == 0, "errors": errs}


def json_diff(ctx: ToolContext) -> Any:
    inp = ctx.input
    if not isinstance(inp.get("before"), dict) or not isinstance(inp.get("after"), dict):
        raise ToolExecutionError("INVALID_INPUT", "before and after must be JSON objects.")
    before = inp["before"]
    after = inp["after"]
    added: Dict[str, Any] = {}
    removed: Dict[str, Any] = {}
    modified: Dict[str, Any] = {}
    for k, v in after.items():
        if k not in before:
            added[k] = v
        elif json.dumps(before[k], sort_keys=True) != json.dumps(v, sort_keys=True):
            modified[k] = {"before": before[k], "after": v}
    for k, v in before.items():
        if k not in after:
            removed[k] = v
    return {"hasChanges": bool(added or removed or modified), "added": added, "removed": removed, "modified": modified}


def json_flatten(ctx: ToolContext) -> Any:
    inp = ctx.input
    data = inp.get("data")
    if not isinstance(data, dict):
        raise ToolExecutionError("INVALID_INPUT", "data must be a JSON object.")
    mode = "unflatten" if inp.get("mode") == "unflatten" else "flatten"
    sep = str(inp.get("separator") or ".")
    if mode == "flatten":
        out: Dict[str, Any] = {}

        def walk(obj: Dict[str, Any], prefix: str = "") -> None:
            for k, v in obj.items():
                key = f"{prefix}{sep}{k}" if prefix else k
                if isinstance(v, dict):
                    walk(v, key)
                else:
                    out[key] = v

        walk(data)
        return {"result": out}
    out_unflat: Dict[str, Any] = {}
    for flat_k, val in data.items():
        parts = flat_k.split(sep)
        cur = out_unflat
        for p in parts[:-1]:
            if p not in cur or not isinstance(cur[p], dict):
                cur[p] = {}
            cur = cur[p]
        cur[parts[-1]] = val
    return {"result": out_unflat}


HANDLERS: Dict[str, Handler] = {
    "json.query": json_query,
    "json.repair": json_repair,
    "json.validate": json_validate,
    "json.diff": json_diff,
    "json.flatten": json_flatten,
}
