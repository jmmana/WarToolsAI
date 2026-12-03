from __future__ import annotations

import re
from typing import Any, Dict, List

from .._lib.common import parse_iso_datetime
from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def validate_batch_rules(ctx: ToolContext) -> Any:
    inp = ctx.input
    records = inp.get("records") if isinstance(inp.get("records"), list) else []
    rules = inp.get("rules") if isinstance(inp.get("rules"), dict) else {}
    errors: List[Dict[str, Any]] = []
    valid_count = 0
    for idx, rec in enumerate(records):
        ok = True
        rec_obj = rec if isinstance(rec, dict) else {}
        for field, rule in rules.items():
            if not isinstance(rule, dict):
                continue
            val = rec_obj.get(field)
            if rule.get("required") and (val is None or val == ""):
                errors.append({"index": idx, "field": field, "message": "Field is required"})
                ok = False
                continue
            if val is None:
                continue
            if isinstance(rule.get("min"), (int, float)) and float(val) < float(rule["min"]):
                errors.append({"index": idx, "field": field, "message": f"Must be >= {rule['min']}"})
                ok = False
            if isinstance(rule.get("max"), (int, float)) and float(val) > float(rule["max"]):
                errors.append({"index": idx, "field": field, "message": f"Must be <= {rule['max']}"})
                ok = False
            if rule.get("email") and not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", str(val)):
                errors.append({"index": idx, "field": field, "message": "Invalid email format"})
                ok = False
            if rule.get("iso_date"):
                try:
                    parse_iso_datetime(str(val))
                except ToolExecutionError:
                    errors.append({"index": idx, "field": field, "message": "Invalid ISO date"})
                    ok = False
            if isinstance(rule.get("enum"), list) and val not in rule["enum"]:
                errors.append({"index": idx, "field": field, "message": f"Must be one of: {', '.join(map(str, rule['enum']))}"})
                ok = False
            if isinstance(rule.get("regex"), str) and not re.search(rule["regex"], str(val)):
                errors.append({"index": idx, "field": field, "message": f"Does not match pattern {rule['regex']}"})
                ok = False
        if ok:
            valid_count += 1
    return {"validCount": valid_count, "invalidCount": len(records) - valid_count, "errors": errors}


HANDLERS: Dict[str, Handler] = {
    "validate.batch_rules": validate_batch_rules,
}
