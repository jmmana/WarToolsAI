from __future__ import annotations

import re
from typing import Any, Dict, List

from .._lib.patterns import MAX_INPUT_CHARS, redact_secrets
from ..stores import TraceSink

_SENSITIVE_KEY = re.compile(r"pass(?:word|wd)?|secret|token|api[_-]?key|authorization|private[_-]?key|credential", re.IGNORECASE)
_MAX_DEPTH = 6


def _scrub_string(s: str) -> str:
    if len(s) <= MAX_INPUT_CHARS:
        return redact_secrets(s)[0]
    return redact_secrets(s[:MAX_INPUT_CHARS])[0] + "[TRUNCATED]"


def _scrub(value: Any, depth: int) -> Any:
    if isinstance(value, str):
        return _scrub_string(value)
    if depth >= _MAX_DEPTH:
        return "[REDACTED_DEPTH]" if isinstance(value, (dict, list, tuple)) else value
    if isinstance(value, (list, tuple)):
        return [_scrub(v, depth + 1) for v in value]
    if isinstance(value, dict):
        return {
            k: "[REDACTED_FIELD]" if isinstance(k, str) and _SENSITIVE_KEY.search(k) and isinstance(v, str) else _scrub(v, depth + 1)
            for k, v in value.items()
        }
    return value


class RedactingTraceSink(TraceSink):
    """TraceSink decorator: redacts secrets from step, message and metadata. Never alters event counts."""

    def __init__(self, inner: TraceSink) -> None:
        self._inner = inner

    def record(self, session_id: str, event: Dict[str, Any]) -> int:
        safe = dict(event)
        for key in ("step", "message"):
            if isinstance(safe.get(key), str):
                safe[key] = _scrub_string(safe[key])
        if safe.get("metadata") is not None:
            safe["metadata"] = _scrub(safe["metadata"], 0)
        return self._inner.record(session_id, safe)

    def export(self, session_id: str) -> List[Dict[str, Any]]:
        return self._inner.export(session_id)

    def clear(self, session_id: str) -> None:
        self._inner.clear(session_id)
