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


ABBREVIATIONS = frozenset([
    "dr", "dra", "sr", "sra", "srta", "mr", "mrs", "ms", "prof", "ing", "lic", "vs", "fig", "eg", "ie",
    "e.g", "i.e", "u.s", "u.k", "st", "jr", "inc", "ltd", "co", "cap", "pag", "pp", "aprox", "dept",
])
_TERMINATORS = ".!?\u2026"
_CLOSERS = ")]}\"'\u00bb\u201d\u2019"
_OPENERS = "([{\"'\u00ab\u201c\u2018"
_WS = " \t\n\r\f\v\u00a0\u2028\u2029"


def split_sentences(text: str) -> List[str]:
    """Sentence segmenter: abbreviations, initials, decimals, URLs, emails, ellipsis, paragraph breaks."""
    out: List[str] = []

    def push(a: int, b: int) -> None:
        s, e = a, b
        while s < e and text[s] in _WS:
            s += 1
        while e > s and text[e - 1] in _WS:
            e -= 1
        if e > s:
            out.append(text[s:e])

    n = len(text)
    start = 0
    i = 0
    while i < n:
        c = text[i]
        if c in _TERMINATORS:
            j = i
            while j < n and text[j] in _TERMINATORS:
                j += 1
            k = j
            while k < n and text[k] in _CLOSERS:
                k += 1
            if k >= n or text[k] in _WS:
                boundary = True
                if c == "." and j == i + 1:
                    t = i
                    while t > 0 and text[t - 1] not in _WS:
                        t -= 1
                    s = t
                    while s < i and text[s] in _OPENERS:
                        s += 1
                    tok = fold_case(text[s:i])
                    if tok in ABBREVIATIONS or (len(tok) == 1 and "a" <= tok <= "z"):
                        boundary = False
                if boundary:
                    push(start, k)
                    start = k
            i = k
        elif c == "\n":
            j = i + 1
            count = 1
            while j < n and text[j] in _WS:
                if text[j] == "\n":
                    count += 1
                j += 1
            if count >= 2:
                push(start, i)
                start = j
            i = j
        else:
            i += 1
    push(start, n)
    return out


def _make_vec(tokens: List[str], idf: Dict[str, float]):
    tf: Dict[str, int] = {}
    terms: List[str] = []
    for t in tokens:
        if t not in idf:
            continue
        if t not in tf:
            terms.append(t)
        tf[t] = tf.get(t, 0) + 1
    w: Dict[str, float] = {}
    sq = 0.0
    for t in terms:
        x = tf[t] * idf[t]
        w[t] = x
        sq += x * x
    return terms, w, math.sqrt(sq)


def _cosine(a, b) -> float:
    if a[2] == 0 or b[2] == 0:
        return 0.0
    dot = 0.0
    for t in a[0]:
        y = b[1].get(t)
        if y is not None:
            dot += a[1][t] * y
    return dot / (a[2] * b[2])


def sentence_scores(sentences: List[str], query=None) -> List[float]:
    """TF-IDF cosine centrality per sentence (idf = ln((1+N)/(1+df)) + 1), optionally biased toward a query."""
    docs = [tokenize(s) for s in sentences]
    n = len(docs)
    df: Dict[str, int] = {}
    for d in docs:
        for t in set(d):
            df[t] = df.get(t, 0) + 1
    idf = {t: math.log((1 + n) / (1 + c)) + 1 for t, c in df.items()}
    vecs = [_make_vec(d, idf) for d in docs]
    q = _make_vec(tokenize(query), idf) if query is not None else None
    use_q = q is not None and len(q[0]) > 0
    out: List[float] = []
    for i, v in enumerate(vecs):
        central = 0.0
        for j in range(n):
            if j != i:
                central += _cosine(v, vecs[j])
        if n > 1:
            central /= n - 1
        out.append(0.5 * central + 0.5 * _cosine(v, q) if use_q else central)
    return out
