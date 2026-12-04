import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from warlockcode_wartools_ai import WarTools  # noqa: E402

_HITS = [0]


class _H(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002
        return

    def do_GET(self):
        _HITS[0] += 1
        if self.path == "/down":
            self.send_response(503)
            self.end_headers()
            return
        if self.path == "/flaky2" and _HITS[0] % 3 != 0:
            self.send_response(429)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"ok": true}')


class RetryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), _H)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def mk(self, **runtime):
        return WarTools.create(
            enable=["web.*", "math.*", "kv.*"],
            security={"httpAllowDomains": ["127.0.0.1"], "allowPrivateTestLoopback": True},
            runtime={"approval": {"mode": "off"}, **runtime},
        )

    def test_backoff_uses_injected_sleep_and_random(self):
        sleeps = []
        w = self.mk(retry={"tools": ["web.fetch_json"], "maxAttempts": 4, "baseDelayMs": 100, "maxDelayMs": 250, "jitter": 0, "sleep": sleeps.append})
        r = w.execute("web.fetch_json", {"url": f"{self.base}/down"})
        self.assertEqual(r["error"]["code"], "UPSTREAM_UNAVAILABLE")
        self.assertEqual(r["meta"]["attempts"], 4)
        self.assertEqual(sleeps, [100, 200, 250])
        s2 = []
        j = self.mk(retry={"tools": ["web.*"], "maxAttempts": 3, "baseDelayMs": 100, "jitter": 0.5, "random": lambda: 0.5, "sleep": s2.append})
        j.execute("web.fetch_json", {"url": f"{self.base}/down"})
        self.assertEqual(s2, [75, 150])

    def test_retries_and_cache_hits_do_not_consume_budget(self):
        w = self.mk(
            budget={"maxCalls": 2},
            retry={"tools": ["web.fetch_json"], "baseDelayMs": 0, "sleep": lambda ms: None},
            idempotency={"tools": ["math.eval"]},
        )
        _HITS[0] = 0
        r = w.execute("web.fetch_json", {"url": f"{self.base}/flaky2"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["meta"]["attempts"], 3)
        self.assertEqual(r["meta"]["callsUsed"], 1)
        self.assertEqual(w.execute("math.eval", {"expression": "2*3"})["meta"]["callsUsed"], 2)
        hit = w.execute("math.eval", {"expression": "2*3"})
        self.assertTrue(hit["meta"]["cacheHit"])
        self.assertEqual(hit["meta"]["callsUsed"], 2)
        self.assertEqual(w.execute("math.eval", {"expression": "9"})["error"]["code"], "BUDGET_EXCEEDED")

    def test_cache_is_per_session_and_independent_copy(self):
        w = self.mk(idempotency={"tools": ["math.eval"]})
        a = w.execute("math.eval", {"expression": "1+1", "sessionId": "s1"})
        a["data"]["numeric"] = 999
        b = w.execute("math.eval", {"expression": "1+1", "sessionId": "s1"})
        self.assertTrue(b["meta"]["cacheHit"])
        self.assertEqual(b["data"]["numeric"], 2)
        self.assertFalse(w.execute("math.eval", {"expression": "1+1", "sessionId": "s2"})["meta"]["cacheHit"])
        self.assertTrue(w.execute("math.eval", {"sessionId": "s1", "expression": "1+1"})["meta"]["cacheHit"])

    def test_side_effects_need_opt_in_and_config_is_validated(self):
        w = self.mk(idempotency={"tools": ["kv.*"]})
        w.execute("kv.set", {"key": "k", "value": 1})
        self.assertNotIn("cacheHit", w.execute("kv.set", {"key": "k", "value": 1})["meta"])
        x = self.mk(idempotency={"tools": ["kv.set"], "allowSideEffects": True})
        x.execute("kv.set", {"key": "k", "value": 1})
        self.assertTrue(x.execute("kv.set", {"key": "k", "value": 1})["meta"]["cacheHit"])
        for bad in (
            {"retry": {"tools": []}},
            {"retry": {"tools": ["web.*"], "maxAttempts": 0}},
            {"retry": {"tools": ["web.*"], "jitter": 2}},
            {"idempotency": {"tools": ["x"], "ttlMs": -1}},
        ):
            with self.assertRaises(ValueError):
                self.mk(**bad)


if __name__ == "__main__":
    unittest.main()
