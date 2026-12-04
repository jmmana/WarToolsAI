from __future__ import annotations

from typing import Dict, Optional

from .catalog import HANDLERS as _CATALOG
from .context import Handler, ToolContext
from .crypto import HANDLERS as _CRYPTO
from .csv import HANDLERS as _CSV
from .doc import HANDLERS as _DOC
from .doc_detect import HANDLERS as _DOC_DETECT
from .encoding import HANDLERS as _ENCODING
from .agent import HANDLERS as _AGENT
from .fs import HANDLERS as _FS
from .json import HANDLERS as _JSON
from .kv import HANDLERS as _KV
from .logs import HANDLERS as _LOGS
from .math import HANDLERS as _MATH
from .scratchpad import HANDLERS as _SCRATCHPAD
from .security import HANDLERS as _SECURITY
from .state import HANDLERS as _STATE
from .text import HANDLERS as _TEXT
from .text_patch import HANDLERS as _TEXT_PATCH
from .text_rerank import HANDLERS as _TEXT_RERANK
from .text_language import HANDLERS as _TEXT_LANGUAGE
from .text_summarize import HANDLERS as _TEXT_SUMMARIZE
from .time import HANDLERS as _TIME
from .time_business import HANDLERS as _TIME_BUSINESS
from .time_cron import HANDLERS as _TIME_CRON
from .trace import HANDLERS as _TRACE
from .validate import HANDLERS as _VALIDATE
from .web import HANDLERS as _WEB

REGISTRY: Dict[str, Handler] = {}
for _mod in (
    _TIME, _TIME_BUSINESS, _TIME_CRON, _KV, _SCRATCHPAD, _WEB, _JSON, _TEXT, _TEXT_PATCH, _TEXT_RERANK, _TEXT_LANGUAGE, _TEXT_SUMMARIZE, _LOGS, _AGENT, _MATH, _CSV, _FS,
    _CRYPTO, _ENCODING, _SECURITY, _VALIDATE, _STATE, _CATALOG, _DOC, _DOC_DETECT, _TRACE,
):
    for _name, _handler in _mod.items():
        if _name in REGISTRY:
            raise RuntimeError(f"Duplicate tool handler: {_name}")
        REGISTRY[_name] = _handler


def get_handler(name: str) -> Optional[Handler]:
    return REGISTRY.get(name)


__all__ = ["REGISTRY", "get_handler", "ToolContext", "Handler"]
