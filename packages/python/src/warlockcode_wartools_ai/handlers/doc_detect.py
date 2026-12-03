from __future__ import annotations

import re
from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext

_CODE_START = re.compile(r"^(def |function |class |import |const |let |var |public |private |#include|using |package |return )")
_KEY = re.compile(r"^[A-Za-z0-9_-]+:( .*)?$")
_YAML_LINE = re.compile(r"^[ \t]*([A-Za-z0-9_-]+:( .*)?|- .*)$")
_HEADING = re.compile(r"^#{1,6} ")


def _detect(text: str) -> Dict[str, Any]:
    t = text[:512].strip()
    if not t:
        return {"type": "empty", "suggestedTool": None}
    lower = t.lower()
    lines = [l.rstrip("\r") if l.endswith("\r") else l for l in t.split("\n")]
    nonblank = [l for l in lines if l.strip() != ""]

    if t[0] == "{" and '"' in t:
        return {"type": "json", "suggestedTool": "json.query"}
    if t[0] == "[":
        rest = t[1:].lstrip()
        if rest and rest[0] in '{["-0123456789tfn]':
            return {"type": "json", "suggestedTool": "json.query"}
    if lower.startswith("<!doctype html") or lower.startswith("<html") or (t[0] == "<" and "</" in lower):
        return {"type": "html", "suggestedTool": "doc.extract_tables"}
    if any(_HEADING.match(l) or l.startswith("```") or (l.startswith("|") and "---" in l) for l in lines) or ("](" in t and "[" in t):
        return {"type": "markdown", "suggestedTool": "doc.extract_tables"}
    if any(_CODE_START.match(l.lstrip()) for l in nonblank) or any(l.endswith(";") or l.endswith("{") for l in nonblank):
        return {"type": "code", "suggestedTool": "text.chunk"}
    first5 = nonblank[:5]
    if len(nonblank) >= 2:
        for d in (",", ";", "\t"):
            k = first5[0].count(d)
            if k >= 1 and all(l.count(d) == k for l in first5):
                return {"type": "csv", "suggestedTool": "csv.parse"}
    if (nonblank[0] == "---" or _KEY.match(nonblank[0])) and all(l == "---" or _YAML_LINE.match(l) for l in first5):
        return {"type": "yaml", "suggestedTool": "text.chunk"}
    return {"type": "text", "suggestedTool": "text.chunk"}


def doc_detect_type(ctx: ToolContext) -> Any:
    text = ctx.input.get("text")
    if not isinstance(text, str):
        raise ToolExecutionError("INVALID_INPUT", "text must be a string.")
    return _detect(text)


HANDLERS: Dict[str, Handler] = {
    "doc.detect_type": doc_detect_type,
}
