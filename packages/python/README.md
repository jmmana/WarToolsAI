# `warlockcode-wartools-ai`

Modular, Default-Off tool runtime and MCP server for Python >= 3.10.

## Installation

```bash
pip install warlockcode-wartools-ai
```

## Quick Start (Default-Off)

```python
from warlockcode_wartools_ai import WarTools, JsonFileKvStore, SecurityConfig

kit = WarTools.create(
    preset="none",
    enable=["time.now", "kv.*"],
    security=SecurityConfig(fs_root="./workspace", http_allow_domains=["api.github.com"]),
    store=JsonFileKvStore("./.wartools-store.json"),
)

envelope = kit.execute("time.now", {"timezone": "America/Bogota"})
```

<!-- mcp-name: io.github.jmmana/wartoolsai -->
