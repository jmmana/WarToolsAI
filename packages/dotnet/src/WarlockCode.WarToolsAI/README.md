# `WarlockCode.WarToolsAI`

Modular, Default-Off tool runtime and MCP server for .NET (`net8.0`, `net9.0`, `netstandard2.0`).

## Quick Start (Default-Off)

```csharp
using WarlockCode.WarToolsAI;

var kit = WarTools.Create(new WarToolsOptions
{
    Preset = "none",
    Enable = new[] { "time.now", "kv.*" },
    Store = new JsonFileKvStore("./.wartools-store.json")
});

var envelope = await kit.ExecuteAsync("time.now", new { timezone = "America/Bogota" });
```
