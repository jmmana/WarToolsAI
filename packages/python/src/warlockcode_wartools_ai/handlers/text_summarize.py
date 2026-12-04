from __future__ import annotations

from typing import Any, List

from .._lib.errors import ToolExecutionError
from .._lib.textkit import round4, sentence_scores, split_sentences

MAX_CHARS = 200000
MAX_SENTENCES = 1000


def summarize_extractive(ctx: Any) -> Any:
    inp = ctx.input
    text = inp.get("text")
    if not isinstance(text, str) or text.strip() == "" or len(text) > MAX_CHARS:
        raise ToolExecutionError("INVALID_INPUT", f"text must be a non-empty string (max {MAX_CHARS} chars).")
    max_sentences = 3
    ms = inp.get("maxSentences")
    if ms is not None:
        if isinstance(ms, bool) or not isinstance(ms, (int, float)) or int(ms) != ms or ms < 1:
            raise ToolExecutionError("INVALID_INPUT", "maxSentences must be an integer >= 1.")
        max_sentences = int(ms)
    query = inp.get("queryBias")
    if query is not None and not isinstance(query, str):
        raise ToolExecutionError("INVALID_INPUT", "queryBias must be a string.")
    sentences = split_sentences(text)
    if len(sentences) > MAX_SENTENCES:
        raise ToolExecutionError("INVALID_INPUT", f"text has more than {MAX_SENTENCES} sentences.")
    selected: List[int]
    if max_sentences >= len(sentences):
        selected = list(range(len(sentences)))
    else:
        scores = [round4(x) for x in sentence_scores(sentences, query)]
        order = sorted(range(len(sentences)), key=lambda i: (-scores[i], i))
        selected = sorted(order[:max_sentences])
    compressed = " ".join(sentences[i] for i in selected)
    return {
        "compressedText": compressed,
        "compressionRatio": round4(len(compressed) / len(text)),
        "selectedIndices": selected,
    }


HANDLERS = {"text.summarize_extractive": summarize_extractive}
