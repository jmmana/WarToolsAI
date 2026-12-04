from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from .models import SecurityConfig, WarToolEnvelope, WarToolError, WarToolMeta, coerce_security_config
from .runtime.redacting_trace_sink import RedactingTraceSink
from .runtime.vault import SecretVault, touches_vault
from .stores import KvStore, MemoryKvStore, MemoryTraceSink, TraceSink
from .runtime.retry import IdempotencyCache, RetryPolicy, is_transient
from .runtime.pipeline import APPROVAL_HINT, ApprovalGate, BudgetGuard, with_approval_id_schema
from .tools import ToolExecutionError, dispatch_tool


def load_manifest() -> Dict[str, Any]:
    here = Path(__file__).resolve().parent
    candidates = [
        here / "registry-manifest.json",
        here.parent.parent.parent.parent / "spec" / "registry-manifest.json",
        Path.cwd() / "spec" / "registry-manifest.json",
    ]
    for c in candidates:
        if c.exists():
            return json.loads(c.read_text(encoding="utf-8"))
    raise FileNotFoundError("Could not locate spec/registry-manifest.json")


def resolve_selectors(
    catalog: List[Dict[str, Any]],
    presets: List[Dict[str, Any]],
    preset: str,
    explicit_enable: List[str],
) -> Set[str]:
    preset_obj = next((p for p in presets if p["name"] == preset), None)
    known_names = {t["name"] for t in catalog}
    # Presets are frozen explicit tool-name lists: exact names only, never glob-expanded.
    active: Set[str] = {n for n in (preset_obj["selectors"] if preset_obj else []) if n in known_names}
    selectors = [s.strip() for s in explicit_enable if s and s.strip()]
    for sel in selectors:
        if sel == "*":
            active.update(known_names)
        elif sel.endswith(".*"):
            dom = sel[:-2]
            for t in catalog:
                if t["domain"] == dom:
                    active.add(t["name"])
        elif sel in known_names:
            active.add(sel)
    return active


