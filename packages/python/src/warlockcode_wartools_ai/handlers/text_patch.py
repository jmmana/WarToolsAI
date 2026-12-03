from __future__ import annotations

from .._lib.errors import ToolExecutionError
from .._lib.patchapply import PatchError, apply_patch, parse_patch


def _apply_patch(ctx):
    inp = ctx.input
    original = inp.get("original")
    patch = inp.get("patch")
    if not isinstance(original, str):
        raise ToolExecutionError("INVALID_INPUT", '"original" must be a string.')
    if not isinstance(patch, str):
        raise ToolExecutionError("INVALID_INPUT", '"patch" must be a string.')
    try:
        hunks = parse_patch(patch)
        patched, additions, deletions = apply_patch(original, hunks)
    except PatchError as err:
        code = "PATCH_CONFLICT" if err.kind == "conflict" else "INVALID_INPUT"
        raise ToolExecutionError(code, str(err))
    return {"patched": patched, "hunksApplied": len(hunks), "additions": additions, "deletions": deletions}


HANDLERS = {"text.apply_patch": _apply_patch}
