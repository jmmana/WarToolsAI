"""Deterministic log template clustering (Drain-lite). Mirrors the Node and .NET implementations."""
from __future__ import annotations

import re
from typing import Any, Dict, List

_P = "(^|[^A-Za-z0-9_])"
_L = "(?=$|[^A-Za-z0-9_])"
_H = "[0-9a-fA-F]"
_DT = "[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}:[0-9]{2}([.,][0-9]+)?(Z|[+-][0-9]{2}:?[0-9]{2})?"
_MASK_SOURCES = [
    "(" + _DT + "|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}:[0-9]{2}:[0-9]{2}([.,][0-9]+)?)",
    f"{_H}{{8}}-{_H}{{4}}-{_H}{{4}}-{_H}{{4}}-{_H}{{12}}",
    "[0-9]{1,3}([.][0-9]{1,3}){3}",
    "0[xX][0-9a-fA-F]+",
    f"{_H}{{8,}}",
    "[0-9]+([.][0-9]+)?",
]
_MASKS = [re.compile(_P + m + _L) for m in _MASK_SOURCES]
_SPLIT = re.compile(r"[ \t\r\n]+")

VAR = "<VAR>"
SIMILARITY_PERCENT = 60
RARE_PERCENT = 10


def mask_line(line: str) -> str:
    s = line.strip(" \t\r\n")
    for rx in _MASKS:
        s = rx.sub(lambda m: m.group(1) + VAR, s)
    return s


def cluster_lines(lines: List[str]) -> List[Dict[str, Any]]:
    tpls: List[Dict[str, Any]] = []
    total = 0
    for idx, line in enumerate(lines):
        if line.strip(" \t\r\n") == "":
            continue
        total += 1
        tokens = _SPLIT.split(mask_line(line))
        best = -1
        best_matches = -1
        for c, tpl in enumerate(tpls):
            t = tpl["tokens"]
            if len(t) != len(tokens):
                continue
            m = sum(1 for i in range(len(t)) if t[i] == VAR or t[i] == tokens[i])
            if m > best_matches:
                best_matches = m
                best = c
        if best >= 0 and best_matches * 100 >= len(tokens) * SIMILARITY_PERCENT:
            t = tpls[best]["tokens"]
            for i in range(len(t)):
                if t[i] != tokens[i]:
                    t[i] = VAR
            tpls[best]["count"] += 1
        else:
            tpls.append({"tokens": tokens, "count": 1, "firstIndex": idx})
    multi = len(tpls) > 1
    out = [
        {
            "template": " ".join(t["tokens"]),
            "count": t["count"],
            "firstIndex": t["firstIndex"],
            "isRare": multi and t["count"] * 100 <= total * RARE_PERCENT,
        }
        for t in tpls
    ]
    out.sort(key=lambda c: (-c["count"], c["firstIndex"]))
    return out
