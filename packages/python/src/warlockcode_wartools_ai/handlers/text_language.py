from __future__ import annotations

from typing import Any, Dict

from .._lib.errors import ToolExecutionError
from .._lib.textkit import round4, tokenize

MAX_CHARS = 200000

LANGS = ["en", "es", "pt", "fr", "de", "it"]

STOPWORDS = {
    "en": "the and of to is are was with that this for you it have be at from hello thanks",
    "es": "el los las y en es su al pero muy esta son hola gracias no",
    "pt": "o os as em um uma com nao mais sao voce ele ela obrigado ola do da dos das",
    "fr": "le les une des et est dans pour pas qui vous nous avec sur bonjour merci",
    "de": "der die das und ist nicht ein eine mit von zu den dem auf ich sie wir hallo danke",
    "it": "il gli di che non per sono ma questo ciao grazie del della",
}

MARKERS = {
    "es": "ñ¿¡",
    "pt": "ãõ",
    "de": "ßäöü",
    "fr": "êëîôûœ",
    "it": "ìòù",
}

URGENCY_HIGH = set(
    "urgent urgente urgence urgencia urgentemente emergency emergencia asap immediately inmediatamente immediatement sofort dringend subito critical critico critique kritisch".split(" ")
)
URGENCY_MEDIUM = set(
    "important importante wichtig soon pronto bientot presto bald priority prioridad prioridade".split(" ")
)

STOP_SETS = {lang: set(STOPWORDS[lang].split(" ")) for lang in LANGS}


def detect_language(ctx: Any) -> Any:
    text = ctx.input.get("text")
    if not isinstance(text, str) or text.strip() == "" or len(text) > MAX_CHARS:
        raise ToolExecutionError("INVALID_INPUT", f"text must be a non-empty string (max {MAX_CHARS} chars).")
    tokens = tokenize(text)
    scores: Dict[str, int] = {}
    for lang in LANGS:
        scores[lang] = sum(1 for t in tokens if t in STOP_SETS[lang])
    for ch in text.lower():
        for lang, marks in MARKERS.items():
            if ch in marks:
                scores[lang] += 2
    best = "und"
    best_score = 0
    total = 0
    for lang in LANGS:
        total += scores[lang]
        if scores[lang] > best_score:
            best_score = scores[lang]
            best = lang
    confidence = 0 if best_score == 0 else round4((best_score * min(best_score, 3)) / (total * 3))
    urgency = "low"
    if any(t in URGENCY_HIGH for t in tokens):
        urgency = "high"
    elif text.count("!") >= 3 or any(t in URGENCY_MEDIUM for t in tokens):
        urgency = "medium"
    return {"language": best, "confidence": confidence, "urgency": urgency}


HANDLERS = {"text.detect_language": detect_language}
