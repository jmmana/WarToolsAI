<div align="center">

<img src="docs/assets/wartoolsai-banner.svg" width="100%" alt="WarToolsAI by WarlockCode — Runtime modular Default-Off para agentes de IA">

<br/>

[![License: MIT](https://img.shields.io/badge/License-MIT-37a78d?style=flat-square)](LICENSE)
[![Tools: 50/50 en Node/TS](https://img.shields.io/badge/Workbench%20Node%2FTS-50%2F50%20Tools-37a78d?style=flat-square)](docs/roadmap.md)
[![Runtime: Node.js 22 + TypeScript](https://img.shields.io/badge/Runtime-Node.js%2022%20%2B%20TypeScript-5d71bf?style=flat-square)](WarToolsAI.md)
[![Política: Default-Off](https://img.shields.io/badge/Seguridad-Zero--By--Default-1e293b?style=flat-square)](docs/security-model.md)
[![GitHub issues](https://img.shields.io/github/issues/jmmana/WarToolsAI?style=flat-square&color=5d71bf)](https://github.com/jmmana/WarToolsAI/issues)

**Runtime modular y especificación de 50 herramientas para agentes de IA con política Default-Off.**  
Cero esquemas innecesarios en el prompt. Sobres JSON deterministas. Ejecución aislada por diseño.

[English](README.md) · [Español](README.es.md) · [Arquitectura](docs/architecture.md) · [Hoja de ruta (50 Issues)](docs/roadmap.md) · [Presets](docs/presets.md) · [Modelo de seguridad](docs/security-model.md) · [Notas de entrega](IMPLEMENTATION_HANDOFF.md)

</div>

---

## Por qué WarToolsAI

La mayoría de kits de herramientas y servidores MCP exponen decenas de definiciones al arrancar. Cargar 40 o 50 esquemas dentro de la ventana de contexto de un modelo reduce la precisión al elegir herramientas, consume tokens en cada turno y amplía la superficie de riesgo.

**WarToolsAI** resuelve este problema con una arquitectura **Zero-By-Default (`defaultState: "off"`)**:

- **Activación Explícita (Opt-In):** El registro inicia con **0 herramientas activas**. La aplicación anfitriona habilita únicamente lo que el agente necesita mediante preset (`agent-core`), comodín de dominio (`time.*`, `kv.*`) o nombre exacto (`time.now`).
- **Exposición Perezosa de Esquemas:** Solo las herramientas habilitadas se exportan mediante `getToolDefinitions()` o `/api/tools/definitions`, manteniendo el contexto limpio.
- **Sobres de Respuesta Deterministas:** Toda invocación —éxito, error de validación, herramienta desactivada o bloqueo de sandbox— devuelve exactamente `{ ok, tool, data, error, meta }` sin excepciones no controladas.
- **Seguridad por Diseño:** El acceso a archivos se restringe dentro de `./workspace`, las peticiones HTTP exigen allowlist de dominios y validación anti-SSRF/DNS, y las expresiones matemáticas usan un parser AST propio sin `eval`.

---

## Arquitectura General

```mermaid
flowchart LR
    Host["Anfitrión / Agente IA"] --> Policy["Política de Activación (Default-Off)"]
    Catalog["Catálogo de 50 Tools (P0–P4)"] --> Policy
    Policy --> Registry["Registro Activo"]
    Registry --> Defs["Exportar Esquemas Activos"]
    Registry --> Dispatch["Validación y Guardrails"]
    Dispatch --> Handler["Handler Determinista"]
    Handler --> Envelope["{ ok, tool, data, error, meta }"]
```

---

## Estado Actual de Implementación

| Entregable | Estado | Alcance y Notas |
| --- | --- | --- |
| **Especificación Técnica y Contratos** | Diseño Listo | Diseño de los 50 issues, presets y modelo de seguridad ([WarToolsAI.md](WarToolsAI.md)); faltan `spec/registry-manifest.json` y `spec/contracts/` |
| **Workbench Interactivo (Node.js / TS)** | **Prototipo Funcional (50 / 50)** | API Express + playground React en `server/wartoolsEngine.ts` (sesión en memoria + FS `./workspace`) |
| **Paquete npm independiente (`@warlockcode/wartools-ai`)** | Pendiente (`packages/node`) | Librería ESM/CJS + `.d.ts` desacoplada, `KvStore` enchufable, sink de trazas y tests de contrato |
| **Servidor MCP (`stdio` / HTTP SSE)** | Pendiente | `npx @warlockcode/wartools-ai --enable ...` exponiendo solo tools activas |
| **SDK Python (`warlockcode-wartools-ai`)** | Pendiente (`packages/python`) | Distribución en PyPI (`Python >= 3.10`, `py.typed`, Pydantic v2) pasando contratos |
| **SDK .NET (`WarlockCode.WarToolsAI`)** | Pendiente (`packages/dotnet`) | Distribución en NuGet (`net8.0`, `net9.0`, `netstandard2.0`) pasando contratos |
| **Suite de Contratos y CI** | Pendiente | `.github/workflows/ci-*.yml` y `scripts/sync-manifest.py` |

---

## Inicio Rápido

### 1. Ejecutar el Workbench Interactivo y la API

```bash
npm install
npm run dev
```

El servidor Express + Vite inicia en **`http://0.0.0.0:3000`** con cuatro módulos integrados:

1. **Catalog** — Explora las 50 herramientas (`P0`–`P4`), activa presets/dominios/herramientas individuales y mide el ahorro de tokens en tiempo real.
2. **Playground** — Ejecuta cualquier herramienta con entrada JSON, inspecciona el sobre `{ ok, tool, data, error, meta }` y observa el estado vivo de la sesión (`KV`, `Scratchpad`, `Checkpoints`, `Traces`).
3. **Configuration** — Configura límites de seguridad (`fsRoot`, `httpAllowDomains`, `maxOutputChars`, `timeoutMs`) y exporta `wartools.config.json`, variables CLI/env o snippets SDK.
4. **Documentation** — Consulta toda la documentación técnica y diagramas del repositorio directamente en la interfaz.

Comandos disponibles:

```bash
npm run build   # Compila el frontend de producción (Vite)
npm run lint    # Ejecuta ESLint + verificación estricta de tipos (tsc --noEmit)
npm start       # Sirve el build de producción con Express en el puerto 3000
```

### 2. Probar la Política Default-Off vía HTTP

Invocar una herramienta apagada con `preset: "none"` devuelve el error controlado `TOOL_DISABLED`:

```bash
curl -s -X POST http://localhost:3000/api/tools/execute \
  -H "Content-Type: application/json" \
  -d '{"tool":"time.now","input":{"timezone":"America/Bogota"},"config":{"preset":"none","enable":[]}}'
```

Al habilitarla explícitamente, ejecuta el handler y devuelve el sobre estándar:

```bash
curl -s -X POST http://localhost:3000/api/tools/execute \
  -H "Content-Type: application/json" \
  -d '{"tool":"time.now","input":{"timezone":"America/Bogota"},"config":{"preset":"none","enable":["time.now"]}}'
```

### Referencia de Endpoints HTTP

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/catalog` | Devuelve metadatos, contratos y esquemas de las 50 herramientas |
| `POST` | `/api/tools/definitions` | Exporta esquemas JSON únicamente para las herramientas activas bajo `config` |
| `POST` | `/api/tools/execute` | Valida política e input, ejecuta la herramienta y devuelve `WarToolEnvelope` |
| `GET` | `/api/session` | Inspecciona `kv`, `scratchpad`, `checkpoints` y `traces` de la sesión |
| `POST` | `/api/session/reset` | Limpia el estado en memoria de la sesión |
| `GET` | `/api/docs` / `/api/docs/:docId` | Lista y sirve los archivos Markdown del repositorio |

---

## Activación Explícita y Presets

Configura las capacidades activas mediante `wartools.config.json`, presets o selectores explícitos:

```json
{
  "defaultState": "off",
  "enable": ["time.now", "kv.get", "kv.set", "scratchpad.*"],
  "security": {
    "fsRoot": "./workspace",
    "httpAllowDomains": ["example.com", "api.github.com"],
    "maxOutputChars": 16000,
    "timeoutMs": 10000
  }
}
```

| Preset | Selectores Habilitados | Uso Recomendado |
| --- | --- | --- |
| `none` | *(ninguno — 0 tools)* | Estado por defecto. Activación manual estricta. |
| `minimal` | `time.now`, `kv.get`, `kv.set`, `scratchpad.add_note` | Asistentes ligeros que requieren reloj y notas rápidas. |
| `agent-core` | `time.*`, `scratchpad.*`, `kv.*` | Agentes autónomos multi-paso con plan de trabajo y memoria KV. |
| `research` | `time.now`, `web.*`, `text.chunk`, `scratchpad.*` | Consulta web con allowlist, segmentación y síntesis. |
| `data-ops` | `json.*`, `csv.*`, `text.*`, `math.*` | Transformación determinista de JSON/CSV y aritmética exacta. |

---

## Catálogo Completo de 50 Herramientas (`P0`–`P4`)

Las 50 herramientas de [docs/roadmap.md](docs/roadmap.md) están implementadas en `server/wartoolsEngine.ts` y registradas en `src/shared/catalog.ts`:

| Prioridad | Progreso | Dominios y Herramientas |
| --- | --- | --- |
| **P0 · Núcleo del Agente** | 12 / 12 | `time.now`, `time.diff`, `time.add`, `time.convert_tz` · `kv.set`, `kv.get`, `kv.delete`, `kv.list` · `scratchpad.set_plan`, `scratchpad.update_step`, `scratchpad.add_note`, `scratchpad.get_workspace` |
| **P1 · Web y Datos Estructurados** | 12 / 12 | `web.fetch_markdown`, `web.fetch_json`, `web.extract_links`, `web.extract_metadata` · `json.query`, `json.repair`, `json.validate`, `json.diff` · `text.chunk`, `text.regex_extract`, `text.count_tokens_approx`, `text.diff` |
| **P2 · Matemáticas, CSV y Archivos** | 14 / 14 | `math.eval`, `math.stats`, `math.convert_unit` · `csv.parse`, `csv.summarize`, `csv.filter_aggregate` · `fs.list_dir`, `fs.read_file`, `fs.write_file`, `fs.search_text` · `kv.incr` · `text.redact_pii`, `text.template_render` · `json.flatten` |
| **P3 · Cripto, Validación y Seguridad** | 8 / 8 | `crypto.hash`, `crypto.uuid` · `encoding.base64`, `encoding.jwt_inspect` · `security.scan_prompt_injection`, `security.url_inspect` · `validate.batch_rules` · `state.checkpoint` |
| **P4 · Catálogo, Reportes y Trazas** | 4 / 4 | `catalog.search` · `doc.extract_tables`, `doc.to_markdown_report` · `trace.log_event` |

---

## Convención de Respuesta Estándar

Tanto respuestas exitosas como errores controlados comparten el mismo contrato:

```json
{
  "ok": true,
  "tool": "time.now",
  "data": {
    "iso": "2026-12-01T19:30:00-05:00",
    "unixMs": 1796171400000,
    "date": "2026-12-01",
    "time": "19:30:00",
    "weekday": "Tuesday",
    "timezone": "America/Bogota"
  },
  "error": null,
  "meta": {
    "durationMs": 1,
    "truncated": false
  }
}
```

```json
{
  "ok": false,
  "tool": "fs.read_file",
  "data": null,
  "error": {
    "code": "SANDBOX_PATH_DENIED",
    "message": "Requested path escapes the configured fsRoot (./workspace).",
    "recoverable": true
  },
  "meta": {
    "durationMs": 1,
    "truncated": false
  }
}
```

---

## Seguridad y Guardrails

- **Política Default-Off:** Cada ejecución verifica primero si la herramienta está habilitada (`TOOL_DISABLED`).
- **Sistema de Archivos Aislado (`./workspace`):** Las herramientas `fs.*` validan rutas reales con `fs.realpath` y bloquean traversal `../` o escapes por enlaces simbólicos (`SANDBOX_PATH_DENIED`).
- **Control SSRF y Allowlists HTTP:** `web.*` rechaza dominios no autorizados (`DOMAIN_NOT_ALLOWED`), valida la resolución DNS contra rangos privados/loopback (`PRIVATE_NETWORK_BLOCKED`), revisa redirecciones salto a salto y aplica `timeoutMs`.
- **Evaluación Segura:** `math.eval` utiliza un parser AST descendente recursivo (sin `eval`/`Function`) y `text.template_render` sustituye `{{variable}}` sin ejecutar código.
- **Herramientas Defensivas:** `text.redact_pii` (con validación Luhn), `security.url_inspect` y `security.scan_prompt_injection` permiten sanear entradas externas.

Consulta [docs/security-model.md](docs/security-model.md) y [SECURITY.md](SECURITY.md).

---

## Estructura del Repositorio

```text
WarToolsAI/
├── docs/
│   ├── assets/wartoolsai-banner.svg   # Banner vectorial del proyecto
│   ├── architecture.md                # Arquitectura y flujo del runtime
│   ├── presets.md                     # Definición de presets oficiales
│   ├── roadmap.md                     # Checklist de 50 issues (P0–P4)
│   └── security-model.md              # Reglas de sandbox y red
├── server/
│   └── wartoolsEngine.ts              # Motor determinista de 50 herramientas y sesión
├── src/
│   ├── shared/                        # Catálogo canónico, presets y tipos TypeScript
│   ├── components/                    # Vistas Catalog, Playground, Configuration y Docs
│   └── App.tsx                        # Aplicación principal del workbench
├── server.ts                          # Servidor Express + Vite (puerto 3000)
├── workspace/                         # Directorio sandbox fsRoot para herramientas fs.*
├── WarToolsAI.md                      # Especificación técnica completa
├── IMPLEMENTATION_HANDOFF.md          # Inventario detallado y guía de entrega
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

---

## Contribuir y Licencia

Se aceptan contribuciones para los paquetes independientes (`.NET`, `Python`, `npm`), transportes MCP y contratos compartidos. Consulta [CONTRIBUTING.md](CONTRIBUTING.md) y elige un objetivo pendiente en [docs/roadmap.md](docs/roadmap.md).

Publicado bajo la [Licencia MIT](LICENSE) por **WarlockCode**.
