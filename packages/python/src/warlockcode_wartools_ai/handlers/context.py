from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Set

from ..models import SecurityConfig
from ..runtime.vault import SecretVault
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
    vault: Optional[SecretVault] = None

    @classmethod
    def build(
        cls,
        inp: Dict[str, Any],
        security: SecurityConfig,
        store: KvStore,
        trace_sink: TraceSink,
        catalog: List[Dict[str, Any]],
        active_tools: Set[str],
        vault: Optional[SecretVault] = None,
    ) -> "ToolContext":
        sid = inp.get("sessionId")
        session_id = sid if isinstance(sid, str) and sid else "default"
        return cls(inp, session_id, security, store, trace_sink, catalog, active_tools, vault)


Handler = Callable[[ToolContext], Any]
