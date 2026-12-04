import os
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from warlockcode_wartools_ai import SqliteKvStore, WarTools  # noqa: E402


def rec(value, exp=None):
    return {"value": value, "updatedAt": "2026-01-01T00:00:00Z", "expiresAtMs": exp}


class SqliteStoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, "sub", "kv.db")

    def tearDown(self):
        self.tmp.cleanup()

    def test_roundtrip_and_namespaces(self):
        s = SqliteKvStore(self.path)
        s.set("s1", "a", "k", rec({"x": [1, "é"]}))
        s.set("s1", "b", "k", rec("other"))
        self.assertEqual(s.get("s1", "a", "k")["value"], {"x": [1, "é"]})
        self.assertEqual(s.get("s1", "b", "k")["value"], "other")
        self.assertIsNone(s.get("s2", "a", "k"))
        s.set("s1", "a", "k", rec("v2"))
        s.set("s1", "a", "j", rec(1))
        self.assertEqual(s.list("s1", "a"), ["k", "j"])
        self.assertEqual(s.list("s1", "a", "j"), ["j"])
        self.assertTrue(s.delete("s1", "a", "k"))
        self.assertFalse(s.delete("s1", "a", "k"))
        s.close()

    def test_ttl_expiry(self):
        s = SqliteKvStore(self.path)
        s.set("s", "n", "old", rec("x", int(time.time() * 1000) - 1))
        s.set("s", "n", "new", rec("y", int(time.time() * 1000) + 60000))
        self.assertIsNone(s.get("s", "n", "old"))
        s.set("s", "n", "old2", rec("x", int(time.time() * 1000) - 1))
        self.assertEqual(s.list("s", "n"), ["new"])
        self.assertEqual([e["key"] for e in s.list_all_session_kv("s")], ["new"])
        s.close()

    def test_persistence_across_reopen(self):
        s = SqliteKvStore(self.path)
        s.set("s", "n", "k", rec("persisted"))
        s.save_scratchpad("s", {"goal": "g", "steps": [], "notes": []})
        s.save_checkpoint("s", {"name": "cp", "timestamp": "t", "kv": [], "scratchpad": _sp()})
        s.close()
        s2 = SqliteKvStore(self.path)
        self.assertEqual(s2.get("s", "n", "k")["value"], "persisted")
        self.assertEqual(s2.get_scratchpad("s")["goal"], "g")
        self.assertEqual(s2.list_checkpoints("s"), [{"name": "cp", "timestamp": "t"}])
        self.assertEqual(s2.load_checkpoint("s", "cp")["name"], "cp")
        self.assertIsNone(s2.load_checkpoint("s", "zz"))
        s2.close()

    def test_replace_and_clear(self):
        s = SqliteKvStore(self.path)
        s.set("s", "n", "a", rec(1))
        s.replace_session_kv("s", [{"namespace": "m", "key": "b", "entry": rec(2)}])
        self.assertEqual([(e["namespace"], e["key"]) for e in s.list_all_session_kv("s")], [("m", "b")])
        s.clear_session("s")
        self.assertEqual(s.list_all_session_kv("s"), [])
        self.assertEqual(s.get_scratchpad("s"), {"goal": "", "steps": [], "notes": []})
        s.close()

    def test_fts_prefilter_follows_writes(self):
        s = SqliteKvStore(self.path)
        if not s.fts_available:
            self.assertIsNone(s.fts_prefilter("s", "n", "hello"))
            return
        s.set("s", "n", "a", rec("hello brave world"))
        s.set("s", "n", "b", rec({"t": "goodbye"}))
        self.assertEqual(s.fts_prefilter("s", "n", "hello"), ["a"])
        s.set("s", "n", "a", rec("changed"))
        self.assertEqual(s.fts_prefilter("s", "n", "hello"), [])
        s.delete("s", "n", "b")
        self.assertEqual(s.fts_prefilter("s", "n", "goodbye"), [])
        s.close()

    def test_wartools_kv_via_sqlite_store(self):
        def kit():
            return WarTools.create(preset="none", enable=["kv.*"], store=SqliteKvStore(self.path))

        t = kit()
        self.assertTrue(t.execute("kv.set", {"key": "k", "value": "v", "namespace": "p"})["ok"])
        out = kit().execute("kv.get", {"key": "k", "namespace": "p"})
        self.assertEqual(out["data"]["value"], "v")

    def test_newer_schema_rejected(self):
        s = SqliteKvStore(self.path)
        s._db.execute("UPDATE meta SET value='99' WHERE key='schema_version'")
        s.close()
        with self.assertRaises(RuntimeError):
            SqliteKvStore(self.path)


def _sp():
    return {"goal": "", "steps": [], "notes": []}


if __name__ == "__main__":
    unittest.main()
