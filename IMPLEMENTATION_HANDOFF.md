# Guía de Entrega e Implementación — WarToolsAI Workbench (Node.js / TypeScript)

> **Propósito de este documento:** Servir como referencia exacta para el autor del repositorio o para otra IA que tome este código tras descargarlo, explicando qué se construyó, qué archivos se crearon o modificaron, cómo verificarlo y qué queda pendiente antes de publicar en GitHub (`jmmana/WarToolsAI`) o gestionar los Issues/PRs.

---

## 1. Contexto Inicial y Alcance Realizado

Al importar el repositorio `jmmana/WarToolsAI`, el proyecto contenía exclusivamente documentación y especificaciones técnicas (`README.md`, `README.es.md`, `WarToolsAI.md`, `docs/*`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`), sin código fuente ni `package.json`.

Sobre esa especificación se construyó un **workbench y runtime ejecutable en Node.js + TypeScript + React**, manteniendo intactos los documentos de diseño originales y actualizando únicamente `README.md`, `README.es.md` y `docs/roadmap.md` para reflejar el estado actual.

---

## 2. Inventario Exacto de Archivos

### 2.1 Configuración y Arranque del Proyecto

| Archivo | Función |
| --- | --- |
| `package.json` | Scripts `dev` (`tsx server.ts`), `build` (`vite build`), `start`, `lint` (`eslint . && tsc --noEmit`) y dependencias (`express`, `react`, `react-dom`, `lucide-react`, `vite`, `tailwindcss`, `typescript`, `tsx`, `eslint`). |
| `tsconfig.json` | Configuración TypeScript estricta (`noUnusedLocals`, `noUnusedParameters`, `noEmit`) para `src/`, `server.ts` y `vite.config.ts`. |
| `vite.config.ts` | Configuración Vite con `@vitejs/plugin-react` y `@tailwindcss/vite`, enlazada a `0.0.0.0:3000`. |
| `eslint.config.js` | Reglas ESLint 9 + `typescript-eslint` + `eslint-plugin-react-hooks`. |
| `index.html` | Entrada HTML con tipografías (`Plus Jakarta Sans`, `Public Sans`, `JetBrains Mono`) y metadatos sincronizados. |
| `metadata.json` | Metadatos base de la aplicación (`name: "WarToolsAI"`). |
| `.env.example` | Plantilla de variables: `PORT`, `WARTOOLS_ENABLE`, `WARTOOLS_FS_ROOT`, `WARTOOLS_HTTP_ALLOWLIST`. |

### 2.2 Núcleo Compartido (`src/shared/`)

| Archivo | Función |
| --- | --- |
| `src/shared/types.ts` | Tipos e interfaces (`ToolDescriptor`, `WarToolsConfig`, `WarToolEnvelope`, `WarToolError`, `PresetName`, `SessionSnapshot`, `ScratchpadStep`, `ScratchpadNote`, `TraceEvent`). |
| `src/shared/presets.ts` | Definición de presets oficiales (`none`, `minimal`, `agent-core`, `research`, `data-ops`), `DEFAULT_CONFIG` (`defaultState: "off"`) y función `resolveSelectors()` para resolver nombres exactos, comodines de dominio (`time.*`) y `*`. |
| `src/shared/catalog.ts` | Catálogo canónico completo de los **50 tools (Issues #01–#50)** con prioridad (`P0`–`P4`), dominio, dependencias, resumen, firmas de entrada/salida, `inputSchema` JSON y `sampleInput`. |

### 2.3 Backend Express y Motor de Ejecución (`server.ts` + `server/`)

| Archivo | Función |
| --- | --- |
| `server.ts` | Servidor Express en `0.0.0.0:3000`. Monta Vite en modo desarrollo y `dist/` en producción. Expone la API REST (`/api/catalog`, `/api/tools/definitions`, `/api/tools/execute`, `/api/session`, `/api/session/reset`, `/api/docs`, `/api/docs/:docId`) y sirve `docs/assets` en `/repo-assets`. Inicializa `workspace/notes.md` si no existe. |
| `server/wartoolsEngine.ts` | Motor determinista que valida política **Default-Off**, mide `durationMs`, verifica `maxOutputChars`, gestiona sesiones en memoria (`kv`, `scratchpad`, `checkpoints`, `traces`) y ejecuta los 50 handlers (`#01`–`#50`). |
| `workspace/notes.md` | Archivo semilla dentro de `./workspace` para pruebas de `fs.list_dir`, `fs.read_file` y `fs.search_text`. |

### 2.4 Interfaz Web (`src/`)

| Archivo | Función |
| --- | --- |
| `src/main.tsx` | Punto de montaje React 19. |
| `src/index.css` | Hoja global Tailwind CSS v4 y variables tipográficas. |
| `src/App.tsx` | Layout principal con barra superior de 3 zonas (`WarToolsAI`, navegación entre 4 vistas, botón de preset/reset) y estado de configuración del registro. |
| `src/components/CatalogView.tsx` | Vista **Catalog**: selector de presets, métricas de tokens de esquema expuestos/ahorrados, filtros por prioridad/dominio/estado, toggles individuales y por dominio, y acceso rápido al playground. |
| `src/components/PlaygroundView.tsx` | Vista **Playground**: selector de las 50 herramientas, editor JSON de entrada, visor del sobre estándar `{ ok, tool, data, error, meta }`, e inspector en vivo de `KV Store`, `Scratchpad`, `Checkpoints` y `Trace Log`. |
| `src/components/ConfigExportView.tsx` | Vista **Configuration**: editor de límites de seguridad (`fsRoot`, `httpAllowDomains`, `maxOutputChars`, `timeoutMs`) y exportador de `wartools.config.json`, CLI/env, snippets SDK (TypeScript, Python, .NET) y JSON Schema de definiciones activas. |
| `src/components/DocsView.tsx` | Vista **Documentation**: navegador lateral de todos los archivos Markdown del repositorio obtenidos vía `/api/docs/:docId`. |
| `src/components/MarkdownRenderer.tsx` | Renderizador Markdown con soporte de tablas, bloques de código, enlaces internos entre documentos y diagrama SVG de arquitectura para bloques `mermaid`. |

### 2.5 Documentación Actualizada

| Archivo | Cambio realizado |
| --- | --- |
| `README.md` | Reescrito con estructura profesional: resumen, tabla de estado real, inicio rápido (`npm install`, `npm run dev`), tabla de endpoints HTTP, presets, resumen de los 50 tools, sobres de respuesta y modelo de seguridad. |
| `README.es.md` | Versión en español sincronizada con `README.md`. |
| `docs/roadmap.md` | Añadidas columnas `Domain`, `Node/TS Workbench` (`Implemented` en los 50 issues) y `.NET / Python / MCP` (`Planned`). |
| `IMPLEMENTATION_HANDOFF.md` | Este documento de entrega. |

---

## 3. Detalle Técnico de las 50 Herramientas Implementadas

Todas las herramientas pasan primero por `executeWarTool(toolName, input, config)` en `server/wartoolsEngine.ts`:

1. Si la herramienta no existe en `WARTOOLS_CATALOG` → devuelve `ok: false` con `error.code = "TOOL_NOT_FOUND"`.
2. Si la herramienta no está habilitada por `preset` o `enable` → devuelve `ok: false` con `error.code = "TOOL_DISABLED"` (`recoverable: true`).
3. Si está habilitada → ejecuta el handler y envuelve la salida en `{ ok, tool, data, error, meta: { durationMs, truncated } }`.

### Resumen por Hito (Issues #01 – #50)

- **P0 (#01–#12):**
  - `time.now`, `time.diff`, `time.add`, `time.convert_tz` (manejo de zonas IANA con `Intl.DateTimeFormat`).
  - `kv.set`, `kv.get`, `kv.delete`, `kv.list` (almacén en memoria aislado por `sessionId` y `namespace`, con expiración `ttlSeconds`).
  - `scratchpad.set_plan`, `scratchpad.update_step`, `scratchpad.add_note`, `scratchpad.get_workspace` (objetivo, pasos con estados y notas etiquetadas).
- **P1 (#13–#24):**
  - `web.fetch_markdown`, `web.fetch_json`, `web.extract_links`, `web.extract_metadata` (validación previa contra `security.httpAllowDomains`, resolución DNS con `dns.lookup`, bloqueo de IPs privadas/loopback, validación hop-by-hop de redirecciones y `AbortController` para `timeoutMs`).
  - `json.query` (rutas tipo `$.items[*].name`), `json.repair` (limpia fences Markdown, comas finales, comillas simples y llaves/corchetes sin cerrar), `json.validate` (validación estructural por ruta), `json.diff`.
  - `text.chunk`, `text.regex_extract`, `text.count_tokens_approx`, `text.diff`.
- **P2 (#25–#38):**
  - `math.eval` (parser AST descendente recursivo propio sin `eval` ni `Function`, con soporte para `round`, `ceil`, `floor`, `sqrt`, `abs`, `min`, `max`, `pi`, `e`), `math.stats`, `math.convert_unit`.
  - `csv.parse`, `csv.summarize`, `csv.filter_aggregate`.
  - `fs.list_dir`, `fs.read_file`, `fs.write_file`, `fs.search_text` (resolución canónica con `fs.realpath` dentro de `./workspace`; cualquier intento de `../` o escape devuelve `SANDBOX_PATH_DENIED`).
  - `kv.incr`, `text.redact_pii` (incluye validación Luhn para tarjetas), `text.template_render` (sustitución `{{variable}}` sin ejecución de código), `json.flatten`.
- **P3 (#39–#46):**
  - `crypto.hash` (`sha256`, `sha384`, `sha512`), `crypto.uuid` (`v4`, `v7`, `ulid`).
  - `encoding.base64` (`base64` y `base64url`), `encoding.jwt_inspect` (decodifica cabecera/payload y evalúa `exp` sin verificar firma).
  - `security.scan_prompt_injection` (detección heurística de override de instrucciones, suplantación de rol y caracteres Unicode ocultos), `security.url_inspect` (inspección de protocolo, punycode `xn--`, parámetros y rangos IP privados).
  - `validate.batch_rules`, `state.checkpoint` (`save`, `restore`, `list` combinando `kv` y `scratchpad`).
- **P4 (#47–#50):**
  - `catalog.search`, `doc.extract_tables` (Markdown y HTML), `doc.to_markdown_report`, `trace.log_event`.

---

## 4. Qué NO Está Implementado Todavía (Brecha frente a `wartools-dod-v1` en GitHub)

Los 50 issues de GitHub (`#1`–`#50`) fueron actualizados con el bloque **`<!-- wartools-dod-v1 -->`**, el cual exige explícitamente **no cerrar** ningún issue solo porque su handler funcione en `server/wartoolsEngine.ts`. Para cerrar cada issue (`Closes #N`) falta cumplir **todos** estos puntos:

1. **Manifiesto canónico único (`spec/registry-manifest.json`):** Hoy las definiciones están definidas manualmente en `src/shared/catalog.ts`; debe migrarse a `spec/registry-manifest.json` como fuente única de verdad (sin duplicación).
2. **Contratos compartidos (`spec/contracts/*.json`):** Casos de prueba JSON por dominio cubriendo al menos caso feliz, entrada inválida (`error.code`), límite (`maxOutputChars`/truncado) y herramienta deshabilitada (`TOOL_DISABLED`), más casos específicos:
   - `web.*` (`#13`–`#16`): pruebas contra servidor HTTP local (sin depender de internet) validando allowlist/blocklist, bloqueo de IPs privadas/loopback, redirecciones y timeouts.
   - `fs.*` (`#31`–`#34`): pruebas de escape (`../`, symlinks, rutas absolutas) devolviendo `SANDBOX_PATH_DENIED` en los 3 lenguajes.
   - `security.*` (`#43`, `#44`): mismas reglas y veredictos deterministas en los 3 lenguajes (positivos y falsos positivos).
3. **Paquete Node real (`packages/node` — `@warlockcode/wartools-ai`):** Librería ESM + CJS + `.d.ts` **desacoplada de Express/React**, importable como `new WarTools(...)`, incluyendo:
   - Interfaz `KvStore` enchufable (memoria por defecto + backend persistente SQLite/archivo) con expiración `ttlSeconds` respetada tras reinicio (`kv.*` `#5`–`#8`, `#35`).
   - Persistencia y aislamiento por `sessionId` en `scratchpad.*` (`#9`–`#12`) y supervivencia de `state.checkpoint` (`#46`) tras reinicio.
   - Sink configurable y exportación de trazas en `trace.log_event` (`#50`).
4. **Servidor MCP real (`stdio` y `HTTP SSE`):** `npx @warlockcode/wartools-ai --enable <tool>` debe exponer **únicamente** las herramientas habilitadas por Default-Off con su `inputSchema`.
5. **Paquete Python (`packages/python` — `warlockcode-wartools-ai`):** Python `>= 3.10`, `py.typed`, Pydantic v2, pasando los mismos contratos y sobres idénticos.
6. **Paquete .NET (`packages/dotnet` — `WarlockCode.WarToolsAI`):** `net8.0`/`net9.0`/`netstandard2.0`, pasando los mismos contratos y sobres idénticos *(nota: el contenedor de AI Studio no incluye .NET SDK instalado)*.
7. **Tests automatizados y CI:** `ci-node.yml`, `ci-python.yml`, `ci-dotnet.yml` ejecutando la suite de contratos en CI + `scripts/sync-manifest.py` verificando paridad entre los 3 lenguajes.

---

## 5. Verificación Ejecutada (Workbench Local)

En la versión actual del workbench se verificó:

- `npm run lint` (`eslint . && tsc --noEmit`) → **0 errores**.
- `npm run build` (`vite build`) → **compilación exitosa**.
- Prueba directa vía `tsx` invocando las 50 herramientas de `WARTOOLS_CATALOG` contra `executeWarTool` → **50 / 50 handlers del workbench responden** (nota: esto no sustituye los tests de contrato multi-lenguaje en CI exigidos por `wartools-dod-v1`).

---

## 6. Instrucciones para la Siguiente IA / Publicación en GitHub

Si vas a pedirle a otra IA que prepare el commit, el Pull Request y continúe los issues en `jmmana/WarToolsAI`:

1. **Archivos que debe leer primero:**
   - `IMPLEMENTATION_HANDOFF.md` (este archivo)
   - `WarToolsAI.md` y `docs/roadmap.md`
   - `server/wartoolsEngine.ts` y `src/shared/catalog.ts`
2. **Comandos de verificación local tras clonar/copiar al repo:**
   ```bash
   npm install
   npm run lint
   npm run build
   npm run dev
   ```
3. **Qué NO subir a Git:** Asegurar `.gitignore` con `node_modules/`, `dist/`, `.env` y archivos temporales de `workspace/` si no se desean versionar.
4. **Política obligatoria para Issues #1–#50 y PR (según `wartools-dod-v1`):**
   - **NO usar `Closes #1` .. `Closes #50`** con el estado actual. El PR del workbench debe enlazar los issues únicamente con **`Refs #1` ... `Refs #50`**.
   - Solo se puede usar `Closes #N` cuando **todas** las casillas del Definition of Done del issue `#N` (`spec/registry-manifest.json`, `spec/contracts/<dominio>.json`, `packages/node`, `packages/python`, `packages/dotnet`, MCP `stdio`/`HTTP SSE`, tests automatizados y CI en verde) estén cumplidas y verificadas.

