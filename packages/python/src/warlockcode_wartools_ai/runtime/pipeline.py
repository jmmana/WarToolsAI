from __future__ import annotations

import secrets
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from .._lib.canonical import args_hash
from .policy_store import MemoryPolicyStateStore

DEFAULT_TTL_MS = 300_000
GRACE_MS = 60_000

# Appended to the tool description in tools/list when the gate applies (identical text in Node).
APPROVAL_HINT = (
    " Requires host approval: the first call fails with APPROVAL_REQUIRED and returns meta.approvalId;"
    " once a human approves it out of band, repeat the call with identical arguments plus approvalId (single use)."
)

APPROVAL_ID_SCHEMA = {
    "type": "string",
    "description": (
        "Single-use id from meta.approvalId of an APPROVAL_REQUIRED response; "
        "only valid after host approval and only for identical arguments."
    ),
}


def with_approval_id_schema(schema: Dict[str, Any]) -> Dict[str, Any]:
    props = dict(schema.get("properties") or {})
    props["approvalId"] = dict(APPROVAL_ID_SCHEMA)
    return {**schema, "properties": props}


def _fail(code: str, message: str, recoverable: bool = True, meta: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    return {"ok": False, "error": {"code": code, "message": message, "recoverable": recoverable}, "meta": meta or {}}


def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _strip(inp: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(inp)
    out.pop("approvalId", None)
    return out


def _budget_pos_int(v: Any, name: str) -> int:
    if isinstance(v, bool) or not isinstance(v, int) or v <= 0:
        raise ValueError(f"Invalid budget.{name}: must be a positive integer")
    return v


class BudgetGuard:
    """Budget stage: reserve (before dispatch) -> dispatch -> commit. State in PolicyStateStore keyed by policyScope."""

    def __init__(self, runtime: Optional[Dict[str, Any]] = None) -> None:
        import threading

        rt = runtime or {}
        self._now = rt.get("now") or (lambda: int(time.time() * 1000))
        self._store = rt.get("policyStore") or MemoryPolicyStateStore(self._now)
        self._scope = rt.get("policyScope") or str(uuid.uuid4())
        self._lock = threading.Lock()
        b = rt.get("budget")
        self.active = bool(b)
        self._max_calls = None
        self._per_tool: Dict[str, int] = {}
        self._max_cost = None
        self._cost_fn = None
        if not b:
            return
        if b.get("maxCalls") is not None:
            self._max_calls = _budget_pos_int(b["maxCalls"], "maxCalls")
        for k, v in (b.get("maxCallsPerTool") or {}).items():
            self._per_tool[k] = _budget_pos_int(v, "maxCallsPerTool")
        mc = b.get("maxCost")
        if mc is not None:
            if isinstance(mc, bool) or not isinstance(mc, (int, float)) or mc != mc or mc in (float("inf"), float("-inf")) or mc <= 0:
                raise ValueError("Invalid budget.maxCost: must be a positive number")
            self._max_cost = mc
        self._cost_fn = b.get("costFn")

    def _num(self, key: str) -> Any:
        v = self._store.get(self._scope, key)
        return v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0

    def usage(self) -> Dict[str, Any]:
        used = self._num("budget:calls")
        out: Dict[str, Any] = {"callsUsed": used, "costUsed": self._num("budget:cost")}
        if self._max_calls is not None:
            out["callsRemaining"] = max(0, self._max_calls - used)
        return out

    def reserve(self, tool: str, inp: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            calls = self._num("budget:calls")
            tcalls = self._num(f"budget:tool:{tool}")
            cost = self._num("budget:cost")

            def deny(message: str) -> Dict[str, Any]:
                u = self.usage()
                meta = {"callsUsed": u["callsUsed"]}
                if "callsRemaining" in u:
                    meta["callsRemaining"] = u["callsRemaining"]
                return {"ok": False, "error": {"code": "BUDGET_EXCEEDED", "message": message, "recoverable": False}, "meta": meta}

            if self._max_calls is not None and calls + 1 > self._max_calls:
                return deny("Call budget exceeded.")
            lim = self._per_tool.get(tool)
            if lim is not None and tcalls + 1 > lim:
                return deny("Per-tool call budget exceeded.")
            c = 0
            if self._cost_fn is not None:
                try:
                    c = self._cost_fn(tool, inp)
                except Exception:
                    return deny("Budget cost could not be computed.")
                if isinstance(c, bool) or not isinstance(c, (int, float)) or c != c or c in (float("inf"), float("-inf")) or c < 0:
                    return deny("Budget cost could not be computed.")
            if self._max_cost is not None and cost + c > self._max_cost:
                return deny("Cost budget exceeded.")
            self._store.set(self._scope, "budget:calls", calls + 1)
            self._store.set(self._scope, f"budget:tool:{tool}", tcalls + 1)
            self._store.set(self._scope, "budget:cost", cost + c)
            return {"ok": True, "token": {"tool": tool, "cost": c}}

    def commit(self, token: Dict[str, Any]) -> None:
        return None

    def release(self, token: Dict[str, Any]) -> None:
        with self._lock:
            t = token["tool"]
            self._store.set(self._scope, "budget:calls", max(0, self._num("budget:calls") - 1))
            self._store.set(self._scope, f"budget:tool:{t}", max(0, self._num(f"budget:tool:{t}") - 1))
            self._store.set(self._scope, "budget:cost", max(0, self._num("budget:cost") - token["cost"]))


class ApprovalGate:
    """Approval stage: resolve -> enabled -> approval -> dispatch.

    runtime = {"approval": {"mode": "required"|"off", "ttlMs": int, "onRequest": callable}, "policyStore", "policyScope", "now"}
    """

    def __init__(self, runtime: Optional[Dict[str, Any]] = None) -> None:
        rt = runtime or {}
        ap = rt.get("approval") or {}
        mode = ap.get("mode", "required")
        if mode not in ("required", "off"):
            raise ValueError(f"Invalid approval mode: {mode!r}")
        self._mode = mode
        ttl = ap.get("ttlMs", DEFAULT_TTL_MS)
        self._ttl = int(ttl) if isinstance(ttl, (int, float)) and not isinstance(ttl, bool) and ttl > 0 else DEFAULT_TTL_MS
        self._on_request = ap.get("onRequest")
        self._now = rt.get("now") or (lambda: int(time.time() * 1000))
        self._store = rt.get("policyStore") or MemoryPolicyStateStore(self._now)
        self._scope = rt.get("policyScope") or str(uuid.uuid4())

    @property
    def enabled(self) -> bool:
        """True when calls to requiresApproval tools are gated."""
        return self._mode != "off"

    @staticmethod
    def _key(approval_id: str) -> str:
        return f"approval:{approval_id}"

    def check(self, tool: str, inp: Dict[str, Any], session_id: str, requires: bool) -> Dict[str, Any]:
        if not requires or self._mode == "off":
            return {"ok": True, "input": inp}
        try:
            h = args_hash(inp)
        except Exception:
            return _fail("INVALID_INPUT", "Arguments cannot be canonicalized.", False)
        raw = inp.get("approvalId")
        aid = raw if isinstance(raw, str) and raw else ""

        if aid:
            rec = self._store.get(self._scope, self._key(aid))
            if not rec or rec["sessionId"] != session_id:
                return _fail("APPROVAL_INVALID", "Approval id is unknown or already used.", False)
            if self._now() >= rec["expiresAtMs"]:
                self._store.delete(self._scope, self._key(aid))
                return _fail("APPROVAL_EXPIRED", "Approval expired.", True)
            if rec["tool"] != tool or rec["argsHash"] != h:
                return _fail("APPROVAL_MISMATCH", "Approval does not match this tool call.", False)
            if rec["status"] == "pending":
                return _fail(
                    "APPROVAL_PENDING", "Approval is still pending.", True,
                    {"approvalId": aid, "approvalExpiresAt": _iso(rec["expiresAtMs"])},
                )
            if rec["status"] == "denied":
                self._store.delete(self._scope, self._key(aid))
                return _fail("APPROVAL_DENIED", "Approval was denied.", False)
            if not self._store.take(self._scope, self._key(aid)):
                return _fail("APPROVAL_INVALID", "Approval id is unknown or already used.", False)
            return {"ok": True, "input": _strip(inp)}

        approval_id = "apr_" + secrets.token_hex(16)
        expires = self._now() + self._ttl

        if self._on_request is not None:
            try:
                allowed = self._on_request(
                    {"approvalId": approval_id, "tool": tool, "argsHash": h, "expiresAt": _iso(expires)}
                ) is True
            except Exception:
                allowed = False
            if not allowed:
                return _fail("APPROVAL_DENIED", "Approval was denied.", False)
            return {"ok": True, "input": _strip(inp)}

        self._store.set(
            self._scope, self._key(approval_id),
            {"tool": tool, "argsHash": h, "sessionId": session_id, "status": "pending", "expiresAtMs": expires},
            self._ttl + GRACE_MS,
        )
        return _fail(
            "APPROVAL_REQUIRED", "This tool requires out-of-band approval before it can run.", True,
            {"approvalId": approval_id, "approvalExpiresAt": _iso(expires)},
        )

    def approve(self, approval_id: str) -> bool:
        return self._transition(approval_id, "approved")

    def deny(self, approval_id: str) -> bool:
        return self._transition(approval_id, "denied")

    def _transition(self, approval_id: str, status: str) -> bool:
        key = self._key(approval_id)
        rec = self._store.get(self._scope, key)
        if not rec or rec["status"] != "pending":
            return False
        now = self._now()
        if now >= rec["expiresAtMs"]:
            return False
        self._store.set(self._scope, key, {**rec, "status": status}, rec["expiresAtMs"] - now + GRACE_MS)
        return True
