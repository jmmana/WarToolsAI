from __future__ import annotations

import threading
import time
from typing import Any, Callable, Dict, Optional, Tuple


class PolicyStateStore:
    """Policy state (approvals, later budget/cache). Separate from KvStore: never in snapshots/checkpoints/traces."""

    def get(self, scope: str, key: str) -> Any:
        raise NotImplementedError

    def set(self, scope: str, key: str, value: Any, ttl_ms: Optional[float] = None) -> None:
        raise NotImplementedError

    def delete(self, scope: str, key: str) -> bool:
        raise NotImplementedError

    def take(self, scope: str, key: str) -> Any:
        raise NotImplementedError


class MemoryPolicyStateStore(PolicyStateStore):
    def __init__(self, now: Optional[Callable[[], int]] = None) -> None:
        self._now = now or (lambda: int(time.time() * 1000))
        self._map: Dict[Tuple[str, str], Tuple[Any, Optional[int]]] = {}
        self._lock = threading.Lock()

    def _purge(self) -> None:
        t = self._now()
        for k in [k for k, (_, exp) in self._map.items() if exp is not None and exp <= t]:
            del self._map[k]

    def _get_locked(self, scope: str, key: str) -> Any:
        entry = self._map.get((scope, key))
        if entry is None:
            return None
        if entry[1] is not None and entry[1] <= self._now():
            del self._map[(scope, key)]
            return None
        return entry[0]

    def get(self, scope: str, key: str) -> Any:
        with self._lock:
            return self._get_locked(scope, key)

    def set(self, scope: str, key: str, value: Any, ttl_ms: Optional[float] = None) -> None:
        with self._lock:
            self._purge()
            exp = self._now() + int(ttl_ms) if isinstance(ttl_ms, (int, float)) and ttl_ms > 0 else None
            self._map[(scope, key)] = (value, exp)

    def delete(self, scope: str, key: str) -> bool:
        with self._lock:
            return self._map.pop((scope, key), None) is not None

    def take(self, scope: str, key: str) -> Any:
        with self._lock:
            v = self._get_locked(scope, key)
            if v is not None:
                del self._map[(scope, key)]
            return v
