from __future__ import annotations

import re
from typing import Any, Dict, List

from .._lib.patterns import redact_truncating
from ..stores import TraceSink

_SENSITIVE_KEY = re.compile(r"pass|pwd|secret|token|api[_-]?key|authorization|private[_-]?key|credential|cookie", re.IGNORECASE | re.ASCII)
_MAX_DEPTH = 6
_REDACTED_FIELD = "[REDACTED_FIELD]"


def _scrub(value: Any, depth: int, sensitive: bool = False) -> Any:
    """Every string under a sensitive key (at any depth) is masked; everything else goes through the PatternEngine."""
    if isinstance(value, str):
        return _REDACTED_FIELD if sensitive else redact_truncating(value)
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if depth >= _MAX_DEPTH:
        return "[REDACTED_DEPTH]"
    if isinstance(value, dict):
        out: Dict[Any, Any] = {}
        for k, v in value.items():
            is_str = isinstance(k, str)
            out[redact_truncating(k) if is_str else k] = _scrub(v, depth + 1, sensitive or (is_str and bool(_SENSITIVE_KEY.search(k))))
        return out
    if isinstance(value, (list, tuple)):
        return [_scrub(v, depth + 1, sensitive) for v in value]
    # Any other object (dataclass, bytes, datetime...): never pass it through unscrubbed.
    return _scrub(str(value), depth, sensitive)


class RedactingTraceSink(TraceSink):
    """TraceSink decorator: redacts secrets from step, message and metadata. Never alters event counts."""

    def __init__(self, inner: TraceSink) -> None:
        self._inner = inner

    def record(self, session_id: str, event: Dict[str, Any]) -> int:
        safe = {k: _scrub(v, 0) for k, v in event.items()}
        return self._inner.record(session_id, safe)

    def export(self, session_id: str) -> List[Dict[str, Any]]:
        return self._inner.export(session_id)

    def clear(self, session_id: str) -> None:
        self._inner.clear(session_id)
