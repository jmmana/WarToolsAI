from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Set

from ..models import SecurityConfig
from ..stores import KvStore, TraceSink


@dataclass
class ToolContext:
    input: Dict[str, Any]
    session_id: str
    security: SecurityConfig
    store: KvStore
    trace_sink: TraceSink
    catalog: List[Dict[str, Any]]
    active_tools: Set[str]

    @classmethod
    def build(
        cls,
        inp: Dict[str, Any],
        security: SecurityConfig,
        store: KvStore,
        trace_sink: TraceSink,
        catalog: List[Dict[str, Any]],
        active_tools: Set[str],
    ) -> "ToolContext":
        sid = inp.get("sessionId")
        session_id = sid if isinstance(sid, str) and sid else "default"
        return cls(inp, session_id, security, store, trace_sink, catalog, active_tools)


Handler = Callable[[ToolContext], Any]
