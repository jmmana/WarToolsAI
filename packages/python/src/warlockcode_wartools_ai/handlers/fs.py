from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, List

from .._lib.errors import ToolExecutionError
from .._lib.sandbox import resolve_sandbox_path
from .context import Handler, ToolContext


def fs_list_dir(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    _, target, rel = resolve_sandbox_path(security.fs_root, str(inp.get("relativePath") or "."))
    recursive = bool(inp.get("recursive"))
    max_depth = max(1, min(int(inp.get("maxDepth") or 2), 5))
    entries: List[Dict[str, Any]] = []

    def walk(d: str, prefix: str, depth: int) -> None:
        for item in sorted(os.scandir(d), key=lambda e: e.name):
            display = f"{prefix}/{item.name}" if prefix else item.name
            if item.is_dir(follow_symlinks=False):
                entries.append({"name": display, "type": "dir", "sizeBytes": 0})
                if recursive and depth < max_depth:
                    walk(item.path, display, depth + 1)
            elif item.is_file(follow_symlinks=False):
                entries.append({"name": display, "type": "file", "sizeBytes": item.stat().st_size})

    walk(target, "", 1)
    return {"path": rel, "entries": entries}


def fs_read_file(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    rel_inp = str(inp.get("relativePath") or "")
    if not rel_inp:
        raise ToolExecutionError("INVALID_INPUT", "relativePath is required.")
    _, target, rel = resolve_sandbox_path(security.fs_root, rel_inp)
    if not os.path.isfile(target):
        raise ToolExecutionError("FILE_NOT_FOUND", f'File "{rel}" does not exist in sandbox.')
    content = Path(target).read_text(encoding="utf-8")
    all_lines = content.split("\n")
    start_line = max(1, int(inp.get("startLine") or 1))
    end_line = min(len(all_lines), int(inp.get("endLine") or len(all_lines)))
    max_chars = min(int(inp.get("maxChars") or security.max_output_chars or 16000), 32000)
    sliced = "\n".join(all_lines[start_line - 1 : end_line])
    truncated = len(sliced) > max_chars or end_line < len(all_lines)
    return {"path": rel, "content": sliced[:max_chars], "totalLines": len(all_lines), "truncated": truncated}


def fs_write_file(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    rel_inp = str(inp.get("relativePath") or "")
    content = inp.get("content")
    if not isinstance(content, str):
        raise ToolExecutionError("INVALID_INPUT", "content is required and must be a string.")
    if not rel_inp:
        raise ToolExecutionError("INVALID_INPUT", "relativePath is required.")
    _, target, rel = resolve_sandbox_path(security.fs_root, rel_inp, for_write=True)
    overwrite = inp.get("overwrite") is not False
    existed = os.path.exists(target)
    if existed and not overwrite:
        raise ToolExecutionError("FILE_EXISTS", f'File "{rel}" already exists.')
    os.makedirs(os.path.dirname(target), exist_ok=True)
    Path(target).write_text(content, encoding="utf-8")
    return {"path": rel, "bytesWritten": len(content.encode("utf-8")), "created": not existed}


def fs_search_text(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    query = str(inp.get("query") or "")
    if not query:
        raise ToolExecutionError("INVALID_INPUT", "query is required.")
    real_root, target, _ = resolve_sandbox_path(security.fs_root, str(inp.get("relativePath") or "."))
    max_results = min(int(inp.get("maxResults") or 50), 200)
    matches: List[Dict[str, Any]] = []

    def scan(d: str) -> None:
        for item in sorted(os.scandir(d), key=lambda e: e.name):
            if len(matches) >= max_results:
                return
            if item.is_dir(follow_symlinks=False):
                scan(item.path)
            elif item.is_file(follow_symlinks=False):
                try:
                    txt = Path(item.path).read_text(encoding="utf-8")
                except Exception:
                    continue
                for idx, line in enumerate(txt.split("\n"), start=1):
                    if len(matches) >= max_results:
                        return
                    if query in line:
                        matches.append(
                            {
                                "file": os.path.relpath(item.path, real_root).replace("\\", "/"),
                                "line": idx,
                                "snippet": line.strip()[:160],
                            }
                        )

    scan(target)
    return {"matches": matches, "totalMatches": len(matches)}


HANDLERS: Dict[str, Handler] = {
    "fs.list_dir": fs_list_dir,
    "fs.read_file": fs_read_file,
    "fs.write_file": fs_write_file,
    "fs.search_text": fs_search_text,
}
