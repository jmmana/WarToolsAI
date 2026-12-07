import json
import unittest

from warlockcode_wartools_ai import WarTools
from llama_index.tools.wartools import WarToolsToolSpec, get_wartools_tools


class ToolSpecTest(unittest.TestCase):
    def test_default_off(self) -> None:
        self.assertEqual(get_wartools_tools(WarTools.create()), [])

    def test_minimal_schema_reaches_metadata(self) -> None:
        tools = get_wartools_tools(WarTools.create(preset="minimal"))
        self.assertEqual(len(tools), 9)
        now = next(t for t in tools if t.metadata.name == "time_now")
        self.assertIn("timezone", now.metadata.get_parameters_dict().get("properties", {}))
        diff = next(t for t in tools if t.metadata.name == "time_diff")
        self.assertEqual(sorted(diff.metadata.get_parameters_dict()["required"]), ["end", "start"])

    def test_call_and_error(self) -> None:
        tools = {t.metadata.name: t for t in WarToolsToolSpec(WarTools.create(preset="minimal")).to_tool_list()}
        out = tools["time_now"](timezone="UTC")
        self.assertEqual(json.loads(out.content)["timezone"], "UTC")
        self.assertIn("INVALID_INPUT", tools["kv_get"](key="").content)


if __name__ == "__main__":
    unittest.main()
