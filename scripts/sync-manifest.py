#!/usr/bin/env python3
"""Verify parity between spec/registry-manifest.json, spec/contracts/*.json, and Node/Python/.NET SDKs."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "spec" / "registry-manifest.json"
CONTRACTS_DIR = ROOT / "spec" / "contracts"


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    tools = manifest.get("tools", [])
    presets = manifest.get("presets", [])

    if manifest.get("totalTools") != 50 or len(tools) != 50:
        print(f"FAIL: Expected 50 tools in spec/registry-manifest.json, got {len(tools)}", file=sys.stderr)
        return 1

    issues = {t["issueNumber"] for t in tools}
    if issues != set(range(1, 51)):
        print("FAIL: Issue numbers 1..50 must all be present cleanly", file=sys.stderr)
        return 1

    domains = sorted({t["domain"] for t in tools})
    if len(domains) != 17:
        print(f"FAIL: Expected 17 domains, got {len(domains)}", file=sys.stderr)
        return 1

    # Verify all 17 contract files exist and contain >= 3 cases
    for dom in domains:
        cpath = CONTRACTS_DIR / f"{dom}.json"
        if not cpath.exists():
            print(f"FAIL: Missing contract file {cpath}", file=sys.stderr)
            return 1
        cdata = json.loads(cpath.read_text(encoding="utf-8"))
        if cdata.get("domain") != dom or len(cdata.get("cases", [])) < 3:
            print(f"FAIL: Contract {cpath} invalid or under-covered", file=sys.stderr)
            return 1

    # Verify Node, Python, and .NET implementations reference every tool name in the manifest
    node_src = (ROOT / "packages" / "node" / "src" / "WarTools.ts").read_text(encoding="utf-8")
    py_src = (ROOT / "packages" / "python" / "src" / "warlockcode_wartools_ai" / "tools.py").read_text(encoding="utf-8")
    dotnet_src = "\n".join(
        p.read_text(encoding="utf-8")
        for p in (ROOT / "packages" / "dotnet" / "src" / "WarlockCode.WarToolsAI" / "Tools").glob("*.cs")
    )

    missing_node = [t["name"] for t in tools if f"'{t['name']}'" not in node_src]
    missing_py = [t["name"] for t in tools if f'"{t["name"]}"' not in py_src]
    missing_dotnet = [t["name"] for t in tools if f'"{t["name"]}"' not in dotnet_src]

    if missing_node or missing_py or missing_dotnet:
        if missing_node:
            print(f"FAIL: Node missing handlers: {missing_node}", file=sys.stderr)
        if missing_py:
            print(f"FAIL: Python missing handlers: {missing_py}", file=sys.stderr)
        if missing_dotnet:
            print(f"FAIL: .NET missing handlers: {missing_dotnet}", file=sys.stderr)
        return 1

    print(
        f"OK: Verified 50 tools across {len(domains)} domains, {len(presets)} presets, "
        f"17 contract files, and 100% tool parity across Node, Python, and .NET."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
