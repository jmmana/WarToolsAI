<div align="center">

<img src="docs/assets/wartoolsai-banner.svg" width="100%" alt="WarToolsAI by WarlockCode">

[![License: MIT](https://img.shields.io/badge/License-MIT-37a78d)](LICENSE)
[![Stage: initial development](https://img.shields.io/badge/Stage-Initial%20development-5d71bf)](docs/roadmap.md)
[![GitHub issues](https://img.shields.io/github/issues/jmmana/WarToolsAI)](https://github.com/jmmana/WarToolsAI/issues)

**Herramientas modulares para agentes de IA, con activación explícita.**

[English](README.md) · [Español](README.es.md) · [Hoja de ruta](docs/roadmap.md) · [Arquitectura](docs/architecture.md) · [Contribuir](CONTRIBUTING.md)

</div>

## Por qué WarToolsAI

Un agente que necesita la hora actual y memoria de sesión puede trabajar con unas pocas definiciones. WarToolsAI está diseñado para que el integrador exponga solo esas herramientas, cargue las implementaciones bajo demanda y reciba resultados estructurados. El SDK y los clientes MCP compartirán el mismo contrato por herramienta.

> [!NOTE]
> El repositorio contiene el diseño técnico y las 50 funcionalidades planificadas. Los SDK, el servidor MCP y los paquetes están pendientes de implementación. Los ejemplos ilustran las interfaces previstas.

## Formas de integración

| Registro | Paquete previsto | Entorno objetivo |
| --- | --- | --- |
| NuGet | `WarlockCode.WarToolsAI` | .NET 8, .NET 9, .NET Standard 2.0 |
| PyPI | `warlockcode-wartools-ai` | Python 3.10+ |
| npm | `@warlockcode/wartools-ai` | Node.js 18+, ESM y CommonJS |

El SDK permitirá invocar las herramientas desde el código y exportar al modelo las definiciones activas. El servidor MCP expondrá esas mismas herramientas a clientes compatibles mediante `stdio` local o HTTP SSE.

## Activación explícita

El registro inicia con cero herramientas activas. La configuración podrá venir de la CLI, del entorno, de un archivo JSON o del SDK. Se admitirán selectores exactos como `time.now`, dominios como `kv.*` y [presets](docs/presets.md) opcionales.

```json
{
  "defaultState": "off",
  "enable": ["time.now", "kv.get", "kv.set"],
  "security": { "maxOutputChars": 16000, "timeoutMs": 10000 }
}
```

### Ejemplo previsto para el SDK de TypeScript

```ts
import { WarTools } from "@warlockcode/wartools-ai";

const tools = WarTools.create({ enable: ["time.now"] });
const definitions = tools.getToolDefinitions();
const result = await tools.execute("time.now", { timezone: "America/Bogota" });
```

Las respuestas incluyen `ok`, `tool`, `data`, `error` y `meta`. El contrato común permite manejar errores como una herramienta desactivada o una entrada inválida de la misma forma en los tres SDK. Los ejemplos completos están en la [especificación técnica](WarToolsAI.md).

## Catálogo por prioridad

| Prioridad | Capacidades | Ejemplos |
| --- | --- | --- |
| P0 | Reloj, memoria clave-valor y cuaderno de trabajo | `time.now`, `kv.set`, `scratchpad.set_plan` |
| P1 | Contenido web, JSON y texto | `web.fetch_markdown`, `json.validate`, `text.chunk` |
| P2 | Aritmética, CSV y archivos en sandbox | `math.eval`, `csv.summarize`, `fs.read_file` |
| P3 | Integridad, validación e inspección defensiva | `crypto.hash`, `validate.batch_rules`, `security.url_inspect` |
| P4 | Descubrimiento, informes y trazas | `catalog.search`, `doc.to_markdown_report`, `trace.log_event` |

La [hoja de ruta](docs/roadmap.md) enlaza los 50 issues con sus contratos. El primer hito cubre tiempo, estado clave-valor y cuaderno de trabajo.

## Arquitectura y seguridad

El diseño separa la política de activación, el registro de metadatos, la ejecución y los transportes. El anfitrión expone las definiciones activas. El runtime valida las entradas y carga el módulo correspondiente bajo demanda. El [modelo de seguridad](docs/security-model.md) define los límites de red y archivos, el aislamiento por sesión y los límites de ejecución.

## Contribuir

Elige un [issue de la hoja de ruta](docs/roadmap.md) y consulta la [guía de contribución](CONTRIBUTING.md). La [política de seguridad](SECURITY.md) explica cómo reportar vulnerabilidades de forma privada.

WarToolsAI es un proyecto de WarlockCode bajo la [licencia MIT](LICENSE).
