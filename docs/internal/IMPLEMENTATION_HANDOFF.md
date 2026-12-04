# Implementation Handoff (`jmmana/WarToolsAI`)

Este documento resume exactamente qué fue implementado, verificado localmente y qué pasos quedan al descargar el proyecto para subirlo a GitHub.

## 1. Entregables Implementados (`wartools-dod-v1`)

1. **Fuente única de verdad (`spec/registry-manifest.json`)**:
   - Catálogo canónico con las 50 herramientas (`#1`–`#50`), 17 dominios, 5 presets, `inputSchema` y `outputSchema`.
   - El frontend/servidor (`src/shared/catalog.ts`, `src/shared/presets.ts`), Node (`packages/node`), Python (`packages/python`) y .NET (`packages/dotnet`) consumen este manifiesto.
2. **Contratos compartidos (`spec/contracts/*.json`)**:
   - 17 archivos (`time.json`, `kv.json`, `scratchpad.json`, `web.json`, `json.json`, `text.json`, `math.json`, `csv.json`, `fs.json`, `crypto.json`, `encoding.json`, `security.json`, `validate.json`, `state.json`, `catalog.json`, `doc.json`, `trace.json`).
   - Cubren ruta feliz, `TOOL_DISABLED`, errores de validación (`error.code`), límite `maxOutputChars` (`meta.truncated`), persistencia KV con `ttlSeconds` entre reinicios, aislamiento por `sessionId`, escape por symlink (`SANDBOX_PATH_DENIED`), servidor HTTP local para `web.*` (`DOMAIN_NOT_ALLOWED`, `PRIVATE_NETWORK_BLOCKED`, `TIMEOUT`) y exportación de `trace.log_event`.
3. **Paquete Node.js (`packages/node` — `@warlockcode/wartools-ai`)**:
   - Compila a ESM (`dist/esm`), CJS (`dist/cjs`) y tipos (`dist/types`).
   - Incluye `MemoryKvStore`, `JsonFileKvStore`, `MemoryTraceSink`, `FileTraceSink`, servidor MCP `stdio` y `HTTP SSE` (`src/cli.ts`, `src/mcp.ts`).
   - `server/wartoolsEngine.ts` delega directamente al runtime de `packages/node/src` sin duplicar implementaciones.
4. **Paquete Python (`packages/python` — `warlockcode-wartools-ai`)**:
   - Compatible con Python `>= 3.10`, incluye `py.typed`, modelos Pydantic v2 (con fallback estándar si `pydantic` no está instalado localmente), tiendas persistentes y CLI MCP `stdio`.
5. **Paquete .NET (`packages/dotnet` — `WarlockCode.WarToolsAI`)**:
   - Solución `.slnx` multi-target (`net8.0;net9.0;netstandard2.0`) con las 50 herramientas, `IKvStore`, `JsonFileKvStore`, `ITraceSink`, `FileTraceSink` y suite `ContractTests.cs` en xUnit.
6. **Automatización y CI**:
   - `scripts/sync-manifest.py` verifica paridad 50/50 entre manifiesto, 17 contratos y los 3 SDKs.
   - Workflows en `.github/workflows/`: `ci-node.yml`, `ci-python.yml`, `ci-dotnet.yml`, `release-publish.yml`.

## 2. Qué se pudo verificar aquí vs. qué requiere tu entorno/CI

- **Verificado al 100% en este contenedor:**
  - `npm run sync:check` -> OK (50 herramientas, 17 contratos, paridad Node/Python/.NET).
  - `npm run build:node` y `npm run test:node` -> OK (20/20 suites pasando: 17 contratos, CJS, MCP `stdio`, MCP `HTTP SSE`).
  - `npm run test:python` -> OK (17 contratos y MCP `stdio` pasando).
  - `npm run lint` y `npm run build` -> Verificados antes de finalizar.
- **No ejecutable dentro del contenedor (sin .NET SDK ni credenciales GitHub):**
  - Compilación y ejecución de `packages/dotnet` (`dotnet` no está instalado en este contenedor Linux). Se validará en GitHub Actions mediante `.github/workflows/ci-dotnet.yml`.
  - Push al repositorio GitHub, apertura de PR y cierre de los Issues `#1`–`#50` (requiere ejecutar `git` con tus credenciales).

## 3. Checklist al bajar el proyecto

```bash
python3 scripts/sync-manifest.py
npm ci && npm run build:node && npm run test:node && npm run lint
python3 -m unittest discover -s packages/python/tests -v
dotnet test packages/dotnet/WarToolsAI.slnx -c Release
```
