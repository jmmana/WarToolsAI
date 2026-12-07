import asyncio
import json
import unittest

from warlockcode_wartools_ai import WarTools
from langchain_wartools import WarToolsToolkit, get_wartools_tools


class ToolkitTest(unittest.TestCase):
    def test_default_off_exposes_nothing(self) -> None:
        self.assertEqual(get_wartools_tools(WarTools.create()), [])

    def test_minimal_preset_names_and_schema(self) -> None:
        tools = get_wartools_tools(WarTools.create(preset="minimal"))
        names = {t.name for t in tools}
        self.assertEqual(len(tools), 9)
        self.assertIn("time_now", names)
        self.assertIn("kv_set", names)
        self.assertTrue(all("." not in n for n in names))
        now = next(t for t in tools if t.name == "time_now")
        self.assertIn("timezone", now.args)

    def test_invoke_and_error(self) -> None:
        wt = WarTools.create(preset="minimal")
        tools = {t.name: t for t in WarToolsToolkit(wt).get_tools()}
        out = json.loads(tools["time_now"].invoke({"timezone": "UTC"}))
        self.assertEqual(out["timezone"], "UTC")
        tools["kv_set"].invoke({"key": "a", "value": "hello"})
        self.assertTrue(json.loads(tools["kv_get"].invoke({"key": "a"}))["found"])
        bad = tools["kv_get"].invoke({"key": ""})
        self.assertIn("INVALID_INPUT", bad)

    def test_async(self) -> None:
        tools = {t.name: t for t in get_wartools_tools(WarTools.create(enable=["kv.*"]))}
        asyncio.run(tools["kv_set"].ainvoke({"key": "x", "value": "needle in haystack"}))
        res = json.loads(asyncio.run(tools["kv_search"].ainvoke({"query": "needle"})))
        self.assertEqual(res["count"], 1)


if __name__ == "__main__":
    unittest.main()
