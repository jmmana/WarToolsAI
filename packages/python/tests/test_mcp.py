import json
import os
import subprocess
import sys
import threading
import unittest

SRC = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "src"))


class McpProc:
    def __init__(self, *args):
        env = dict(os.environ)
        env["PYTHONPATH"] = SRC + os.pathsep + env.get("PYTHONPATH", "")
        self.p = subprocess.Popen(
            [sys.executable, "-m", "warlockcode_wartools_ai.mcp", *args],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, env=env,
        )
        self._timer = threading.Timer(30, self.close)
        self._timer.daemon = True
        self._timer.start()

    def send_raw(self, line):
        self.p.stdin.write(line + "\n")
        self.p.stdin.flush()

    def read(self):
        line = self.p.stdout.readline()
        if not line:
            raise AssertionError("server closed stdout")
        return json.loads(line)

    def rpc(self, id_, method, params=None):
        msg = {"jsonrpc": "2.0", "id": id_, "method": method}
        if params is not None:
            msg["params"] = params
        self.send_raw(json.dumps(msg))
        return self.read()

    def close(self):
        self._timer.cancel()
        try:
            self.p.kill()
            self.p.wait(timeout=5)
        except Exception:
            pass
        for f in (self.p.stdin, self.p.stdout):
            try:
                f.close()
            except Exception:
                pass


class McpStdioTests(unittest.TestCase):
    def server(self, *args):
        s = McpProc(*args)
        self.addCleanup(s.close)
        return s

    def test_initialize(self):
        r = self.server().rpc(1, "initialize", {"protocolVersion": "2024-11-05", "capabilities": {}})
        self.assertEqual(r["id"], 1)
        self.assertTrue(r["result"]["protocolVersion"])
        self.assertTrue(r["result"]["serverInfo"]["name"])
        self.assertIn("tools", r["result"]["capabilities"])

    def test_default_off_lists_nothing(self):
        r = self.server().rpc(1, "tools/list")
        self.assertEqual(r["result"]["tools"], [])

    def test_lists_exactly_enabled_tool(self):
        r = self.server("--enable", "math.eval").rpc(1, "tools/list")
        self.assertEqual([t["name"] for t in r["result"]["tools"]], ["math.eval"])

    def test_call_enabled_succeeds(self):
        r = self.server("--enable", "math.eval").rpc(
            1, "tools/call", {"name": "math.eval", "arguments": {"expression": "1+2"}})
        self.assertFalse(r["result"]["isError"])
        self.assertTrue(json.loads(r["result"]["content"][0]["text"])["ok"])

    def test_call_disabled_is_tool_disabled(self):
        r = self.server("--enable", "math.eval").rpc(
            1, "tools/call", {"name": "time.now", "arguments": {}})
        self.assertTrue(r["result"]["isError"])
        self.assertIn("TOOL_DISABLED", r["result"]["content"][0]["text"])

    def test_call_invalid_input(self):
        r = self.server("--enable", "time.add").rpc(
            1, "tools/call", {"name": "time.add", "arguments": {"amount": "abc", "unit": "days"}})
        self.assertTrue(r["result"]["isError"])
        self.assertIn("INVALID_INPUT", r["result"]["content"][0]["text"])

    def test_unknown_method(self):
        r = self.server().rpc(7, "nope/nothing")
        self.assertEqual(r["id"], 7)
        self.assertEqual(r["error"]["code"], -32601)

    def test_malformed_json(self):
        s = self.server()
        s.send_raw("{not json")
        r = s.read()
        self.assertEqual(r["error"]["code"], -32700)
        self.assertIsNone(r["id"])


if __name__ == "__main__":
    unittest.main()
