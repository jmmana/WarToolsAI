from __future__ import annotations

import re
from typing import Any, Dict, List

from .._lib.html import strip_html
from .context import Handler, ToolContext


def doc_extract_tables(ctx: ToolContext) -> Any:
    inp = ctx.input
    content = str(inp.get("content") or "")
    fmt = str(inp.get("format") or "markdown")
    tables: List[Dict[str, Any]] = []
    if fmt == "markdown":
        lines = [l.strip() for l in content.split("\n")]
        i = 0
        while i < len(lines) - 1:
            if lines[i].startswith("|") and re.match(r"^\|[\s:|-]+\|?$", lines[i + 1]):
                headers = [c.strip() for c in lines[i].split("|")[1:-1]]
                rows: List[Dict[str, str]] = []
                j = i + 2
                while j < len(lines) and lines[j].startswith("|"):
                    cells = [c.strip() for c in lines[j].split("|")[1:-1]]
                    rows.append({h: (cells[idx] if idx < len(cells) else "") for idx, h in enumerate(headers)})
                    j += 1
                tables.append({"headers": headers, "rows": rows})
                i = j
            else:
                i += 1
    else:
        for tbl in re.findall(r"<table[\s\S]*?</table>", content, re.IGNORECASE):
            tr_list = re.findall(r"<tr[\s\S]*?</tr>", tbl, re.IGNORECASE)
            if not tr_list:
                continue
            def _cells(tr: str) -> List[str]:
                return [strip_html(c) for c in re.findall(r"<t[hd][^>]*>([\s\S]*?)</t[hd]>", tr, re.IGNORECASE)]
            headers = _cells(tr_list[0])
            rows = []
            for tr in tr_list[1:]:
                cs = _cells(tr)
                rows.append({h: (cs[idx] if idx < len(cs) else "") for idx, h in enumerate(headers)})
            tables.append({"headers": headers, "rows": rows})
    return {"tables": tables, "tableCount": len(tables)}


def doc_to_markdown_report(ctx: ToolContext) -> Any:
    inp = ctx.input
    title = str(inp.get("title") or "Report")
    summary = inp.get("summary") if isinstance(inp.get("summary"), str) else ""
    sections = inp.get("sections") if isinstance(inp.get("sections"), list) else []
    out = [f"# {title}", ""]
    if summary:
        out.extend([summary, ""])
    for sec in sections:
        if not isinstance(sec, dict):
            continue
        if sec.get("heading"):
            out.extend([f"## {sec['heading']}", ""])
        if sec.get("body"):
            out.extend([str(sec["body"]), ""])
        tbl = sec.get("table")
        if isinstance(tbl, list) and tbl and isinstance(tbl[0], dict):
            cols = list(tbl[0].keys())
            out.append(f"| {' | '.join(cols)} |")
            out.append(f"| {' | '.join('---' for _ in cols)} |")
            for row in tbl:
                out.append(f"| {' | '.join(str(row.get(c, '')) for c in cols)} |")
            out.append("")
    md = "\n".join(out).strip()
    return {"markdown": md, "charCount": len(md)}


HANDLERS: Dict[str, Handler] = {
    "doc.extract_tables": doc_extract_tables,
    "doc.to_markdown_report": doc_to_markdown_report,
}
