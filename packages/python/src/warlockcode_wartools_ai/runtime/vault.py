from __future__ import annotations

import hmac
import re
import secrets
import threading
import time
from typing import Callable, Dict, List, Optional

from .._lib.errors import ToolExecutionError

PLACEHOLDER_PREFIX = "<SECRET_"
_PLACEHOLDER_RE = re.compile(r"<SECRET_([0-9]{1,6})>", re.ASCII)


def _locked(fn):  # type: ignore[no-untyped-def]
    def wrapper(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        with self._lock:
            return fn(self, *args, **kwargs)

    wrapper.__name__ = fn.__name__
    return wrapper


class _Vault:
    __slots__ = ("id", "expires_at", "by_value", "by_index")

    def __init__(self, vault_id: str) -> None:
        self.id = vault_id
        self.expires_at = 0.0
        self.by_value: Dict[str, int] = {}
        self.by_index: Dict[int, str] = {}


class SecretVault:
    """In-memory, per-session secret vault with TTL (A7). Never serialized: repr/str expose only a count.

    It is not part of the KvStore, so snapshots, checkpoints and exported traces cannot contain it.
    """

    def __init__(self, ttl_ms: int = 15 * 60_000, max_entries: int = 1000, now: Optional[Callable[[], float]] = None) -> None:
        self._ttl_ms = ttl_ms
        self._max_entries = max_entries
        self._now = now or (lambda: time.time() * 1000.0)
        self._vaults: Dict[str, _Vault] = {}
        self._lock = threading.RLock()

    def _live(self, session_id: str) -> Optional[_Vault]:
        v = self._vaults.get(session_id)
        if v is not None and v.expires_at <= self._now():
            del self._vaults[session_id]
            return None
        return v

    @_locked
    def open(self, session_id: str) -> str:
        v = self._live(session_id)
        if v is None:
            v = _Vault(secrets.token_hex(16))
            self._vaults[session_id] = v
        v.expires_at = self._now() + self._ttl_ms
        return v.id

    @_locked
    def add(self, session_id: str, value: str) -> str:
        v = self._live(session_id)
        if v is None:
            raise ToolExecutionError("INVALID_INPUT", "Vault is not open.")
        n = v.by_value.get(value)
        if n is None:
            if len(v.by_value) >= self._max_entries:
                raise ToolExecutionError("INVALID_INPUT", "Vault is full (%d entries)." % self._max_entries)
            n = len(v.by_value) + 1
            v.by_value[value] = n
            v.by_index[n] = value
        return "<SECRET_%d>" % n

    @_locked
    def restore(self, session_id: str, vault_id: Optional[str], text: str) -> str:
        v = self._live(session_id)
        if v is None or (vault_id is not None and not hmac.compare_digest(v.id.encode(), vault_id.encode("utf-8", "surrogatepass"))):
            raise ToolExecutionError("INVALID_INPUT", "Unknown or expired vault.")
        return _PLACEHOLDER_RE.sub(lambda m: v.by_index.get(int(m.group(1)), m.group(0)), text)

    @_locked
    def values(self, session_id: str) -> List[str]:
        v = self._live(session_id)
        return sorted(v.by_value, key=len, reverse=True) if v else []

    @_locked
    def all_values(self) -> List[str]:
        out: List[str] = []
        for s in list(self._vaults):
            out.extend(self.values(s))
        return sorted(out, key=len, reverse=True)

    @_locked
    def size(self, session_id: str) -> int:
        v = self._live(session_id)
        return len(v.by_value) if v else 0

    @_locked
    def clear(self, session_id: str) -> int:
        n = self.size(session_id)
        self._vaults.pop(session_id, None)
        return n

    @_locked
    def _total(self) -> int:
        return sum(self.size(s) for s in list(self._vaults))

    def __repr__(self) -> str:
        return "[SecretVault %d entries]" % self._total()

    __str__ = __repr__

    def __reduce__(self):  # never pickle/copy the contents
        raise TypeError("SecretVault is not serializable")
