from __future__ import annotations

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = PKG_DIR / "src"

if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from warlockcode_wartools_ai import MemoryKvStore, MemoryTraceSink, SecurityConfig, load_manifest  # noqa: E402
from warlockcode_wartools_ai import tools  # noqa: E402
from warlockcode_wartools_ai._lib.errors import ToolExecutionError  # noqa: E402
from warlockcode_wartools_ai.handlers import REGISTRY  # noqa: E402
from warlockcode_wartools_ai.handlers.context import ToolContext  # noqa: E402
from warlockcode_wartools_ai.registry import resolve_selectors  # noqa: E402


class HandlerRegistryTest(unittest.TestCase):
    def test_registry_matches_manifest(self) -> None:
        names = {t["name"] for t in load_manifest()["tools"]}
        self.assertEqual(set(REGISTRY), names)
        for h in REGISTRY.values():
            self.assertTrue(callable(h))

    def test_facade_aliases(self) -> None:
        for n in (
            "dispatch_tool", "ToolExecutionError", "_safe_fetch_text", "_resolve_sandbox_path",
            "_is_private_ip", "_domain_matches", "_html_to_markdown", "_strip_html",
            "_format_in_timezone", "_parse_iso_datetime", "_evaluate_math_ast", "_clean_number",
            "_parse_csv_lines", "_luhn_valid", "_validate_json_schema_simple", "_query_json_path",
            "_RedirectStop", "_NoAutoRedirectHandler",
        ):
            self.assertTrue(hasattr(tools, n), n)

    def test_error_class_identity(self) -> None:
        self.assertIs(tools.ToolExecutionError, ToolExecutionError)

    def test_unknown_tool_not_implemented(self) -> None:
        with self.assertRaises(ToolExecutionError) as cm:
            tools.dispatch_tool("x.unknown", {}, SecurityConfig(), MemoryKvStore(), MemoryTraceSink(), [], set())
        self.assertEqual(cm.exception.code, "NOT_IMPLEMENTED")

    def test_import_handlers_first_no_cycle(self) -> None:
        env = dict(os.environ)
        env["PYTHONPATH"] = str(SRC_DIR)
        subprocess.run(
            [sys.executable, "-c", "import warlockcode_wartools_ai.handlers"],
            env=env, check=True, timeout=20,
        )

    def test_presets_frozen(self) -> None:
        m = load_manifest()
        cat, presets = m["tools"], m["presets"]
        counts = {"none": 0, "minimal": 9, "agent-core": 16, "research": 14, "data-ops": 16}
        for name, n in counts.items():
            self.assertEqual(len(resolve_selectors(cat, presets, name, [])), n, name)
        extra = cat + [{"name": "time.extra", "domain": "time"}]
        self.assertEqual(len(resolve_selectors(extra, presets, "minimal", [])), 9)
        self.assertEqual(len(resolve_selectors(cat, presets, "minimal", ["text.*"])), 18)
        self.assertEqual(len(resolve_selectors(cat, presets, "none", ["*"])), 57)

    def test_presets_match_pre_freeze_expansion(self) -> None:
        m = load_manifest()
        legacy = json.loads((PKG_DIR.parent.parent / "spec" / "unit" / "preset-legacy.json").read_text(encoding="utf-8"))
        baseline = [t for t in m["tools"] if t["name"] not in legacy["postBaselineTools"]]
        for p in m["presets"]:
            sel = legacy["presets"][p["name"]]
            expanded = resolve_selectors(baseline, m["presets"], "none", sel)
            self.assertEqual(sorted(p["selectors"]), sorted(expanded), p["name"])

    def test_context_session_id(self) -> None:
        def build(inp):
            return ToolContext.build(inp, SecurityConfig(), MemoryKvStore(), MemoryTraceSink(), [], set()).session_id

        self.assertEqual(build({}), "default")
        self.assertEqual(build({"sessionId": ""}), "default")
        self.assertEqual(build({"sessionId": 5}), "default")
        self.assertEqual(build({"sessionId": "s1"}), "s1")


if __name__ == "__main__":
    unittest.main()
