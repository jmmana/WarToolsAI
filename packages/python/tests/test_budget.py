from __future__ import annotations

import sys
import unittest
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from warlockcode_wartools_ai import WarTools  # noqa: E402


def make(budget=None):
    rt = {"approval": {"mode": "off"}}
    if budget is not None:
        rt["budget"] = budget
    return WarTools.create(enable=["time.now"], runtime=rt)


class BudgetGuardTests(unittest.TestCase):
    def test_max_calls(self):
        w = make({"maxCalls": 2})
        a = w.execute("time.now", {})
        self.assertTrue(a["ok"])
        self.assertEqual(a["meta"]["callsUsed"], 1)
        self.assertEqual(a["meta"]["callsRemaining"], 1)
        w.execute("time.now", {})
        c = w.execute("time.now", {})
        self.assertFalse(c["ok"])
        self.assertEqual(c["error"]["code"], "BUDGET_EXCEEDED")
        self.assertEqual(c["meta"]["callsUsed"], 2)
        self.assertEqual(c["meta"]["callsRemaining"], 0)

    def test_cost_and_off(self):
        w = make({"maxCost": 5, "costFn": lambda t, i: 3})
        self.assertTrue(w.execute("time.now", {})["ok"])
        self.assertEqual(w.execute("time.now", {})["error"]["code"], "BUDGET_EXCEEDED")
        self.assertNotIn("callsUsed", make().execute("time.now", {})["meta"])
        with self.assertRaises(ValueError):
            make({"maxCalls": 0})


if __name__ == "__main__":
    unittest.main()
