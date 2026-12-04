# .NET

Apunta a net8.0, net9.0 y netstandard2.0.

```bash
dotnet add package WarlockCode.WarToolsAI
```

```csharp
using WarlockCode.WarToolsAI;

var kit = WarTools.Create(new WarToolsOptions
{
    Preset = "none",
    Enable = new[] { "time.now", "kv.*" },
    Store = new JsonFileKvStore("./.wartools-store.json")
});

var res = await kit.ExecuteAsync("time.now", new { timezone = "America/Bogota" });
```

- `ExecuteAsync(nombre, entrada)` devuelve un `WarToolEnvelope` (ver [envelope](envelope.md)).
- Opciones de runtime: `Runtime = new RuntimeOptions { Approval = ..., Budget = ..., Retry = ..., Idempotency = ... }`; `kit.Approve(id)`, `kit.BudgetUsage()`. Ver [approval gate](approval-gate.md) y [budget guard](budget-guard.md).
- El paquete .NET es solo SDK; el servidor MCP viene en los paquetes Node y Python.
