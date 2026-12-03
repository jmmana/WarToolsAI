from __future__ import annotations

from typing import Any, Dict, List, Optional

from .._lib.errors import ToolExecutionError
from .._lib.textkit import bm25_scores, round4, tokenize

MAX_CHUNKS = 1000


def rerank_chunks(ctx: Any) -> Any:
    inp = ctx.input
    query = inp.get("query")
    if not isinstance(query, str) or query.strip() == "":
        raise ToolExecutionError("INVALID_INPUT", "query must be a non-empty string.")
    chunks = inp.get("chunks")
    if not isinstance(chunks, list) or len(chunks) == 0 or len(chunks) > MAX_CHUNKS:
        raise ToolExecutionError("INVALID_INPUT", f"chunks must be a non-empty array (max {MAX_CHUNKS}).")
    texts: List[str] = []
    ids: List[Optional[str]] = []
    for c in chunks:
        if isinstance(c, str):
            texts.append(c)
            ids.append(None)
        elif isinstance(c, dict) and isinstance(c.get("text"), str):
            texts.append(c["text"])
            cid = c.get("id")
            ids.append(cid if isinstance(cid, str) else None)
        else:
            raise ToolExecutionError("INVALID_INPUT", "Each chunk must be a string or an object with a string text.")
    top_k = len(texts)
    if "topK" in inp and inp["topK"] is not None:
        tk = inp["topK"]
        if isinstance(tk, bool) or not isinstance(tk, (int, float)) or int(tk) != tk or tk < 1:
            raise ToolExecutionError("INVALID_INPUT", "topK must be an integer >= 1.")
        top_k = min(int(tk), len(texts))
    scores = bm25_scores(tokenize(query), [tokenize(t) for t in texts])
    order = sorted(range(len(texts)), key=lambda i: (-scores[i], i))
    ranked: List[Dict[str, Any]] = []
    for i in order[:top_k]:
        item: Dict[str, Any] = {"index": i}
        if ids[i] is not None:
            item["id"] = ids[i]
        item["score"] = round4(scores[i])
        item["text"] = texts[i]
        ranked.append(item)
    return {"ranked": ranked, "totalChunks": len(texts)}


HANDLERS = {"text.rerank_chunks": rerank_chunks}
