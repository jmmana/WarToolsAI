from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from .._lib.errors import ToolExecutionError

MAX_WINDOW = 200
SEP = "\u0000"

ACTIONS = {
    "blind_retry_error": "Stop retrying the same failing call; change the arguments or use a different tool, then replan.",
    "repeat_same_call": "The same call keeps returning; use its output or try a different approach.",
    "cycle": "Break the cycle: replan the steps and avoid repeating this sequence of calls.",
    "param_oscillation": "Stop oscillating between parameter values; decide from the previous results or ask for input.",
    "stagnation": "Calls produce no new output; replan or ask for clarification.",
    "none": "No loop detected; continue.",
}

Call = Tuple[str, bool, Optional[int]]


def _invalid(msg: str) -> ToolExecutionError:
    return ToolExecutionError("INVALID_INPUT", msg)


def _parse(raw: Any) -> List[Call]:
    if not isinstance(raw, list):
        raise _invalid("traceWindow must be an array of { tool, argsHash, ok, outputLen? }.")
    if len(raw) > MAX_WINDOW:
        raise _invalid(f"traceWindow must have at most {MAX_WINDOW} entries.")
    calls: List[Call] = []
    for i, o in enumerate(raw):
        if not isinstance(o, dict):
            raise _invalid(f"traceWindow[{i}] must be an object.")
        tool = o.get("tool")
        ah = o.get("argsHash")
        ok = o.get("ok")
        if not isinstance(tool, str) or tool == "":
            raise _invalid(f"traceWindow[{i}].tool must be a non-empty string.")
        if not isinstance(ah, str) or ah == "":
            raise _invalid(f"traceWindow[{i}].argsHash must be a non-empty string.")
        if not isinstance(ok, bool):
            raise _invalid(f"traceWindow[{i}].ok must be a boolean.")
        ol = o.get("outputLen")
        out: Optional[int] = None
        if ol is not None:
            if isinstance(ol, bool) or not isinstance(ol, (int, float)) or int(ol) != ol or ol < 0:
                raise _invalid(f"traceWindow[{i}].outputLen must be a non-negative integer.")
            out = int(ol)
        calls.append((tool + SEP + ah, ok, out))
    return calls


def _detect(calls: List[Call]) -> Tuple[str, int]:
    n = len(calls)
    cands: List[Tuple[str, int]] = []
    run = 0
    while run < n and calls[n - 1 - run][0] == calls[n - 1][0]:
        run += 1
    if n > 0 and not calls[n - 1][1]:
        fails = 0
        while fails < run and not calls[n - 1 - fails][1]:
            fails += 1
        if fails >= 2:
            cands.append(("blind_retry_error", min(100, 40 + 20 * (fails - 1))))
    if run >= 3:
        cands.append(("repeat_same_call", min(95, 30 + 20 * (run - 2))))
    p = 2
    while p * 2 <= n:
        t = p
        while t < n and calls[n - 1 - t][0] == calls[n - 1 - t + p][0]:
            t += 1
        k = t // p
        if k >= 2 and any(calls[i][0] != calls[n - p][0] for i in range(n - p, n)):
            cands.append(("cycle", min(100, 20 + 20 * k)))
            break
        p += 1
    tool_of = lambda c: c[0][: c[0].index(SEP)]
    ln = 0
    while ln < n and tool_of(calls[n - 1 - ln]) == tool_of(calls[n - 1]):
        ln += 1
    if ln >= 4:
        distinct = {calls[i][0] for i in range(n - ln, n)}
        if len(distinct) >= 2 and len(distinct) * 2 <= ln:
            cands.append(("param_oscillation", min(90, 30 + 10 * ln)))
    s = 0
    while s < n:
        c = calls[n - 1 - s]
        if not c[1] or c[2] is None or c[2] != calls[n - 1][2]:
            break
        s += 1
    if s >= 5:
        cands.append(("stagnation", min(80, 20 + 10 * s)))
    best = ("none", 0)
    for c in cands:
        if c[1] > best[1]:
            best = c
    return best


def detect_loop(ctx: Any) -> Any:
    calls = _parse(ctx.input.get("traceWindow"))
    pattern, pct = _detect(calls)
    return {"loopProbability": pct / 100, "pattern": pattern, "recommendedAction": ACTIONS[pattern]}


HANDLERS: Dict[str, Any] = {"agent.detect_loop": detect_loop}
