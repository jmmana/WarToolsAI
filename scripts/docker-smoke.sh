#!/usr/bin/env bash
# Usage: scripts/docker-smoke.sh IMAGE  — MCP stdio handshake against the image.
set -euo pipefail
IMAGE="${1:?image}"
OUT=$( { 
  echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}'
  echo '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  echo '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
  echo '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"fs.read_file","arguments":{"path":"notes.txt"}}}'
  sleep 3
} | docker run -i --rm "$IMAGE" --preset minimal)
echo "$OUT" | python3 -c '
import sys, json
msgs = {m["id"]: m for m in map(json.loads, filter(None, sys.stdin.read().splitlines())) if "id" in m}
n = len(msgs[2]["result"]["tools"])
assert n == 9, f"expected 9 tools, got {n}"
assert "TOOL_DISABLED" in json.dumps(msgs[3]), msgs[3]
print("OK: 9 tools, fs.read_file -> TOOL_DISABLED")
'
