from __future__ import annotations

import json
import math
import random as _random
import time
import uuid
from typing import Any, Callable, Dict, List, Optional

from .._lib.canonical import args_hash
from .._lib.errors import ToolExecutionError
from .policy_store import MemoryPolicyStateStore, PolicyStateStore


def _selectors(v: Any, name: str) -> List[str]:
    if not isinstance(v, list) or not v or any(not isinstance(s, str) or not s for s in v):
        raise ValueError(f"Invalid {name}.tools: must be a non-empty array of tool selectors")
    return list(v)


def _int_in(v: Any, name: str, lo: int, hi: int) -> int:
    if isinstance(v, bool) or not isinstance(v, int) or v < lo or v > hi:
        raise ValueError(f"Invalid {name}: must be an integer between {lo} and {hi}")
    return v


def _selects(sel: List[str], allow_side_effects: bool, d: Dict[str, Any]) -> bool:
    if d.get("sideEffects") is True and not allow_side_effects:
        return False
    name, domain = d["name"], d.get("domain")
    return any(s == "*" or s == name or (s.endswith(".*") and s[:-2] == domain) for s in sel)


def is_transient(err: BaseException) -> bool:
    return isinstance(err, ToolExecutionError) and getattr(err, "transient", False) is True


class RetryPolicy:
    """runtime.retry = {tools, maxAttempts=3, baseDelayMs=200, maxDelayMs=5000, jitter=0.5, allowSideEffects, sleep(ms), random()}."""

    def __init__(self, runtime: Optional[Dict[str, Any]] = None) -> None:
        o = (runtime or {}).get("retry")
        self.active = bool(o)
        self.max_attempts = 1
        self._base = 200
        self._cap = 5000
        self._jitter = 0.5
        self._sel: List[str] = []
        self._side = False
        self._sleep: Callable[[float], None] = lambda ms: time.sleep(ms / 1000.0)
        self._random: Callable[[], float] = _random.random
        if not o:
            return
        self._sel = _selectors(o.get("tools"), "retry")
        self.max_attempts = 3 if o.get("maxAttempts") is None else _int_in(o["maxAttempts"], "retry.maxAttempts", 1, 10)
        self._base = 200 if o.get("baseDelayMs") is None else _int_in(o["baseDelayMs"], "retry.baseDelayMs", 0, 600000)
        self._cap = 5000 if o.get("maxDelayMs") is None else _int_in(o["maxDelayMs"], "retry.maxDelayMs", 0, 600000)
        j = o.get("jitter")
        if j is not None and (isinstance(j, bool) or not isinstance(j, (int, float)) or not (0 <= j <= 1)):
            raise ValueError("Invalid retry.jitter: must be a number between 0 and 1")
        self._jitter = 0.5 if j is None else float(j)
        self._side = o.get("allowSideEffects") is True
        if o.get("sleep"):
            self._sleep = o["sleep"]
        if o.get("random"):
            self._random = o["random"]

    def applies(self, d: Dict[str, Any]) -> bool:
        return self.active and _selects(self._sel, self._side, d)

    def delay_ms(self, attempt: int) -> int:
        """floor(min(cap, base*2^(n-1)) * (1 - jitter*random())), n = failed attempt (1-based)."""
        raw = min(self._cap, self._base * (2 ** (attempt - 1)))
        r = min(1.0, max(0.0, float(self._random()))) if self._jitter > 0 else 0.0
        return int(math.floor(raw * (1 - self._jitter * r)))

    def sleep(self, ms: int) -> None:
        if ms > 0:
            self._sleep(ms)


class IdempotencyCache:
    """Cache keyed by (session, tool, argsHash) in the PolicyStateStore (memory by default); stores JSON strings only."""

    def __init__(self, runtime: Optional[Dict[str, Any]] = None) -> None:
        rt = runtime or {}
        now = rt.get("now") or (lambda: int(time.time() * 1000))
        self._store: PolicyStateStore = rt.get("policyStore") or MemoryPolicyStateStore(now)
        self._scope = rt.get("policyScope") or str(uuid.uuid4())
        o = rt.get("idempotency")
        self.active = bool(o)
        self._ttl = 60000
        self._sel: List[str] = []
        self._side = False
        if not o:
            return
        self._sel = _selectors(o.get("tools"), "idempotency")
        self._ttl = 60000 if o.get("ttlMs") is None else _int_in(o["ttlMs"], "idempotency.ttlMs", 1, 86_400_000)
        self._side = o.get("allowSideEffects") is True

    def applies(self, d: Dict[str, Any]) -> bool:
        return self.active and _selects(self._sel, self._side, d)

    def _key(self, tool: str, session_id: str, inp: Dict[str, Any]) -> Optional[str]:
        try:
            return f"cache:{session_id}:{tool}:{args_hash(inp)}"
        except Exception:
            return None

    def lookup(self, tool: str, session_id: str, inp: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        k = self._key(tool, session_id, inp)
        if k is None:
            return None
        v = self._store.get(self._scope, k)
        return {"data": json.loads(v)} if isinstance(v, str) else None

    def save(self, tool: str, session_id: str, inp: Dict[str, Any], data: Any) -> None:
        k = self._key(tool, session_id, inp)
        if k is not None:
            self._store.set(self._scope, k, json.dumps(data), self._ttl)
