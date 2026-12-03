from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = PKG_DIR / "src"
ROOT = PKG_DIR.parent.parent

if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from warlockcode_wartools_ai._lib import unicode as uk  # noqa: E402
from warlockcode_wartools_ai._generated.shared_data import EXAMPLE  # noqa: E402

NAMES = {
    "foldCase": "fold_case",
    "cpLength": "cp_length",
    "cpSlice": "cp_slice",
    "compareCodePoints": "compare_code_points",
    "charClass": "char_class",
    "round4": "round4",
}


class UnicodeKitTest(unittest.TestCase):
    def test_shared_vectors(self) -> None:
        vectors = json.loads((ROOT / "spec" / "unit" / "unicode-kit.json").read_text(encoding="utf-8"))
        for c in vectors["cases"]:
            fn, args = c["fn"], c["input"]
            if fn == "stableSort":
                actual = [x["id"] for x in uk.stable_sort(args[0], lambda a, b: a["k"] - b["k"])]
            elif fn == "jaccard":
                actual = uk.jaccard(args[0], args[1])
            else:
                actual = getattr(uk, NAMES[fn])(*args)
            self.assertEqual(actual, c["expected"], f"{fn} {args}")

    def test_native_offsets_are_identity(self) -> None:
        s = "a\U0001F600b"
        self.assertEqual(uk.native_to_cp(s, 2), 2)
        self.assertEqual(uk.cp_to_native(s, 2), 2)
        self.assertEqual(uk.code_points(s), [97, 0x1F600, 98])

    def test_round4_non_finite(self) -> None:
        with self.assertRaises(ValueError):
            uk.round4(float("nan"))
        with self.assertRaises(ValueError):
            uk.round4(float("inf"))

    def test_generated_example_matches_spec(self) -> None:
        expected = json.loads((ROOT / "spec" / "data" / "example.json").read_text(encoding="utf-8"))
        self.assertEqual(EXAMPLE, expected)
        self.assertEqual(EXAMPLE["emoji"], "\U0001F600")


if __name__ == "__main__":
    unittest.main()
