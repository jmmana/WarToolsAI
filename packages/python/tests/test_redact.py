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

    def test_trace_truncation_never_keeps_partial_secret(self) -> None:
        w = WarTools.create(preset="none", enable=["trace.*"])
        token = "ghp_" + "Z9" * 20
        cut_token = "x" * (200_000 - 10) + " " + token
        cut_key = "w " * 99_980 + "-----BEGIN PRIVATE KEY-----\n" + "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n" * 50 + "-----END PRIVATE KEY-----"
        w.execute("trace.log_event", {"step": "s", "message": cut_token})
        w.execute("trace.log_event", {"step": "s", "message": cut_key})
        a, b = w.export_traces()
        self.assertTrue(a["message"].endswith("[TRUNCATED]"))
        self.assertNotIn("Z9Z9", a["message"])
        self.assertNotIn("ghp_", a["message"])
        self.assertTrue(b["message"].endswith("[REDACTED_PRIVATE_KEY][TRUNCATED]"))
        self.assertNotIn("MIIE", b["message"])

    def test_sink_scrubs_keys_nested_sensitive_and_objects(self) -> None:
        from dataclasses import dataclass

        from warlockcode_wartools_ai import MemoryTraceSink, RedactingTraceSink

        @dataclass
        class Cfg:
            dsn: str = "postgres://u:p4ssw0rd@h/db"

        sink = RedactingTraceSink(MemoryTraceSink())
        sink.record("s", {"timestamp": "t", "level": "info", "step": "s", "message": "m",
                          "metadata": {"credentials": {"aws": {"key": "abc12345"}}, "AKIAIOSFODNN7EXAMPLE": 1, "cfg": Cfg(), "usage": {"prompt_tokens": 12}}})
        dump = json.dumps(sink.export("s"))
        for leak in ("abc12345", "AKIAIOSFODNN7EXAMPLE", "p4ssw0rd"):
            self.assertNotIn(leak, dump)
        self.assertIn('"prompt_tokens": 12', dump)

    def test_vendor_tokens_masked_whole(self) -> None:
        w = WarTools.create(preset="none", enable=["security.redact_secrets"])
        google = "AI" + "za" + "Sy" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"
        stripe = "sk" + "_live_" + "a1B2c3D4e5F6g7H8i9J0k1L2"
        slack = "xo" + "xb-" + "1234567890-abcdefABCDEF"
        jwt = "eyJ" + "a" * 3000 + ".eyJ" + "b" * 2500 + "." + "c" * 40
        r = w.execute("security.redact_secrets", {"text": " ".join([google, stripe, slack, jwt])})
        self.assertEqual(r["data"]["redactedText"], "[REDACTED_GOOGLE_API_KEY] [REDACTED_API_KEY] [REDACTED_SLACK_TOKEN] [REDACTED_JWT]")

    def test_linear_on_overlapping_starts(self) -> None:
        w = WarTools.create(preset="none", enable=["security.redact_secrets"])
        for text in ("eyJ-" * 49_000, "-----BEGIN PRIVATE KEY-----" * 7_000, "tokentokentoken=" + "a" * 190_000, "://a:" + ":@" * 90_000):
            t0 = time.time()
            self.assertTrue(w.execute("security.redact_secrets", {"text": text})["ok"])
            self.assertLess(time.time() - t0, 3)


class VaultTests(unittest.TestCase):
    def test_ttl_repr_and_no_secret_in_errors(self) -> None:
        from warlockcode_wartools_ai import SecretVault

        clock = [0.0]
        v = SecretVault(ttl_ms=1000, now=lambda: clock[0])
        v.open("s")
        self.assertEqual(v.add("s", "Sup3rS3cret!x"), "<SECRET_1>")
        self.assertEqual(repr(v), "[SecretVault 1 entries]")
        self.assertNotIn("Sup3rS3cret", str(v) + repr(v))
        clock[0] = 1000.0
        self.assertEqual(repr(v), "[SecretVault 0 entries]")
        with self.assertRaises(Exception) as cm:
            v.restore("s", None, "<SECRET_1>")
        self.assertNotIn("Sup3rS3cret", str(cm.exception))

    def test_capacity_and_reset_isolation(self) -> None:
        from warlockcode_wartools_ai import SecretVault

        v = SecretVault(max_entries=2)
        v.open("a")
        v.add("a", "one-value")
        v.add("a", "two-value")
        with self.assertRaises(Exception):
            v.add("a", "three-value")
        self.assertEqual(v.clear("a"), 2)

    def test_session_cap_evicts_closest_to_expiry_and_sweeps_expired(self) -> None:
        from warlockcode_wartools_ai import SecretVault

        clock = [0.0]
        v = SecretVault(ttl_ms=1000, max_sessions=2, now=lambda: clock[0])
        v.open("a")
        v.add("a", "value-a")
        clock[0] = 10.0
        v.open("b")
        v.add("b", "value-b")
        v.open("c")  # evicts "a" (closest to expiry)
        self.assertEqual(v.size("a"), 0)
        self.assertEqual(v.size("b"), 1)
        clock[0] = 1010.0  # "b" expired, "c" alive until 1010 -> both gone
        v.open("d")
        self.assertEqual(sorted(v._vaults), ["d"])

    def test_vault_values_never_reach_trace_or_snapshot_json(self) -> None:
        w = WarTools.create(preset="none", enable=["security.redact_secrets", "trace.log_event"])
        w.execute("security.redact_secrets", {"sessionId": "q", "text": "password=Sup3rS3cret!x", "vault": True})
        w.execute("trace.log_event", {"sessionId": "q", "step": "x", "message": "pw Sup3rS3cret!x", "metadata": {"n": "Sup3rS3cret!x"}})
        self.assertNotIn("Sup3rS3cret", json.dumps(w.export_traces("q")))
        self.assertNotIn("Sup3rS3cret", repr(w._vault))


if __name__ == "__main__":
    unittest.main()
