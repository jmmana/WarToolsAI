from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from .models import SecurityConfig, WarToolEnvelope, WarToolError, WarToolMeta, coerce_security_config
from .stores import KvStore, MemoryKvStore, MemoryTraceSink, TraceSink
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
    selectors = list(preset_obj["selectors"] if preset_obj else []) + [s.strip() for s in explicit_enable if s and s.strip()]
    active: Set[str] = set()
    known_names = {t["name"] for t in catalog}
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
    ) -> None:
        manifest = load_manifest()
        self.catalog: List[Dict[str, Any]] = manifest["tools"]
        self.presets: List[Dict[str, Any]] = manifest["presets"]
        self.preset = preset
        self.enable = list(enable or [])
        self.security: SecurityConfig = coerce_security_config(security)
        self.store: KvStore = store or MemoryKvStore()
        self.trace_sink: TraceSink = trace_sink or MemoryTraceSink()
        self.active_tools = resolve_selectors(self.catalog, self.presets, self.preset, self.enable)

    @classmethod
    def create(
        cls,
        preset: str = "none",
        enable: Optional[List[str]] = None,
        security: Optional[Any] = None,
        store: Optional[KvStore] = None,
        trace_sink: Optional[TraceSink] = None,
    ) -> "WarTools":
        return cls(preset=preset, enable=enable, security=security, store=store, trace_sink=trace_sink)

    def get_active_tool_names(self) -> List[str]:
        return sorted(self.active_tools)

    def is_enabled(self, tool_name: str) -> bool:
        return tool_name in self.active_tools

    def get_tool_definitions(self) -> List[Dict[str, Any]]:
        return [
            {
                "name": t["name"],
                "description": t["summary"],
                "inputSchema": t["inputSchema"],
            }
            for t in self.catalog
            if t["name"] in self.active_tools
        ]

    def export_traces(self, session_id: str = "default") -> List[Dict[str, Any]]:
        return self.trace_sink.export(session_id)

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

        try:
            data = dispatch_tool(tool_name, inp, self.security, self.store, self.trace_sink, self.catalog, self.active_tools)
            serialized = json.dumps(data)
            truncated = len(serialized) > self.security.max_output_chars
            env = WarToolEnvelope(
                ok=True,
                tool=tool_name,
                data=data,
                error=None,
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=truncated),
            )
            return env.model_dump(by_alias=True)
        except ToolExecutionError as err:
            env = WarToolEnvelope(
                ok=False,
                tool=tool_name,
                data=None,
                error=WarToolError(code=err.code, message=err.message, recoverable=err.recoverable),
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
            )
            return env.model_dump(by_alias=True)
        except Exception as exc:
            env = WarToolEnvelope(
                ok=False,
                tool=tool_name,
                data=None,
                error=WarToolError(code="EXECUTION_ERROR", message=str(exc), recoverable=True),
                meta=WarToolMeta(duration_ms=max(1, int((time.perf_counter() - start) * 1000)), truncated=False),
            )
            return env.model_dump(by_alias=True)
