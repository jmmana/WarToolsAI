<div align="center">
  <img src="./docs/assets/wartoolsai-banner.svg" alt="WarToolsAI — Runtime Modular Default-Off para Agentes AI" width="100%" />
</div>

# WarToolsAI

[![PyPI downloads](https://img.shields.io/pepy/dt/warlockcode-wartools-ai?style=for-the-badge&logo=pypi&logoColor=white&label=PyPI%20downloads&color=10B981)](https://pepy.tech/projects/warlockcode-wartools-ai)
[![npm downloads per month](https://img.shields.io/npm/dm/@warlockcode/wartools-ai?style=for-the-badge&logo=npm&logoColor=white&label=npm%20downloads&color=CB3837)](https://www.npmjs.com/package/@warlockcode/wartools-ai)
[![NuGet downloads](https://img.shields.io/nuget/dt/WarlockCode.WarToolsAI?style=for-the-badge&logo=nuget&logoColor=white&label=NuGet%20downloads&color=004880)](https://www.nuget.org/packages/WarlockCode.WarToolsAI)

[![CI Node](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-node.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-node.yml)
[![CI Python](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-python.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-python.yml)
[![CI .NET](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-dotnet.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-dotnet.yml)

**Runtime modular Default-Off, servidor MCP (Model Context Protocol) y SDKs multi-lenguaje para agentes de IA.**

WarToolsAI resuelve la saturación de contexto (*schema bloat*) y la exposición accidental de herramientas mediante una arquitectura **Default-Off**: ninguna herramienta está activa ni se envía al modelo hasta ser habilitada explícitamente por selector (`time.now`, `kv.*` o preset).

---

## Arquitectura Entregada (`wartools-dod-v1`)

| Capa | Ubicación | Responsabilidad |
| :--- | :--- | :--- |
| **Manifiesto Canónico** | `spec/registry-manifest.json` | Única fuente de verdad para las 50 herramientas (`#01`–`#50`), 17 dominios, 5 presets y esquemas JSON. |
| **Contratos Compartidos** | `spec/contracts/*.json` | 17 suites de contratos validando ruta feliz, `TOOL_DISABLED`, `INVALID_INPUT`, truncado, SSRF, symlinks y persistencia. |
| **SDK Node.js / TS + MCP** | `packages/node` (`@warlockcode/wartools-ai`) | Paquete ESM + CJS + `.d.ts`, `JsonFileKvStore`, `FileTraceSink` y servidor MCP (`stdio` + `HTTP SSE`). |
| **SDK Python + MCP** | `packages/python` (`warlockcode-wartools-ai`) | Paquete Python `>= 3.10` (`py.typed`, modelos Pydantic v2), stores persistentes y servidor MCP `stdio`. |
| **SDK .NET** | `packages/dotnet` (`WarlockCode.WarToolsAI`) | Librería C# (`net8.0`, `net9.0`, `netstandard2.0`) y suite de contratos xUnit. |
| **Workbench Interactivo** | `src/` + `server.ts` | Interfaz web en puerto `3000` para explorar el catálogo, probar herramientas y exportar configuraciones. |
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

Consulta [`IMPLEMENTATION_HANDOFF.md`](./IMPLEMENTATION_HANDOFF.md) para el detalle completo del estado de cada issue (`#1`–`#50`) y el checklist para publicar en GitHub.
