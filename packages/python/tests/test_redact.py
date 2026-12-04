from __future__ import annotations

import json
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from warlockcode_wartools_ai import WarTools  # noqa: E402


class RedactTest(unittest.TestCase):
    def test_trace_redacts_and_keeps_count(self) -> None:
        w = WarTools.create(preset="none", enable=["trace.*"])
        r = w.execute("trace.log_event", {"step": "s", "message": "key AKIAIOSFODNN7EXAMPLE", "metadata": {"password": "hunter2hunter2", "nested": ["Bearer abcdefghijklmnopqrstuvwxyz0123"]}})
        self.assertEqual(r["data"]["eventCount"], 1)
        dump = json.dumps(w.export_traces())
        for leak in ("AKIAIOSFODNN7EXAMPLE", "hunter2", "abcdefghijklmnop"):
            self.assertNotIn(leak, dump)
        self.assertIn("[REDACTED_AWS_ACCESS_KEY]", dump)

    def test_linear_and_cap(self) -> None:
        w = WarTools.create(preset="none", enable=["security.redact_secrets"])
        t0 = time.time()
        r = w.execute("security.redact_secrets", {"text": "password=" + "a" * 150_000 + "-----BEGIN PRIVATE KEY-----" * 1500})
        self.assertTrue(r["ok"])
        self.assertLess(time.time() - t0, 3)
        self.assertEqual(w.execute("security.redact_secrets", {"text": "x" * 200_001})["error"]["code"], "INVALID_INPUT")


if __name__ == "__main__":
    unittest.main()
