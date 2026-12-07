"""LlamaIndex tools for WarToolsAI: the enabled tools of a ``WarTools`` runtime as ``FunctionTool`` objects."""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List

from llama_index.core.tools import FunctionTool
from pydantic import BaseModel, ConfigDict
from warlockcode_wartools_ai import WarTools

__all__ = ["WarToolsToolSpec", "get_wartools_tools", "li_name"]


def li_name(tool_name: str) -> str:
    """``time.now`` -> ``time_now``."""
    return re.sub(r"[^a-zA-Z0-9_-]", "_", tool_name)


def _schema_model(name: str, schema: Dict[str, Any]) -> type:
    """A pydantic model whose JSON schema is exactly the tool's input schema."""

    class _Args(BaseModel):
        model_config = ConfigDict(extra="allow")

        @classmethod
        def model_json_schema(cls, *args: Any, **kwargs: Any) -> Dict[str, Any]:  # type: ignore[override]
            return dict(schema)

    _Args.__name__ = li_name(name) + "_args"
    return _Args


class WarToolsToolSpec:
    """Wraps a WarTools runtime. Only tools enabled in the runtime (Default-Off) are exposed."""

    def __init__(self, wartools: WarTools) -> None:
        self.wartools = wartools

    def to_tool_list(self) -> List[FunctionTool]:
        tools: List[FunctionTool] = []
        for d in self.wartools.get_tool_definitions():
            name = d["name"]

            def run(_name: str = name, **kwargs: Any) -> str:
                env = self.wartools.execute(_name, kwargs)
                if env.get("ok"):
                    return json.dumps(env.get("data"), ensure_ascii=False, default=str)
                err = env.get("error") or {}
                return f"ERROR {err.get('code', 'ERROR')}: {err.get('message', 'tool failed')}"

            tools.append(
                FunctionTool.from_defaults(
                    fn=run,
                    name=li_name(name),
                    description=d["description"],
                    fn_schema=_schema_model(name, d["inputSchema"]),
                )
            )
        return tools


def get_wartools_tools(wartools: WarTools) -> List[FunctionTool]:
    return WarToolsToolSpec(wartools).to_tool_list()
