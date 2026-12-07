# langchain-wartools

[WarToolsAI](https://github.com/jmmana/WarToolsAI) tools as LangChain `BaseTool` objects. WarToolsAI is a **Default-Off** runtime: you only get the tools you enable, by preset or by name.

```bash
pip install langchain-wartools
```

```python
from warlockcode_wartools_ai import WarTools
from langchain_wartools import get_wartools_tools

wt = WarTools.create(preset="minimal")      # 9 tools: time, kv, catalog
tools = get_wartools_tools(wt)               # list[BaseTool]

# Use them with any LangChain agent / model:
#   model.bind_tools(tools)  or  create_react_agent(model, tools)
print([t.name for t in tools])               # ['time_now', 'time_diff', ..., 'kv_search'...]
print(tools[0].invoke({"timezone": "UTC"}))
```

- Tool names replace `.` with `_` (`time.now` → `time_now`), because LangChain and OpenAI only accept `[a-zA-Z0-9_-]`.
- Results are JSON strings. A failed call (for example `INVALID_INPUT` or `TOOL_DISABLED`) is returned to the model as an error message instead of raising.
- Async is supported (`ainvoke`).
- Approval gate, budget guard and retries from the WarTools runtime stay in force: pass `runtime={...}` to `WarTools.create`.

Docs: https://jmmana.github.io/WarToolsAI/ · License MIT.
