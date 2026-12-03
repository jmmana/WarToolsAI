from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

MAX_LINES = 2000
MAX_CELLS = 1_000_000

# (text, no_eol, key)
Line = Tuple[str, bool, str]


def split_lines(s: str) -> List[Line]:
    if s == "":
        return []
    parts = s.split("\n")
    no_eol = True
    if parts[-1] == "":
        parts.pop()
        no_eol = False
    out: List[Line] = []
    for i, t in enumerate(parts):
        ne = no_eol and i == len(parts) - 1
        out.append((t, ne, t + "\x00" if ne else t))
    return out


def _range(start: int, length: int) -> str:
    return str(start) if length == 1 else f"{start},{length}"


def build_unified_diff(original: str, updated: str, context_lines: float = 3) -> Optional[Dict[str, Any]]:
    """Standard unified diff. Returns None when the input is too large."""
    ctx = max(0, min(20, int(context_lines)))
    a = split_lines(original)
    b = split_lines(updated)
    pre = 0
    while pre < len(a) and pre < len(b) and a[pre][2] == b[pre][2]:
        pre += 1
    suf = 0
    while suf < len(a) - pre and suf < len(b) - pre and a[len(a) - 1 - suf][2] == b[len(b) - 1 - suf][2]:
        suf += 1
    am = a[pre:len(a) - suf]
    bm = b[pre:len(b) - suf]
    n = len(am)
    m = len(bm)
    if n > MAX_LINES or m > MAX_LINES or n * m > MAX_CELLS:
        return None
    tbl = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            if am[i][2] == bm[j][2]:
                tbl[i][j] = tbl[i + 1][j + 1] + 1
            else:
                tbl[i][j] = max(tbl[i + 1][j], tbl[i][j + 1])
    ops: List[Tuple[str, Line]] = []
    for i in range(pre):
        ops.append((" ", a[i]))
    i = 0
    j = 0
    while i < n and j < m:
        if am[i][2] == bm[j][2]:
            ops.append((" ", am[i]))
            i += 1
            j += 1
        elif tbl[i + 1][j] >= tbl[i][j + 1]:
            ops.append(("-", am[i]))
            i += 1
        else:
            ops.append(("+", bm[j]))
            j += 1
    while i < n:
        ops.append(("-", am[i]))
        i += 1
    while j < m:
        ops.append(("+", bm[j]))
        j += 1
    for k in range(len(a) - suf, len(a)):
        ops.append((" ", a[k]))

    changes = [idx for idx, o in enumerate(ops) if o[0] != " "]
    additions = sum(1 for o in ops if o[0] == "+")
    deletions = sum(1 for o in ops if o[0] == "-")
    if not changes:
        return {"unifiedDiff": "", "additions": 0, "deletions": 0}

    out = "--- original\n+++ updated\n"
    k = 0
    while k < len(changes):
        end = k
        while end + 1 < len(changes) and changes[end + 1] - changes[end] - 1 <= 2 * ctx:
            end += 1
        start = max(0, changes[k] - ctx)
        stop = min(len(ops) - 1, changes[end] + ctx)
        old_before = 0
        new_before = 0
        for x in range(start):
            if ops[x][0] != "+":
                old_before += 1
            if ops[x][0] != "-":
                new_before += 1
        old_len = 0
        new_len = 0
        body = ""
        for x in range(start, stop + 1):
            t, line = ops[x]
            if t != "+":
                old_len += 1
            if t != "-":
                new_len += 1
            body += f"{t}{line[0]}\n"
            if line[1]:
                body += "\\ No newline at end of file\n"
        old_start = old_before if old_len == 0 else old_before + 1
        new_start = new_before if new_len == 0 else new_before + 1
        out += f"@@ -{_range(old_start, old_len)} +{_range(new_start, new_len)} @@\n{body}"
        k = end + 1
    return {"unifiedDiff": out, "additions": additions, "deletions": deletions}
