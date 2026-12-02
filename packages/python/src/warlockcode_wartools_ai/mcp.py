from __future__ import annotations

import argparse
import json
import sys
from typing import Any, Dict, Optional

from .models import SecurityConfig
from .registry import WarTools
from .stores import FileTraceSink, JsonFileKvStore


def handle_mcp_message(kit: WarTools, msg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    req_id = msg.get("id")
    method = msg.get("method")
    if method == "notifications/initialized":
        return None
    if method == "ping":
        return {"jsonrpc": "2.0", "id": req_id, "result": {}}
    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "serverInfo": {"name": "wartools-ai-python", "version": "0.1.0"},
                "capabilities": {"tools": {}},
            },
        }
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": kit.get_tool_definitions()}}
    if method == "tools/call":
        params = msg.get("params") or {}
        name = str(params.get("name") or "")
        args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        envelope = kit.execute(name, args)
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "content": [{"type": "text", "text": json.dumps(envelope)}],
                "isError": not envelope["ok"],
            },
        }
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}


def start_stdio_server(kit: WarTools) -> None:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
            resp = handle_mcp_message(kit, msg)
            if resp is not None and "id" in msg:
                sys.stdout.write(json.dumps(resp) + "\n")
                sys.stdout.flush()
        except Exception:
            sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}) + "\n")
            sys.stdout.flush()


def main() -> None:
    parser = argparse.ArgumentParser(description="WarToolsAI Python MCP Server")
    parser.add_argument("--preset", default="none")
    parser.add_argument("--enable", default="")
    parser.add_argument("--fs-root", default="./workspace")
    parser.add_argument("--store-file", default="")
    parser.add_argument("--trace-file", default="")
    args = parser.parse_args()

    enable = [s.strip() for s in args.enable.split(",") if s.strip()]
    store = JsonFileKvStore(args.store_file) if args.store_file else None
    trace_sink = FileTraceSink(args.trace_file) if args.trace_file else None
    kit = WarTools.create(
        preset=args.preset,
        enable=enable,
        security=SecurityConfig(fs_root=args.fs_root),
        store=store,
        trace_sink=trace_sink,
    )
    start_stdio_server(kit)


if __name__ == "__main__":
    main()