class WarTools:
    def __init__(
        self,
        preset: str = "none",
        enable: Optional[List[str]] = None,
        security: Optional[Any] = None,
        store: Optional[KvStore] = None,
        trace_sink: Optional[TraceSink] = None,
        runtime: Optional[Dict[str, Any]] = None,
    ) -> None:
        manifest = load_manifest()
        self.catalog: List[Dict[str, Any]] = manifest["tools"]
        self.presets: List[Dict[str, Any]] = manifest["presets"]
        self.preset = preset
        self.enable = list(enable or [])
        self.security: SecurityConfig = coerce_security_config(security)
        self.store: KvStore = store or MemoryKvStore()
        self._vault = SecretVault()
        self.trace_sink: TraceSink = RedactingTraceSink(trace_sink or MemoryTraceSink(), self._vault)
        self.active_tools = resolve_selectors(self.catalog, self.presets, self.preset, self.enable)
        self._gate = ApprovalGate(runtime)
        self._budget = BudgetGuard(runtime)
        self._retry = RetryPolicy(runtime)
        self._cache = IdempotencyCache(runtime)

    @classmethod
    def create(
        cls,
        preset: str = "none",
        enable: Optional[List[str]] = None,
        security: Optional[Any] = None,
        store: Optional[KvStore] = None,
        trace_sink: Optional[TraceSink] = None,
        runtime: Optional[Dict[str, Any]] = None,
    ) -> "WarTools":
        return cls(preset=preset, enable=enable, security=security, store=store, trace_sink=trace_sink, runtime=runtime)

    def get_active_tool_names(self) -> List[str]:
        return sorted(self.active_tools)

    def is_enabled(self, tool_name: str) -> bool:
        return tool_name in self.active_tools

    def get_tool_definitions(self) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for t in self.catalog:
            if t["name"] not in self.active_tools:
                continue
            gated = t.get("requiresApproval") is True and self._gate.enabled
            out.append(
                {
                    "name": t["name"],
                    "description": t["summary"] + APPROVAL_HINT if gated else t["summary"],
                    "inputSchema": with_approval_id_schema(t["inputSchema"]) if gated else t["inputSchema"],
                }
            )
        return out

    def export_traces(self, session_id: str = "default") -> List[Dict[str, Any]]:
        return self.trace_sink.export(session_id)

    def budget_usage(self) -> Dict[str, Any]:
        return self._budget.usage()

    def approve(self, approval_id: str) -> bool:
        """Host-side approval of a pending approvalId. Never exposed as an LLM tool."""
        return isinstance(approval_id, str) and self._gate.approve(approval_id)

    def deny(self, approval_id: str) -> bool:
        return isinstance(approval_id, str) and self._gate.deny(approval_id)

    def execute(self, tool_name: str, input_data: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        start = time.perf_counter()
        inp = dict(input_data or {})
        descriptor = next((t for t in self.catalog if t["name"] == tool_name), None)
        if not descriptor:
            env = WarToolEnvelope(
                ok=False,
                tool=tool_name,
                data=None,
                error=WarToolError(
                    code="TOOL_NOT_FOUND",
                    message=f'Tool "{tool_name}" is not registered in the WarToolsAI catalog.',
                    recoverable=False,
                ),
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
            )
            return env.model_dump(by_alias=True)

        if tool_name not in self.active_tools:
            env = WarToolEnvelope(
                ok=False,
                tool=tool_name,
                data=None,
                error=WarToolError(
                    code="TOOL_DISABLED",
                    message=f'Tool "{tool_name}" is disabled under the active Default-Off policy.',
                    recoverable=True,
                ),
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
            )
            return env.model_dump(by_alias=True)

        attempts: Optional[int] = None
        cache_on = False

        def policy_meta(out: Dict[str, Any]) -> Dict[str, Any]:
            if cache_on:
                out["meta"]["cacheHit"] = False
            if attempts is not None:
                out["meta"]["attempts"] = attempts
            return out

        try:
            sid = inp.get("sessionId")
            sid = sid if isinstance(sid, str) and sid else "default"
            gate = self._gate.check(tool_name, inp, sid, descriptor.get("requiresApproval") is True)
            if not gate["ok"]:
                gm = gate.get("meta") or {}
                gerr = gate["error"]
                env = WarToolEnvelope(
                    ok=False,
                    tool=tool_name,
                    data=None,
                    error=WarToolError(code=gerr["code"], message=gerr["message"], recoverable=gerr["recoverable"]),
                    meta=WarToolMeta(
                        duration_ms=max(1, int((time.perf_counter() - start) * 1000)),
                        truncated=False,
                        approval_id=gm.get("approvalId"),
                        approval_expires_at=gm.get("approvalExpiresAt"),
                    ),
                )
                return env.model_dump(by_alias=True)
            inp = gate["input"]
            # Vault calls are never cached: a hit would return plaintext after vault_clear/TTL or skip filling the vault.
            cache_on = self._cache.applies(descriptor) and not touches_vault(tool_name, inp)
            if cache_on:
                hit = self._cache.lookup(tool_name, sid, inp)
                if hit is not None:
                    hdata = hit["data"]
                    hout = WarToolEnvelope(
                        ok=True,
                        tool=tool_name,
                        data=hdata,
                        error=None,
                        meta=WarToolMeta(
                            duration_ms=max(1, int((time.perf_counter() - start) * 1000)),
                            truncated=len(json.dumps(hdata)) > self.security.max_output_chars,
                        ),
                    ).model_dump(by_alias=True)
                    if self._budget.active:
                        hu = self._budget.usage()
                        hout["meta"]["callsUsed"] = hu["callsUsed"]
                        if "callsRemaining" in hu:
                            hout["meta"]["callsRemaining"] = hu["callsRemaining"]
                    hout["meta"]["cacheHit"] = True
                    return hout
            token = None
            if self._budget.active:
                r = self._budget.reserve(tool_name, inp)
                if not r["ok"]:
                    berr = r["error"]
                    out = WarToolEnvelope(
                        ok=False,
                        tool=tool_name,
                        data=None,
                        error=WarToolError(code=berr["code"], message=berr["message"], recoverable=berr["recoverable"]),
                        meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
                    ).model_dump(by_alias=True)
                    out["meta"].update(r["meta"])
                    return out
                token = r["token"]
            try:
                if self._retry.applies(descriptor):
                    attempts = 0
                    while True:
                        attempts += 1
                        try:
                            data = dispatch_tool(tool_name, inp, self.security, self.store, self.trace_sink, self.catalog, self.active_tools, self._vault)
                            break
                        except Exception as e:
                            if not is_transient(e) or attempts >= self._retry.max_attempts:
                                raise
                            self._retry.sleep(self._retry.delay_ms(attempts))
                else:
                    data = dispatch_tool(tool_name, inp, self.security, self.store, self.trace_sink, self.catalog, self.active_tools, self._vault)
            finally:
                if token is not None:
                    self._budget.commit(token)
            serialized = json.dumps(data)
            if cache_on:
                self._cache.save(tool_name, sid, inp, data)
            truncated = len(serialized) > self.security.max_output_chars
            env = WarToolEnvelope(
                ok=True,
                tool=tool_name,
                data=data,
                error=None,
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=truncated),
            )
            out = env.model_dump(by_alias=True)
            if token is not None:
                u = self._budget.usage()
                out["meta"]["callsUsed"] = u["callsUsed"]
                if "callsRemaining" in u:
                    out["meta"]["callsRemaining"] = u["callsRemaining"]
            return policy_meta(out)
        except ToolExecutionError as err:
            env = WarToolEnvelope(
                ok=False,
                tool=tool_name,
                data=None,
                error=WarToolError(code=err.code, message=err.message, recoverable=err.recoverable),
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
            )
            return policy_meta(env.model_dump(by_alias=True))
        except Exception as exc:
            env = WarToolEnvelope(
                ok=False,
                tool=tool_name,
                data=None,
                error=WarToolError(code="EXECUTION_ERROR", message=str(exc), recoverable=True),
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
            )
            return policy_meta(env.model_dump(by_alias=True))
