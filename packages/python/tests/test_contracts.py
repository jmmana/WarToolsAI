from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

PKG_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = PKG_DIR / "src"
ROOT_DIR = PKG_DIR.parent.parent
CONTRACTS_DIR = ROOT_DIR / "spec" / "contracts"

if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from warlockcode_wartools_ai import FileTraceSink, JsonFileKvStore, SqliteKvStore, WarTools  # noqa: E402


def _make_store(kind, store_file):
    if not kind:
        return None
    if kind == "sqlite":
        return SqliteKvStore(str(store_file) + ".db")
    return JsonFileKvStore(str(store_file))


_FLAKY_SEEN: set[str] = set()


class _ContractHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def do_GET(self) -> None:
        if self.path == "/article":
            html = (
                '<!doctype html><html lang="en"><head><title>WarTools Article</title>'
                '<meta name="description" content="Deterministic tool execution" />'
                '<meta name="author" content="WarlockCode" /></head>'
                '<body><h1>WarTools Article</h1><p>Hello World from local contract server.</p>'
                '<a href="/docs">Internal Docs</a><a href="https://external.example.org/out">External</a></body></html>'
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(html)
            return
        if self.path == "/api/data":
            body = json.dumps({"service": "wartools", "ok": True}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith("/flaky"):
            # First request per distinct URL answers 503, later ones 200 (used by the retry contracts).
            if self.path not in _FLAKY_SEEN:
                _FLAKY_SEEN.add(self.path)
                self.send_response(503)
                self.end_headers()
                self.wfile.write(b"unavailable")
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"flaky": "ok"}')
            return
        if self.path.startswith("/ratelimit"):
            self.send_response(429)
            self.end_headers()
            self.wfile.write(b"slow down")
            return
        if self.path == "/slow":
            time.sleep(0.4)
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"{}")
            return
        self.send_response(404)
        self.end_headers()


def _replace_placeholders(val: Any, vars_map: dict[str, str]) -> Any:
    if isinstance(val, str):
        out = val
        for k, v in vars_map.items():
            out = out.replace(f"{{{{{k}}}}}", v)
        return out
    if isinstance(val, list):
        return [_replace_placeholders(x, vars_map) for x in val]
    if isinstance(val, dict):
        return {k: _replace_placeholders(v, vars_map) for k, v in val.items()}
    return val


def _contract_runtime(rt: Any) -> dict[str, Any]:
    """Contract runtimes are JSON: approval.onRequest is "approve" | "deny" | "throw" and maps to a host callback."""
    if not rt:
        return {"approval": {"mode": "off"}}
    approval = dict(rt.get("approval") or {})
    decision = approval.get("onRequest")
    if decision is not None:
        def on_request(req: dict[str, Any], _d: str = decision) -> bool:
            if _d == "throw":
                raise RuntimeError("host failure")
            return (
                _d == "approve"
                and str(req.get("approvalId", "")).startswith("apr_")
                and len(str(req.get("argsHash", ""))) == 16
            )

        approval["onRequest"] = on_request
    return {**rt, "approval": approval}


