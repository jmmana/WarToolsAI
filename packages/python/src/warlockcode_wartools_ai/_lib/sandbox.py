from __future__ import annotations

import os
from typing import List, Tuple

from .errors import ToolExecutionError


def resolve_sandbox_path(fs_root: str, relative_path: str = ".", for_write: bool = False) -> Tuple[str, str, str]:
    rel_input = relative_path or "."
    if "\x00" in rel_input:
        raise ToolExecutionError("SANDBOX_PATH_DENIED", "Null bytes are not permitted in sandbox paths.")
    if os.path.isabs(rel_input):
        raise ToolExecutionError("SANDBOX_PATH_DENIED", "Absolute paths are not permitted inside sandbox.")

    root_candidate = os.path.abspath(fs_root or "./workspace")
    os.makedirs(root_candidate, exist_ok=True)
    real_root = os.path.realpath(root_candidate)
    candidate = os.path.abspath(os.path.join(real_root, rel_input))
    initial_rel = os.path.relpath(candidate, real_root)

    if initial_rel.startswith("..") or os.path.isabs(initial_rel):
        raise ToolExecutionError("SANDBOX_PATH_DENIED", "Requested path escapes configured fsRoot.")

    check_path = candidate
    missing: List[str] = []
    while True:
        if os.path.lexists(check_path):
            if os.path.islink(check_path) and not os.path.exists(check_path):
                raise ToolExecutionError("SANDBOX_PATH_DENIED", "Symlink target escapes configured fsRoot.")
            real_checked = os.path.realpath(check_path)
            rel_real = os.path.relpath(real_checked, real_root)
            if rel_real.startswith("..") or os.path.isabs(rel_real):
                raise ToolExecutionError("SANDBOX_PATH_DENIED", "Symlink target escapes configured fsRoot.")
            target = os.path.join(real_checked, *reversed(missing)) if missing else real_checked
            display_rel = "." if initial_rel == "." else initial_rel.replace("\\", "/")
            return real_root, target, display_rel
        parent = os.path.dirname(check_path)
        if parent == check_path:
            raise ToolExecutionError("SANDBOX_PATH_DENIED", "Invalid sandbox path.")
        missing.append(os.path.basename(check_path))
        check_path = parent
