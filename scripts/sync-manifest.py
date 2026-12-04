#!/usr/bin/env python3
"""Verify parity between spec/registry-manifest.json, spec/contracts/*.json, and Node/Python/.NET SDKs."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "spec" / "registry-manifest.json"
CONTRACTS_DIR = ROOT / "spec" / "contracts"

# Contract suites that are not tied to a tool domain.
NON_DOMAIN_CONTRACTS = {"runtime"}


def _read_tree(base: Path, pattern: str, exclude: tuple[str, ...] = ()) -> str:
    parts = []
    for p in sorted(base.glob(pattern)):
        if not p.is_file():
            continue
        rel = p.relative_to(base).parts
        if any(x in exclude for x in rel):
            continue
        parts.append(p.read_text(encoding="utf-8"))
    return "\n".join(parts)


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    tools = manifest.get("tools", [])
    presets = manifest.get("presets", [])

    if manifest.get("totalTools") != len(tools) or not tools:
        print(
            f"FAIL: totalTools ({manifest.get('totalTools')}) must equal number of tools ({len(tools)}) in spec/registry-manifest.json",
            file=sys.stderr,
        )
        return 1

    ids = [t["issueNumber"] for t in tools]
    if len(ids) != len(set(ids)):
        print("FAIL: issueNumber values must be unique", file=sys.stderr)
        return 1

    names = [t["name"] for t in tools]
    if len(names) != len(set(names)):
        print("FAIL: tool names must be unique", file=sys.stderr)
        return 1

    domains = sorted({t["domain"] for t in tools})

    contract_files = sorted(CONTRACTS_DIR.glob("*.json"))
    contract_names = {f.stem for f in contract_files}
    extra = contract_names - set(domains) - NON_DOMAIN_CONTRACTS
    if extra:
        print(f"FAIL: Contract files without matching domain: {sorted(extra)}", file=sys.stderr)
        return 1

    for dom in domains:
        cpath = CONTRACTS_DIR / f"{dom}.json"
        if not cpath.exists():
            print(f"FAIL: Missing contract file {cpath}", file=sys.stderr)
            return 1
        cdata = json.loads(cpath.read_text(encoding="utf-8"))
        if cdata.get("domain") != dom or len(cdata.get("cases", [])) < 3:
            print(f"FAIL: Contract {cpath} invalid or under-covered", file=sys.stderr)
            return 1

    # Presets are frozen explicit tool-name lists
    tool_names = set(names)
    for p in presets:
        sel = p.get("selectors", [])
        label = p.get("label", "")
        bad = [s for s in sel if "*" in s or s not in tool_names]
        if bad:
            print(f"FAIL: preset {p['name']} selectors must be exact tool names: {bad}", file=sys.stderr)
            return 1
        if len(sel) != len(set(sel)):
            print(f"FAIL: preset {p['name']} has duplicate selectors", file=sys.stderr)
            return 1
        if p["name"] == "none" and sel:
            print("FAIL: preset none must be empty", file=sys.stderr)
            return 1
        m = re.search(r"\((\d+) tools?\)", label)
        if m and int(m.group(1)) != len(sel):
            print(f"FAIL: preset {p['name']} label says {m.group(1)} tools but lists {len(sel)}", file=sys.stderr)
            return 1

    # Generated shared data must be up to date
    gspec = importlib.util.spec_from_file_location("gen_shared_data", ROOT / "scripts" / "gen-shared-data.py")
    gen = importlib.util.module_from_spec(gspec)
    gspec.loader.exec_module(gen)
    problems = gen.check()
    if problems:
        for pr in problems:
            print(f"FAIL: {pr}", file=sys.stderr)
        return 1

    # Verify Node, Python, and .NET implementations reference every tool name in the manifest
    node_src = _read_tree(ROOT / "packages" / "node" / "src", "**/*.ts")
    py_src = _read_tree(ROOT / "packages" / "python" / "src" / "warlockcode_wartools_ai", "**/*.py")
    dotnet_src = _read_tree(
        ROOT / "packages" / "dotnet" / "src" / "WarlockCode.WarToolsAI", "**/*.cs", exclude=("bin", "obj")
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

    packaged = ROOT / "packages" / "python" / "src" / "warlockcode_wartools_ai" / "registry-manifest.json"
    if not packaged.exists() or packaged.read_text(encoding="utf-8") != MANIFEST_PATH.read_text(encoding="utf-8"):
        print(
            "FAIL: packages/python/src/warlockcode_wartools_ai/registry-manifest.json must be an exact copy of "
            "spec/registry-manifest.json (the PyPI wheel ships it). Run: cp spec/registry-manifest.json "
            "packages/python/src/warlockcode_wartools_ai/registry-manifest.json",
            file=sys.stderr,
        )
        return 1

    import subprocess
    srv = subprocess.run([sys.executable, str(ROOT / "scripts" / "check-server-json.py")], capture_output=True, text=True)
    if srv.returncode != 0:
        print(srv.stderr or srv.stdout, file=sys.stderr)
        return 1

    print(
        f"OK: Verified {len(tools)} tools across {len(domains)} domains, {len(presets)} presets, "
        f"{len(contract_files)} contract files, and 100% tool parity across Node, Python, and .NET."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
