<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-dark.svg">
    <img alt="WarToolsAI" src="./docs/assets/logo-light.svg" width="520">
  </picture>

### Dale herramientas a tu agente de IA, pero solo las que tú actives.

Runtime de herramientas y servidor MCP con SDKs idénticos para TypeScript, Python y .NET. 63 herramientas deterministas, todas **apagadas** hasta que las actives.

<!-- Botones, tarjetas de descargas y secciones del final: se dibujan cada hora con .github/workflows/showcase.yml, según https://github.com/jmmana/.github/blob/main/STANDARD.md -->
<a href="https://registry.modelcontextprotocol.io/v0.1/servers?search=wartoolsai"><img alt="MCP Registry" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/button-mcp-registry-es.svg" height="36"></a>
<a href="https://github.com/jmmana/WarToolsAI/pkgs/container/wartools-ai"><img alt="Imagen Docker" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/button-docker-image-es.svg" height="36"></a>
<a href="https://jmmana.github.io/WarToolsAI/es/"><img alt="Documentación" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/button-docs-es.svg" height="36"></a>

<a href="#descargas"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/total-dark-es.svg"><img alt="Descargas totales en PyPI, npm y NuGet" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/total-light-es.svg"></picture></a>

<a href="https://pepy.tech/projects/warlockcode-wartools-ai"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/pypi-dark-es.svg"><img alt="Descargas de PyPI" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/pypi-light-es.svg"></picture></a>
<a href="https://npm-stat.com/charts.html?package=@warlockcode/wartools-ai&amp;from=2026-12-04"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/npm-dark-es.svg"><img alt="Descargas de npm" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/npm-light-es.svg"></picture></a>
<a href="https://www.nuget.org/packages/WarlockCode.WarToolsAI"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/nuget-dark-es.svg"><img alt="Descargas de NuGet" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/nuget-light-es.svg"></picture></a>

