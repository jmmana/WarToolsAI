from __future__ import annotations

import re
from typing import List, Tuple

_HDR = re.compile(r"^@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@")


class PatchError(Exception):
    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind


def _split_keep(s: str) -> List[str]:
    parts = s.split("\n")
    out = [p + "\n" for p in parts[:-1]]
    if parts[-1]:
        out.append(parts[-1])
    return out


def _body(l: str) -> str:
    if l.endswith("\n"):
        l = l[:-1]
    if l.endswith("\r"):
        l = l[:-1]
    return l


def parse_patch(patch: str) -> List[dict]:
    pl = [_body(x) for x in _split_keep(patch)]
    hunks: List[dict] = []
    i = 0
    while i < len(pl):
        m = _HDR.match(pl[i])
        if not m:
            if pl[i].startswith("@@"):
                raise PatchError("invalid", f"Malformed hunk header: {pl[i]}")
            i += 1
            continue
        old_count = 1 if m.group(2) is None else int(m.group(2))
        new_count = 1 if m.group(4) is None else int(m.group(4))
        h = {"oldStart": int(m.group(1)), "oldCount": old_count, "lines": []}
        lines = h["lines"]
        i += 1
        o = 0
        n = 0
        while (o < old_count or n < new_count) and i < len(pl):
            l = pl[i]
            if l.startswith("\\"):
                if lines:
                    lines[-1][2] = True
                i += 1
                continue
            if l == "":
                lines.append([" ", "", False])
                o += 1
                n += 1
            elif l[0] == " ":
                lines.append([" ", l[1:], False])
                o += 1
                n += 1
            elif l[0] == "-":
                lines.append(["-", l[1:], False])
                o += 1
            elif l[0] == "+":
                lines.append(["+", l[1:], False])
                n += 1
            else:
                raise PatchError("invalid", f"Unexpected line in hunk: {l}")
            i += 1
        if o != old_count or n != new_count:
            raise PatchError("invalid", "Hunk line counts do not match its header.")
        while i < len(pl) and pl[i].startswith("\\"):
            if lines:
                lines[-1][2] = True
            i += 1
        hunks.append(h)
    if not hunks:
        raise PatchError("invalid", "Patch contains no hunks.")
    return hunks


def apply_patch(original: str, hunks: List[dict]) -> Tuple[str, int, int]:
    orig = _split_keep(original)
    n = len(orig)
    out: List[str] = []
    cursor = 0
    additions = 0
    deletions = 0
    for hi, h in enumerate(hunks):
        old_t = [l[1] for l in h["lines"] if l[0] != "+"]
        expected = h["oldStart"] if h["oldCount"] == 0 else h["oldStart"] - 1
        mx = n - len(old_t)

        def matches(p: int) -> bool:
            for k, t in enumerate(old_t):
                if _body(orig[p + k]) != t:
                    return False
            return True

        found = -1
        d = 0
        while d <= n + 1 and found < 0:
            cands = [expected] if d == 0 else [expected + d, expected - d]
            for p in cands:
                if p < cursor or p > mx:
                    continue
                if matches(p):
                    found = p
                    break
            d += 1
        if found < 0:
            raise PatchError("conflict", f"Hunk {hi + 1} does not match the original text.")
        while cursor < found:
            out.append(orig[cursor])
            cursor += 1
        if found < n:
            ref = orig[found]
        elif found - 1 >= 0 and found - 1 < n:
            ref = orig[found - 1]
        else:
            ref = ""
        eol = "\r\n" if ref.endswith("\r\n") else "\n"
        idx = found
        for t, text, no_eol in h["lines"]:
            if t == " ":
                out.append(orig[idx])
                idx += 1
            elif t == "-":
                idx += 1
                deletions += 1
            else:
                out.append(text + ("" if no_eol else eol))
                additions += 1
        cursor = idx
    while cursor < n:
        out.append(orig[cursor])
        cursor += 1
    for i in range(len(out) - 1):
        if not out[i].endswith("\n"):
            out[i] += "\n"
    return "".join(out), additions, deletions
