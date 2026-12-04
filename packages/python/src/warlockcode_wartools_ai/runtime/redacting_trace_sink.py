from __future__ import annotations

import re
from typing import Any, Callable, Dict, List, Optional

from .._lib.patterns import redact_truncating
from ..stores import TraceSink
from .vault import SecretVault

_SENSITIVE_KEY = re.compile(r"pass|pwd|secret|token|api[_-]?key|authorization|private[_-]?key|credential|cookie", re.IGNORECASE | re.ASCII)
_MAX_DEPTH = 6
_REDACTED_FIELD = "[REDACTED_FIELD]"


Mask = Callable[[str], str]


def _scrub(value: Any, depth: int, mask: Mask, sensitive: bool = False) -> Any:
    """Every string under a sensitive key (at any depth) is masked; everything else goes through the PatternEngine."""
    if isinstance(value, str):
        return _REDACTED_FIELD if sensitive else redact_truncating(mask(value))
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if depth >= _MAX_DEPTH:
        return "[REDACTED_DEPTH]"
    if isinstance(value, dict):
        out: Dict[Any, Any] = {}
        for k, v in value.items():
            is_str = isinstance(k, str)
            out[redact_truncating(mask(k)) if is_str else k] = _scrub(v, depth + 1, mask, sensitive or (is_str and bool(_SENSITIVE_KEY.search(k))))
        return out
    if isinstance(value, (list, tuple)):
        return [_scrub(v, depth + 1, mask, sensitive) for v in value]
    # Any other object (dataclass, bytes, datetime...): never pass it through unscrubbed.
    return _scrub(str(value), depth, mask, sensitive)


class RedactingTraceSink(TraceSink):
    """TraceSink decorator: redacts secrets from step, message and metadata. Never alters event counts."""

    def __init__(self, inner: TraceSink, vault: Optional[SecretVault] = None) -> None:
        self._inner = inner
        self._vault = vault

    def record(self, session_id: str, event: Dict[str, Any]) -> int:
        values = self._vault.all_values() if self._vault is not None else []

        def mask(s: str) -> str:
            for v in values:
                if v and v in s:
                    s = s.replace(v, "[REDACTED_VAULT]")
            return s

        safe = {k: _scrub(v, 0, mask) for k, v in event.items()}
        return self._inner.record(session_id, safe)

    def export(self, session_id: str) -> List[Dict[str, Any]]:
        return self._inner.export(session_id)

    def clear(self, session_id: str) -> None:
        self._inner.clear(session_id)
