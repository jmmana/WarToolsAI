# Python

Requiere Python >= 3.10.

```bash
pip install warlockcode-wartools-ai
```

```python
from warlockcode_wartools_ai import WarTools, JsonFileKvStore, SecurityConfig

kit = WarTools.create(
    preset="none",
    enable=["time.now", "kv.*"],
    security=SecurityConfig(fs_root="./workspace", http_allow_domains=["api.github.com"]),
    store=JsonFileKvStore("./.wartools-store.json"),
)

res = kit.execute("time.now", {"timezone": "America/Bogota"})
```

- `kit.execute(nombre, entrada)` es síncrono y devuelve el [envelope](envelope.md) como dict.
- Opciones de runtime: `WarTools.create(runtime={"approval": {...}, "budget": {...}, "retry": {...}, "idempotency": {...}})`; `kit.approve(id)` / `kit.deny(id)`, `kit.budget_usage()`. Ver [approval gate](approval-gate.md) y [budget guard](budget-guard.md).
- El paquete instala el comando `wartools-ai` (MCP por stdio).
