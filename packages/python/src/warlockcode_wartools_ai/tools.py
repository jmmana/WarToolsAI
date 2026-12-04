"""Facade over the per-domain handler registry (see handlers/).

Keeps the historical public surface: dispatch_tool, ToolExecutionError and the
private helper aliases that other modules may import.
"""
from __future__ import annotations

from typing import Any, Dict, List

from ._lib.common import clean_number as _clean_number
from ._lib.common import format_in_timezone as _format_in_timezone
from ._lib.common import parse_iso_datetime as _parse_iso_datetime
from ._lib.errors import ToolExecutionError
from ._lib.html import html_to_markdown as _html_to_markdown
from ._lib.html import strip_html as _strip_html
from ._lib.net import _NoAutoRedirectHandler, _RedirectStop
from ._lib.net import domain_matches as _domain_matches
from ._lib.net import is_private_ip as _is_private_ip
from ._lib.net import safe_fetch_text as _safe_fetch_text
from ._lib.sandbox import resolve_sandbox_path as _resolve_sandbox_path
from .handlers import REGISTRY
from .handlers.context import ToolContext
from .handlers.csv import parse_csv_lines as _parse_csv_lines
from .handlers.json import query_json_path as _query_json_path
from .handlers.json import validate_json_schema_simple as _validate_json_schema_simple
from .handlers.math import evaluate_math_ast as _evaluate_math_ast
from .handlers.text import luhn_valid as _luhn_valid
from .models import SecurityConfig
from .stores import KvStore, TraceSink

__all__ = [
    "ToolExecutionError",
    "dispatch_tool",
    "_safe_fetch_text",
    "_resolve_sandbox_path",
    "_is_private_ip",
    "_domain_matches",
    "_html_to_markdown",
    "_strip_html",
    "_format_in_timezone",
    "_parse_iso_datetime",
    "_evaluate_math_ast",
    "_clean_number",
    "_parse_csv_lines",
    "_luhn_valid",
    "_validate_json_schema_simple",
    "_query_json_path",
    "_RedirectStop",
    "_NoAutoRedirectHandler",
]


def dispatch_tool(
    tool_name: str,
    inp: Dict[str, Any],
    security: SecurityConfig,
    store: KvStore,
    trace_sink: TraceSink,
    catalog: List[Dict[str, Any]],
    active_tools: set[str],
    vault: Optional[SecretVault] = None,
) -> Any:
    handler = REGISTRY.get(tool_name)
    if handler is None:
        raise ToolExecutionError("NOT_IMPLEMENTED", f'Handler for "{tool_name}" is not wired.')
    ctx = ToolContext.build(inp, security, store, trace_sink, catalog, active_tools, vault)
    return handler(ctx)