[![CI Node](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-node.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-node.yml)
[![CI Python](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-python.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-python.yml)
[![CI .NET](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-dotnet.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-dotnet.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-green.svg)](./LICENSE)

[English](./README.md) · **Español**

</div>

**Runtime modular Default-Off, servidor MCP (Model Context Protocol) y SDKs multi-lenguaje para agentes de IA.**

WarToolsAI resuelve la saturación de contexto (*schema bloat*) y la exposición accidental de herramientas mediante una arquitectura **Default-Off**: ninguna herramienta está activa ni se envía al modelo hasta ser habilitada explícitamente por selector (`time.now`, `kv.*` o preset).

---

## Empieza en 1 minuto

No hay que clonar nada. El servidor MCP corre directo desde npm con el preset `minimal` (9 herramientas: hora, una memoria clave-valor pequeña y el catálogo); todo lo demás queda apagado.

[![Add to Cursor](https://img.shields.io/badge/Add%20to-Cursor-000000?style=for-the-badge&logo=cursor&logoColor=white)](https://cursor.com/en/install-mcp?name=wartools&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB3YXJsb2NrY29kZS93YXJ0b29scy1haSIsIi0tcHJlc2V0IiwibWluaW1hbCJdfQ==) [![Install in VS Code](https://img.shields.io/badge/Install%20in-VS%20Code-007ACC?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522wartools%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522%2540warlockcode%252Fwartools-ai%2522%252C%2522--preset%2522%252C%2522minimal%2522%255D%257D)

| Cliente | Haz esto |
| :--- | :--- |
| **Claude Code** | `claude mcp add wartools -- npx -y @warlockcode/wartools-ai --preset minimal` |
| **Claude Desktop** | Añade a `claude_desktop_config.json`: `{"mcpServers": {"wartools": {"command": "npx", "args": ["-y", "@warlockcode/wartools-ai", "--preset", "minimal"]}}}` |
| **Cursor / VS Code** | Usa los botones de arriba |
| **Python (`uvx`)** | `uvx --from warlockcode-wartools-ai wartools-ai --preset minimal` |

Activa más herramientas cuando las necesites: `--preset research`, o `--enable "time.*,fs.read_file" --fs-root ./workspace`. Luego prueba esto en tu cliente:

| Pega esto | Qué pasa |
| :--- | :--- |
| "¿Qué hora es en Tokio?" | Llama a `time.now` |
| "Recuerda que mi día de despliegue es el viernes." | Lo guarda con `kv.set`; pregúntalo después y `kv.get` lo devuelve |
| "¿Qué herramientas tienes?" | `catalog.search` lista solo las activadas |
| "Lee el archivo notas.txt" | Rechazado con `TOOL_DISABLED`: `fs.read_file` está apagada hasta que la actives |

## Pruébalo antes de instalar

[![WarToolsAI MCP server](https://glama.ai/mcp/servers/jmmana/WarToolsAI/badges/score.svg)](https://glama.ai/mcp/servers/jmmana/WarToolsAI)

El servidor está listado en [Glama](https://glama.ai/mcp/servers/jmmana/WarToolsAI). Ahí puedes ver sus herramientas y su puntuación de calidad, y probarlo en línea con el [MCP Inspector](https://glama.ai/mcp/inspector).

[![WarToolsAI on mcprush](https://mcprush.com/badge/wartoolsai-mcp/card.svg)](https://mcprush.com/to/wartoolsai-mcp?ref=badge)

También listado en [mcprush](https://mcprush.com/jmmana/wartoolsai-mcp), con su nota de seguridad.


## Úsalo con LangChain y LlamaIndex

```bash
pip install langchain-wartools          # objetos BaseTool de LangChain
pip install llama-index-tools-wartools  # objetos FunctionTool de LlamaIndex
```

```python
from warlockcode_wartools_ai import WarTools
from langchain_wartools import get_wartools_tools

tools = get_wartools_tools(WarTools.create(preset="minimal"))  # solo las 9 tools que habilitaste
```

## Instalación

La misma versión en los tres registros:

| Registro | Paquete | Instalar | Versión |
| :--- | :--- | :--- | :-: |
| **npm** | [`@warlockcode/wartools-ai`](https://www.npmjs.com/package/@warlockcode/wartools-ai) | `npm i @warlockcode/wartools-ai` | ![npm](https://img.shields.io/npm/v/@warlockcode/wartools-ai?label=) |
| **PyPI** | [`warlockcode-wartools-ai`](https://pypi.org/project/warlockcode-wartools-ai/) | `pip install warlockcode-wartools-ai` | ![PyPI](https://img.shields.io/pypi/v/warlockcode-wartools-ai?label=) |
| **NuGet** | [`WarlockCode.WarToolsAI`](https://www.nuget.org/packages/WarlockCode.WarToolsAI) | `dotnet add package WarlockCode.WarToolsAI` | ![NuGet](https://img.shields.io/nuget/v/WarlockCode.WarToolsAI?label=) |


<!-- catalog:start -->
## Catálogo de herramientas y estado

**63 herramientas entregadas**, idénticas en TypeScript, Python y .NET. 0 más planeada(s).

| | Significado |
| :-: | :--- |
| ✅ | Entregada y cubierta por los tests de contrato compartidos |
| 🟡 | Implementada, en revisión (pull request abierto) |
| ⏳ | Planeada, con issue |
| 💡 | Idea, solo diseño |

### Herramientas entregadas

| | Herramienta | Dominio | Prioridad |
| :-: | :--- | :--- | :-: |
| ✅ | `time.now` | time | P0 |
| ✅ | `time.diff` | time | P0 |
| ✅ | `time.add` | time | P0 |
| ✅ | `time.convert_tz` | time | P0 |
| ✅ | `time.business_days` | time | P2 |
| ✅ | `time.cron_next` | time | P2 |
| ✅ | `kv.set` | kv | P0 |
| ✅ | `kv.get` | kv | P0 |
| ✅ | `kv.delete` | kv | P0 |
| ✅ | `kv.list` | kv | P0 |
| ✅ | `scratchpad.set_plan` | scratchpad | P0 |
| ✅ | `scratchpad.update_step` | scratchpad | P0 |
| ✅ | `scratchpad.add_note` | scratchpad | P0 |
| ✅ | `scratchpad.get_workspace` | scratchpad | P0 |
| ✅ | `web.fetch_markdown` | web | P1 |
| ✅ | `web.fetch_json` | web | P1 |
| ✅ | `web.extract_links` | web | P1 |
| ✅ | `web.extract_metadata` | web | P1 |
| ✅ | `json.query` | json | P1 |
| ✅ | `json.repair` | json | P1 |
| ✅ | `json.validate` | json | P1 |
| ✅ | `json.diff` | json | P1 |
| ✅ | `text.chunk` | text | P1 |
| ✅ | `text.regex_extract` | text | P1 |
| ✅ | `text.count_tokens_approx` | text | P1 |
| ✅ | `text.diff` | text | P1 |
| ✅ | `text.apply_patch` | text | P1 |
| ✅ | `text.rerank_chunks` | text | P1 |
| ✅ | `text.detect_language` | text | P3 |
| ✅ | `text.summarize_extractive` | text | P2 |
| ✅ | `logs.cluster_templates` | logs | P3 |
| ✅ | `agent.detect_loop` | agent | P2 |
| ✅ | `doc.detect_type` | doc | P2 |
| ✅ | `math.eval` | math | P2 |
| ✅ | `math.stats` | math | P2 |
| ✅ | `math.convert_unit` | math | P2 |
| ✅ | `csv.parse` | csv | P2 |
| ✅ | `csv.summarize` | csv | P2 |
| ✅ | `csv.filter_aggregate` | csv | P2 |
| ✅ | `fs.list_dir` | fs | P2 |
| ✅ | `fs.read_file` | fs | P2 |
| ✅ | `fs.write_file` | fs | P2 |
| ✅ | `fs.search_text` | fs | P2 |
| ✅ | `kv.search` | kv | P2 |
| ✅ | `kv.incr` | kv | P2 |
| ✅ | `text.redact_pii` | text | P2 |
| ✅ | `text.template_render` | text | P2 |
| ✅ | `json.flatten` | json | P2 |
| ✅ | `crypto.hash` | crypto | P3 |
| ✅ | `crypto.uuid` | crypto | P3 |
| ✅ | `encoding.base64` | encoding | P3 |
| ✅ | `encoding.jwt_inspect` | encoding | P3 |
| ✅ | `security.scan_prompt_injection` | security | P3 |
| ✅ | `security.url_inspect` | security | P3 |
| ✅ | `security.redact_secrets` | security | P1 |
| ✅ | `security.restore_secrets` | security | P1 |
| ✅ | `security.vault_clear` | security | P1 |
| ✅ | `validate.batch_rules` | validate | P3 |
| ✅ | `state.checkpoint` | state | P3 |
| ✅ | `catalog.search` | catalog | P4 |
| ✅ | `doc.extract_tables` | doc | P4 |
| ✅ | `doc.to_markdown_report` | doc | P4 |
| ✅ | `trace.log_event` | trace | P4 |

### Herramientas planeadas

| | Herramienta | Dominio | Seguimiento |
| :-: | :--- | :--- | :--- |
| | _Nada pendiente_ | | |

### Runtime y almacenamiento

| | Función | Seguimiento |
| :-: | :--- | :--- |
| ✅ | Puerta de aprobación (`requiresApproval`) | [#68](https://github.com/jmmana/WarToolsAI/issues/68) |
| ✅ | Límite de presupuesto por sesión | [#66](https://github.com/jmmana/WarToolsAI/issues/66) |
| ✅ | Reintentos con backoff e idempotencia | [#67](https://github.com/jmmana/WarToolsAI/issues/67) |
| ✅ | `SqliteKvStore` (TTL, namespaces, FTS5) | [#65](https://github.com/jmmana/WarToolsAI/issues/65) |
| 💡 | `wartools-ml` (modelos ONNX, paquete aparte) | [#69](https://github.com/jmmana/WarToolsAI/issues/69) |

Los esquemas completos están en [`spec/registry-manifest.json`](./spec/registry-manifest.json), la única fuente de verdad.
<!-- catalog:end -->

## Arquitectura Entregada (`wartools-dod-v1`)

| Capa | Ubicación | Responsabilidad |
| :--- | :--- | :--- |
| **Manifiesto Canónico** | `spec/registry-manifest.json` | Única fuente de verdad para las 50 herramientas (`#01`–`#50`), 17 dominios, 5 presets y esquemas JSON. |
| **Contratos Compartidos** | `spec/contracts/*.json` | 17 suites de contratos validando ruta feliz, `TOOL_DISABLED`, `INVALID_INPUT`, truncado, SSRF, symlinks y persistencia. |
| **SDK Node.js / TS + MCP** | `packages/node` (`@warlockcode/wartools-ai`) | Paquete ESM + CJS + `.d.ts`, `JsonFileKvStore`, `FileTraceSink` y servidor MCP (`stdio` + `HTTP SSE`). |
| **SDK Python + MCP** | `packages/python` (`warlockcode-wartools-ai`) | Paquete Python `>= 3.10` (`py.typed`, modelos Pydantic v2), stores persistentes y servidor MCP `stdio`. |
| **SDK .NET** | `packages/dotnet` (`WarlockCode.WarToolsAI`) | Librería C# (`net8.0`, `net9.0`, `netstandard2.0`) y suite de contratos xUnit. |
| **Workbench Interactivo** | `apps/workbench/` | Interfaz web en puerto `3000` para explorar el catálogo, probar herramientas y exportar configuraciones. |
| **Paridad y CI** | `scripts/sync-manifest.py` + `.github/workflows/` | Validación automática de paridad entre manifiesto, contratos y los 3 lenguajes. |

---

## Comandos de Verificación Local

```bash
npm run sync:check    # Verifica paridad de 50 herramientas y 17 contratos entre Node, Python y .NET
npm run build:node    # Compila packages/node (ESM, CJS y .d.ts)
npm run test:node     # Ejecuta los 17 contratos, prueba CJS, MCP stdio y MCP HTTP SSE
npm run test:python   # Ejecuta los 17 contratos y MCP stdio en Python
npm run lint          # Ejecuta ESLint + verificación estricta de TypeScript
```

> Nota sobre .NET: el SDK `dotnet` no está preinstalado en el contenedor de AI Studio, por lo que la solución C# (`packages/dotnet`) y sus pruebas xUnit están incluidas y cubiertas por `scripts/sync-manifest.py`, listas para compilar y ejecutarse en GitHub Actions mediante `.github/workflows/ci-dotnet.yml`.

Consulta [`IMPLEMENTATION_HANDOFF.md`](./docs/internal/IMPLEMENTATION_HANDOFF.md) para el detalle completo del estado de cada issue (`#1`–`#50`) y el checklist para publicar en GitHub.

## Descargas

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/chart-dark-es.svg"><img alt="Descargas por día" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/chart-light-es.svg"></picture>

</div>

## Autor

<div align="center">

<a href="https://www.linkedin.com/in/jmmana/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/author-dark-es.svg"><img alt="Hecho por Juan Manuel Castillo Pinto" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/author-light-es.svg"></picture></a>

<a href="https://www.linkedin.com/in/jmmana/"><img alt="LinkedIn" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/linkedin-es.svg" height="36"></a>
<a href="https://wa.me/573502732433?text=Hola%20Juan%2C%20vi%20WarToolsAI%20en%20GitHub"><img alt="WhatsApp" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/whatsapp-es.svg" height="36"></a>
<a href="https://t.me/WarlockJuan"><img alt="Telegram" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/telegram-es.svg" height="36"></a>
<a href="mailto:jmmana@gmail.com"><img alt="jmmana@gmail.com" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/email-es.svg" height="36"></a>
<a href="https://warlockcode.com"><img alt="warlockcode.com" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/website-es.svg" height="36"></a>

</div>
