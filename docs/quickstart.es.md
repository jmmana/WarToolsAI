# Empezar

## Servidor MCP (un minuto)

```bash
npx -y @warlockcode/wartools-ai --preset minimal
```

Claude Code:

```bash
claude mcp add wartools -- npx -y @warlockcode/wartools-ai --preset minimal
```

Claude Desktop o cualquier cliente MCP (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "wartools": {
      "command": "npx",
      "args": ["-y", "@warlockcode/wartools-ai", "--enable", "time.now,kv.*"]
    }
  }
}
```

Flags útiles: `--preset <nombre>`, `--enable a,b.*`, `--fs-root <dir>`, `--allow-domains a.com`, `--store-file <ruta>`, `--trace-file <ruta>`, `--config <archivo.json>`, `--transport stdio|sse`, `--port`, `--host`. SSE escucha en `127.0.0.1` por defecto.

## SDK

| Lenguaje | Instalación |
| :--- | :--- |
| Node / TypeScript | `npm i @warlockcode/wartools-ai` |
| Python (>= 3.10) | `pip install warlockcode-wartools-ai` |
| .NET | `dotnet add package WarlockCode.WarToolsAI` |

```ts
import { WarTools } from '@warlockcode/wartools-ai';
const kit = WarTools.create({ preset: 'none', enable: ['time.now'] });
const res = await kit.execute('time.now', { timezone: 'America/Bogota' });
```

Detalle por lenguaje: [Node](guide-node.md), [Python](guide-python.md), [.NET](guide-dotnet.md). Toda llamada devuelve el mismo [envelope](envelope.md).
