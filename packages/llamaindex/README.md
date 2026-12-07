# llama-index-tools-wartools

[WarToolsAI](https://github.com/jmmana/WarToolsAI) tools as LlamaIndex `FunctionTool` objects. WarToolsAI is a **Default-Off** runtime: you only get the tools you enable, by preset or by name.

```bash
pip install llama-index-tools-wartools
```

```python
from warlockcode_wartools_ai import WarTools
from llama_index.tools.wartools import get_wartools_tools

wt = WarTools.create(preset="minimal")      # 9 tools: time, kv, catalog
tools = get_wartools_tools(wt)               # list[FunctionTool]

# agent = FunctionAgent(tools=tools, llm=llm)
print([t.metadata.name for t in tools])      # ['time_now', 'time_diff', ...]
```

- Tool names replace `.` with `_` (`time.now` → `time_now`).
- Results are JSON strings. A failed call (for example `INVALID_INPUT`) returns `ERROR <code>: <message>` to the model instead of raising.
- Approval gate, budget guard and retries from the WarTools runtime stay in force: pass `runtime={...}` to `WarTools.create`.

Docs: https://jmmana.github.io/WarToolsAI/ · License MIT.
