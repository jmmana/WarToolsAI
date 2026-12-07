"""LangChain tools for WarToolsAI: the enabled tools of a ``WarTools`` runtime as ``BaseTool`` objects."""
from __future__ import annotations

import asyncio
import json
import re
from typing import Any, Dict, List

from langchain_core.tools import BaseTool, StructuredTool, ToolException
from warlockcode_wartools_ai import WarTools

__all__ = ["WarToolsToolkit", "get_wartools_tools", "lc_name"]


def lc_name(tool_name: str) -> str:
    """``time.now`` -> ``time_now``: LangChain/OpenAI tool names allow only ``[a-zA-Z0-9_-]``."""
    return re.sub(r"[^a-zA-Z0-9_-]", "_", tool_name)


def _unwrap(envelope: Dict[str, Any]) -> str:
    if envelope.get("ok"):
        return json.dumps(envelope.get("data"), ensure_ascii=False, default=str)
    err = envelope.get("error") or {}
    raise ToolException(f"{err.get('code', 'ERROR')}: {err.get('message', 'tool failed')}")


class WarToolsToolkit:
    """Wraps a WarTools runtime. Only tools enabled in the runtime (Default-Off) are exposed."""

    def __init__(self, wartools: WarTools) -> None:
        self.wartools = wartools

    def get_tools(self) -> List[BaseTool]:
        tools: List[BaseTool] = []
        for d in self.wartools.get_tool_definitions():
            name = d["name"]

            def run(_name: str = name, **kwargs: Any) -> str:
                return _unwrap(self.wartools.execute(_name, kwargs))

            async def arun(_name: str = name, **kwargs: Any) -> str:
                return await asyncio.to_thread(run, _name, **kwargs)

            tools.append(
                StructuredTool(
                    name=lc_name(name),
                    description=d["description"],
                    args_schema=d["inputSchema"],
                    func=run,
                    coroutine=arun,
                    handle_tool_error=True,
                )
            )
        return tools


def get_wartools_tools(wartools: WarTools) -> List[BaseTool]:
    return WarToolsToolkit(wartools).get_tools()
