from __future__ import annotations

import math
import unicodedata
from typing import Dict, List


def round4(x: float) -> float:
    return math.floor(x * 1e4 + 0.5) / 1e4


def fold_case(s: str) -> str:
    t = unicodedata.normalize("NFD", unicodedata.normalize("NFKC", s).lower())
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")
    return t.replace("\u03c2", "\u03c3")


def tokenize(s: str) -> List[str]:
    out: List[str] = []
    cur: List[str] = []
    for ch in fold_case(s):
        cat = unicodedata.category(ch)
        if cat[0] in ("L", "N"):
            cur.append(ch)
        elif cur:
            out.append("".join(cur))
            cur = []
    if cur:
        out.append("".join(cur))
    return out


def bm25_scores(query_tokens: List[str], docs: List[List[str]], k1: float = 1.2, b: float = 0.75) -> List[float]:
    n = len(docs)
    total = sum(len(d) for d in docs)
    avgdl = total / n if total > 0 else 1.0
    terms: List[str] = []
    for t in query_tokens:
        if t not in terms:
            terms.append(t)
    tfs: List[Dict[str, int]] = []
    for d in docs:
        m: Dict[str, int] = {}
        for t in d:
            m[t] = m.get(t, 0) + 1
        tfs.append(m)
    df = {term: sum(1 for m in tfs if term in m) for term in terms}
    scores: List[float] = []
    for i, d in enumerate(docs):
        score = 0.0
        for term in terms:
            tf = tfs[i].get(term, 0)
            if tf == 0:
                continue
            nn = df[term]
            idf = math.log(1 + (n - nn + 0.5) / (nn + 0.5))
            score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len(d)) / avgdl))
        scores.append(score)
    return scores
