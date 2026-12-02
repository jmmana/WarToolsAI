<div align="center">

<img src="docs/assets/wartoolsai-banner.svg" width="100%" alt="WarToolsAI by WarlockCode">

[![License: MIT](https://img.shields.io/badge/License-MIT-37a78d)](LICENSE)
[![Stage: initial development](https://img.shields.io/badge/Stage-Initial%20development-5d71bf)](docs/roadmap.md)
[![GitHub issues](https://img.shields.io/github/issues/jmmana/WarToolsAI)](https://github.com/jmmana/WarToolsAI/issues)

**Modular tools for AI agents, with explicit opt-in.**

[English](README.md) · [Español](README.es.md) · [Roadmap](docs/roadmap.md) · [Architecture](docs/architecture.md) · [Contribute](CONTRIBUTING.md)

</div>

## Why WarToolsAI?

An agent that needs the current time and session memory can work with a handful of tool definitions. WarToolsAI is designed to let the host expose only those definitions, load implementations on demand, and receive structured results it can handle consistently. The same tool contract is intended for direct SDK calls and MCP clients.

> [!NOTE]
> This repository contains the technical design and the 50-tool backlog. The SDKs, MCP server and packages are planned. The examples below describe the intended interfaces.

## Choose your integration

| Registry | Planned package | Target runtime |
| --- | --- | --- |
| NuGet | `WarlockCode.WarToolsAI` | .NET 8, .NET 9, .NET Standard 2.0 |
| PyPI | `warlockcode-wartools-ai` | Python 3.10+ |
| npm | `@warlockcode/wartools-ai` | Node.js 18+, ESM and CommonJS |

Use the SDK to call tools from application code and export the active definitions to a model integration. Use MCP to expose the same tools to a compatible client. The planned transports are local `stdio` and HTTP SSE.

## Select tools explicitly

The registry starts with zero active tools. Configuration can come from the CLI, environment, a JSON file, or SDK code. Select exact names such as `time.now`, domains such as `kv.*`, or an opt-in [preset](docs/presets.md).

```json
{
  "defaultState": "off",
  "enable": ["time.now", "kv.get", "kv.set"],
  "security": { "maxOutputChars": 16000, "timeoutMs": 10000 }
}
```

### Planned TypeScript SDK

```ts
import { WarTools } from "@warlockcode/wartools-ai";

const tools = WarTools.create({ enable: ["time.now"] });
const definitions = tools.getToolDefinitions();
const result = await tools.execute("time.now", { timezone: "America/Bogota" });
```

Responses carry `ok`, `tool`, `data`, `error` and `meta`. The common envelope lets callers handle disabled tools and invalid input consistently across languages. See the [technical specification](WarToolsAI.md#6-convención-de-respuesta-estándar-de-todas-las-herramientas) for examples.

## What the toolkit will cover

| Priority | Capabilities | Examples |
| --- | --- | --- |
| P0 | Clock, session storage and scratchpad | `time.now`, `kv.set`, `scratchpad.set_plan` |
| P1 | Web content, JSON and text | `web.fetch_markdown`, `json.validate`, `text.chunk` |
| P2 | Arithmetic, CSV and sandboxed files | `math.eval`, `csv.summarize`, `fs.read_file` |
| P3 | Integrity, validation and defensive inspection | `crypto.hash`, `validate.batch_rules`, `security.url_inspect` |
| P4 | Discovery, reporting and tracing | `catalog.search`, `doc.to_markdown_report`, `trace.log_event` |

The [roadmap](docs/roadmap.md) links all 50 issues to their input and output contracts. The first milestone covers time, key-value state and scratchpad operations.

## Architecture and security

The design separates activation policy, registry, handlers and transports. A host exposes only active tool descriptors, then the runtime validates inputs and loads the corresponding module on demand. The [security model](docs/security-model.md) defines network allowlists, filesystem boundaries, session isolation and execution limits.

## Contributing

Start with a [roadmap issue](docs/roadmap.md) and the [contribution guide](CONTRIBUTING.md). The [security policy](SECURITY.md) describes private vulnerability reporting.

WarToolsAI is a WarlockCode project released under the [MIT License](LICENSE).