class PythonContractsTest(unittest.TestCase):
    server: ThreadingHTTPServer
    base_url: str

    @classmethod
    def setUpClass(cls) -> None:
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), _ContractHandler)
        port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def test_all_domain_contracts(self) -> None:
        files = sorted(CONTRACTS_DIR.glob("*.json"))
        self.assertGreater(len(files), 0)
        vars_map = {"LOCAL_HTTP_URL": self.base_url}

        for contract_file in files:
            contract = json.loads(contract_file.read_text(encoding="utf-8"))
            for case in contract["cases"]:
                with self.subTest(domain=contract["domain"], case=case["id"]):
                    tmp = Path(tempfile.mkdtemp(prefix="wartools-py-"))
                    try:
                        fs_root = tmp / "sandbox"
                        fs_root.mkdir(parents=True, exist_ok=True)
                        store_file = tmp / "store.json"
                        trace_file = tmp / "trace.jsonl"

                        (tmp / "sandbox2").mkdir()
                        (tmp / "sandbox2" / "secret.txt").write_text("SECRET_OUTSIDE_SANDBOX", encoding="utf-8")

                        if case.get("createSymlinkEscape"):
                            # kind: "file" (default) -> outside file, "dir" -> outside dir holding a secret file, "dangling" -> missing outside file
                            kind = case["createSymlinkEscape"].get("kind", "file")
                            link_path = fs_root / case["createSymlinkEscape"]["linkName"]
                            if kind == "dir":
                                outside_dir = tmp / "outside_dir"
                                outside_dir.mkdir()
                                (outside_dir / "SECRET_OUTSIDE_SANDBOX.txt").write_text("SECRET_OUTSIDE_SANDBOX", encoding="utf-8")
                                os.symlink(outside_dir, link_path, target_is_directory=True)
                            elif kind == "dangling":
                                os.symlink(tmp / "outside_missing.txt", link_path)
                            else:
                                outside = tmp / "outside_secret.txt"
                                outside.write_text("SECRET_OUTSIDE_SANDBOX", encoding="utf-8")
                                os.symlink(outside, link_path)

                        cfg = case.get("config") or {}
                        sec = dict(cfg.get("security") or {})
                        if case.get("useSandboxFs"):
                            sec["fsRoot"] = str(fs_root)

                        def build_kit() -> WarTools:
                            return WarTools.create(
                                preset=cfg.get("preset", "none"),
                                # Contract cases opt in to the approval gate via config.runtime; otherwise it is off.
                                runtime=_contract_runtime(cfg.get("runtime")),
                                enable=cfg.get("enable", []),
                                security=sec,
                                store=_make_store(case.get("persistentStore"), store_file),
                                trace_sink=FileTraceSink(str(trace_file)) if case.get("useTraceSink") else None,
                            )

                        kit = build_kit()
                        for step in case.get("setup") or []:
                            res = kit.execute(step["tool"], _replace_placeholders(step.get("input") or {}, vars_map))
                            self.assertTrue(res["ok"], f"Setup failed in {case['id']}: {res['error']}")

                        if case.get("restartInstance"):
                            kit = build_kit()

                        for step in case.get("preInput") or []:
                            res = kit.execute(step["tool"], _replace_placeholders(step.get("input") or {}, vars_map))
                            self.assertTrue(res["ok"], f"PreInput failed in {case['id']}: {res['error']}")

                        case_vars = dict(vars_map)
                        case_vars["LAST_APPROVAL_ID"] = ""
                        for step in case.get("steps") or []:
                            if step.get("sleepMs"):
                                time.sleep(step["sleepMs"] / 1000)
                                continue
                            if step.get("approve") or step.get("deny"):
                                fn = kit.approve if step.get("approve") else kit.deny
                                self.assertTrue(fn(case_vars["LAST_APPROVAL_ID"]), f"{case['id']}: approve/deny step failed")
                                continue
                            sres = kit.execute(step["tool"], _replace_placeholders(step.get("input") or {}, case_vars))
                            if sres["meta"].get("approvalId"):
                                case_vars["LAST_APPROVAL_ID"] = sres["meta"]["approvalId"]
                            sexp = step.get("expect")
                            if sexp:
                                self.assertEqual(sres["ok"], sexp["ok"], f"{case['id']} step {step['tool']} -> {sres['error']}")
                                if sexp.get("errorCode"):
                                    self.assertEqual(sres["error"]["code"], sexp["errorCode"])

                        res = kit.execute(case["tool"], _replace_placeholders(case.get("input") or {}, case_vars))
                        expect = case["expect"]
                        self.assertEqual(res["ok"], expect["ok"], f"{case['id']} -> {res['error']}")

                        if not expect["ok"] and expect.get("errorCode"):
                            self.assertEqual(res["error"]["code"], expect["errorCode"])

                        if "metaTruncated" in expect:
                            self.assertEqual(res["meta"]["truncated"], expect["metaTruncated"])

                        for mk in expect.get("metaKeys") or []:
                            self.assertIn(mk, res["meta"], f"{case['id']} meta missing {mk}")

                        for mk in expect.get("metaKeysAbsent") or []:
                            self.assertNotIn(mk, res["meta"], f"{case['id']} meta unexpectedly has {mk}")

                        for k, v in (expect.get("metaEquals") or {}).items():
                            self.assertEqual(res["meta"].get(k), v, f"{case['id']} meta.{k}")

                        for key in expect.get("dataKeys") or []:
                            self.assertIn(key, res["data"])

                        for k, v in (expect.get("dataEquals") or {}).items():
                            self.assertEqual(res["data"][k], v, f"{case['id']} field {k}")

                        for k, substr in (expect.get("dataContains") or {}).items():
                            self.assertIn(substr, str(res["data"].get(k, "")))

                        # Substring checks over the whole JSON-serialized data (e.g. nested entries/matches).
                        if "dataContainsText" in expect:
                            self.assertIn(expect["dataContainsText"], json.dumps(res["data"], ensure_ascii=False), case["id"])
                        if "dataNotContainsText" in expect:
                            self.assertNotIn(expect["dataNotContainsText"], json.dumps(res["data"], ensure_ascii=False), case["id"])

                        if case.get("useTraceSink") and res["ok"]:
                            self.assertTrue(trace_file.exists())
                            exported = kit.export_traces((case.get("input") or {}).get("sessionId", "default"))
                            self.assertEqual(len(exported), 1)
                            # Secrets must never reach the sink: check both the file written and the exported events.
                            trace_text = trace_file.read_text(encoding="utf-8") + json.dumps(exported, ensure_ascii=False)
                            if "traceContainsText" in expect:
                                self.assertIn(expect["traceContainsText"], trace_text, case["id"])
                            leaks = expect.get("traceNotContainsText", [])
                            for leak in [leaks] if isinstance(leaks, str) else leaks:
                                self.assertNotIn(leak, trace_text, case["id"])
                    finally:
                        shutil.rmtree(tmp, ignore_errors=True)

    def test_mcp_stdio_approval_gate(self) -> None:
        env = dict(os.environ)
        env["PYTHONPATH"] = str(SRC_DIR)
        env.pop("WARTOOLS_ADMIN_TOKEN", None)
        tmp = tempfile.mkdtemp(prefix="wartools-py-mcp-")
        try:
            reqs = "\n".join([
                json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "fs.write_file", "arguments": {"relativePath": "a.txt", "content": "x"}}}),
                json.dumps({"jsonrpc": "2.0", "id": 2, "method": "wartools/approval", "params": {"id": "apr_x", "decision": "approve", "token": "t"}}),
                json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/list"}),
            ]) + "\n"
            proc = subprocess.run(
                [sys.executable, "-m", "warlockcode_wartools_ai.mcp", "--enable", "fs.write_file", "--fs-root", tmp],
                input=reqs, text=True, capture_output=True, env=env, timeout=10, check=True,
            )
            lines = [json.loads(l) for l in proc.stdout.strip().splitlines() if l.strip()]
            self.assertTrue(lines[0]["result"]["isError"])
            self.assertEqual(json.loads(lines[0]["result"]["content"][0]["text"])["error"]["code"], "APPROVAL_REQUIRED")
            self.assertEqual(lines[1]["error"]["code"], -32601)
            wf = next(t for t in lines[2]["result"]["tools"] if t["name"] == "fs.write_file")
            self.assertIn("approvalId", wf["inputSchema"]["properties"])
            self.assertIn("APPROVAL_REQUIRED", wf["description"])
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_mcp_stdio_default_off(self) -> None:
        env = dict(os.environ)
        env["PYTHONPATH"] = str(SRC_DIR)
        reqs = "\n".join([
            json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize"}),
            json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
            json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "kv.get", "arguments": {"key": "x"}}}),
        ]) + "\n"
        proc = subprocess.run(
            [sys.executable, "-m", "warlockcode_wartools_ai.mcp", "--enable", "time.now"],
            input=reqs,
            text=True,
            capture_output=True,
            env=env,
            timeout=10,
            check=True,
        )
        lines = [json.loads(l) for l in proc.stdout.strip().splitlines() if l.strip()]
        self.assertEqual(len(lines), 3)
        self.assertEqual([t["name"] for t in lines[1]["result"]["tools"]], ["time.now"])
        self.assertTrue(lines[2]["result"]["isError"])
        self.assertEqual(json.loads(lines[2]["result"]["content"][0]["text"])["error"]["code"], "TOOL_DISABLED")


if __name__ == "__main__":
    unittest.main()
