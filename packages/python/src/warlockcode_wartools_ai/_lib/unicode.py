"""UnicodeKit / NumKit: code point helpers, case folding, char classes, round4, stable sort, jaccard.

Python strings are indexed by code point, so native offsets equal code point offsets.
Categories come from ``unicodedata.category`` (Node uses single-character ``\\p{..}`` tests, .NET uses
``CharUnicodeInfo``). Results depend on each runtime's Unicode version, so shared vectors use only
long-assigned code points.
"""

from __future__ import annotations

import math
import unicodedata
from functools import cmp_to_key
from typing import Callable, Iterable, List, Optional, TypeVar

T = TypeVar("T")


def code_points(s: str) -> List[int]:
    return [ord(c) for c in s]


def from_code_points(cps: Iterable[int]) -> str:
    return "".join(chr(cp) for cp in cps)


def cp_length(s: str) -> int:
    return len(s)


def cp_slice(s: str, start: int = 0, end: Optional[int] = None) -> str:
    n = len(s)
    a = max(0, min(start, n))
    b = n if end is None else max(0, min(end, n))
    return s[a:b] if a < b else ""


def native_to_cp(s: str, native_index: int) -> int:
    return native_index


def cp_to_native(s: str, cp_index: int) -> int:
    return cp_index


def compare_code_points(a: str, b: str) -> int:
    x = code_points(a)
    y = code_points(b)
    if x == y:
        return 0
    return -1 if x < y else 1


def fold_case(s: str) -> str:
    t = unicodedata.normalize("NFKC", s).lower()
    t = unicodedata.normalize("NFD", t)
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return t.replace("\u03c2", "\u03c3")


_CLASS_BY_MAJOR = {"L": "letter", "M": "mark", "Z": "space", "P": "punct", "S": "symbol"}


def char_class(cp: int) -> str:
    if cp == 0x85 or 9 <= cp <= 13:
        return "space"
    if cp < 0 or cp > 0x10FFFF:
        return "other"
    cat = unicodedata.category(chr(cp))
    if cat == "Nd":
        return "digit"
    return _CLASS_BY_MAJOR.get(cat[0], "other")


def round4(x: float) -> float:
    if not math.isfinite(x):
        raise ValueError("round4 requires a finite number")
    r = float(math.floor(x * 1e4 + 0.5)) / 1e4
    return 0.0 if r == 0 else r


def stable_sort(items: Iterable[T], cmp: Callable[[T, T], int]) -> List[T]:
    decorated = list(enumerate(items))
    decorated.sort(key=cmp_to_key(lambda x, y: cmp(x[1], y[1]) or (x[0] - y[0])))
    return [v for _, v in decorated]


def jaccard(a: Iterable[str], b: Iterable[str]) -> float:
    sa = set(a)
    sb = set(b)
    inter = len(sa & sb)
    union = len(sa) + len(sb) - inter
    return 0.0 if union == 0 else round4(inter / union)
