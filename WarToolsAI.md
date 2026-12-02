# WarToolsAI — Especificación Técnica, Arquitectura Modular y Catálogo Priorizado

> **Repositorio:** `WarToolsAI`  
> **Marca / Namespace Base:** `WarlockCode.WarToolsAI.*`  
> **Registros Objetivo:** NuGet (.NET) · PyPI (Python) · npm (Node.js / TypeScript)  
> **Modos de Ejecución:** Librería Nativa (SDK) + Servidor MCP (`stdio` / `HTTP SSE`)  
> **Filosofía de Diseño:** *Zero-By-Default (Default-Off)* · Carga Perezosa (*Lazy Loading*) · Cero Bloat de Contexto  
> **Licencia Sugerida:** MIT

---

## 1. Visión General y Propuesta de Valor

**WarToolsAI** es una suite modular de herramientas fundamentales para agentes de Inteligencia Artificial, automatizaciones y flujos agénticos, diseñada bajo el principio **Default-Off (todo nace apagado)**.

En los ecosistemas actuales de agentes y servidores **MCP (Model Context Protocol)**, cargar decenas de herramientas simultáneamente degrada la precisión del modelo, infla el consumo de tokens por turno y aumenta la latencia de arranque. **WarToolsAI** resuelve este problema ofreciendo un **único kit unificado** con decenas de herramientas atómicas organizadas por dominio (`dominio.accion`), donde **ninguna herramienta se expone al modelo a menos que el desarrollador la habilite explícitamente** mediante banderas CLI, variables de entorno, archivo de configuración o código SDK.

### Principios Arquitectónicos

1. **Zero-By-Default (Default-Off):** Al iniciar `WarToolsAI` sin configuración explícita, **0 herramientas están activas**. El desarrollador activa únicamente lo que su agente necesita (`--enable time.*,kv.*` o herramientas individuales como `--enable time.now,web.fetch_markdown`).
2. **Carga Perezosa (*Lazy Loading*):** El registro central almacena metadatos ligeros (nombre, dominio, descripción, esquema JSON de entrada/salida). El código y las dependencias pesadas de un módulo solo se importan en memoria si al menos una herramienta de ese dominio fue activada.
3. **Doble Interfaz (SDK + MCP):** Cada herramienta es una función pura o servicio desacoplado del protocolo de transporte. Puede invocarse directamente desde código en **C#**, **Python** o **TypeScript**, o exponerse automáticamente como herramienta MCP.
4. **Contratos Estrictos y Deterministas:** Todas las herramientas devuelven respuestas estructuradas y predecibles (`ok`, `data`, `error`, `meta`), evitando excepciones no controladas que rompan el bucle de razonamiento del agente.
5. **Seguridad por Diseño (*Sandboxed by Default*):** Las herramientas que interactúan con el sistema de archivos, red o expresiones dinámicas operan bajo listas blancas (*allowlists*), límites de tamaño/tiempo y sandboxing estricto.

---

## 2. Distribución Multi-Tienda (NuGet, PyPI, npm)

Para que cualquier desarrollador pueda integrar **WarToolsAI** tanto como librería dentro de su aplicación como servidor MCP ejecutable desde línea de comandos, se publica de forma sincronizada en los tres registros:

| Ecosistema | Paquete Publicado | Namespace / Importación | Ejecución CLI / MCP | Versiones Objetivo |
| :--- | :--- | :--- | :--- | :--- |
| **NuGet (.NET)** | `WarlockCode.WarToolsAI` | `using WarlockCode.WarToolsAI;` | `dnx WarlockCode.WarToolsAI --enable ...` | `net8.0`, `net9.0`, `netstandard2.0` |
| **PyPI (Python)** | `warlockcode-wartools-ai` | `from warlockcode_wartools_ai import WarTools` | `uvx warlockcode-wartools-ai --enable ...` | Python `>= 3.10` (`py.typed` + Pydantic v2) |
| **npm (Node / TS)** | `@warlockcode/wartools-ai` | `import { WarTools } from '@warlockcode/wartools-ai';` | `npx @warlockcode/wartools-ai --enable ...` | Node.js `>= 20` (ESM + CJS + `.d.ts`) |

---

## 3. Arquitectura del Registro *Default-Off* y Activación

### 3.1. Formas de Activación

* **Por CLI (Servidor MCP):**
  ```bash
  # Activar dominios completos
  npx @warlockcode/wartools-ai --enable time.*,scratchpad.*,kv.*

  # Activar herramientas puntuales
  uvx warlockcode-wartools-ai --enable time.now,web.fetch_markdown,json.query

  # Activar mediante preset curado
  dnx WarlockCode.WarToolsAI --preset agent-core
  ```
* **Por Variables de Entorno:**
  ```bash
  WARTOOLS_ENABLE="time.now,kv.*,text.chunk"
  WARTOOLS_FS_ROOT="/workspace/safe"
  WARTOOLS_HTTP_ALLOWLIST="api.github.com,docs.python.org"
  ```
* **Por Archivo de Configuración (`wartools.config.json`):**
  ```json
  {
    "defaultState": "off",
    "enable": [
      "time.*",
      "scratchpad.*",
      "kv.get",
      "kv.set",
      "web.fetch_markdown"
    ],
    "security": {
      "fsRoot": "./sandbox",
      "httpAllowDomains": ["example.com"],
      "maxOutputChars": 16000,
      "timeoutMs": 10000
    }
  }
  ```
* **Por Código SDK (Ejemplo Unificado):**
  ```typescript
  const kit = WarTools.create({
    enable: ['time.now', 'scratchpad.*', 'kv.*']
  });

  // Uso directo en código
  const now = await kit.execute('time.now', { timezone: 'America/Bogota' });

  // Exportar definiciones listas para OpenAI / Anthropic / Gemini / MCP
  const activeToolSchemas = kit.getToolDefinitions();
  ```

### 3.2. Presets Oficiales Opcionales

| Preset | Herramientas Habilitadas | Caso de Uso Ideal |
| :--- | :--- | :--- |
| `none` (Por defecto) | Ninguna (`0` tools) | Control total explícito. |
| `minimal` | `time.now`, `kv.get`, `kv.set`, `scratchpad.add_note` | Agentes ligeros de asistencia rápida. |
| `agent-core` | `time.*`, `scratchpad.*`, `kv.*` | Agentes autónomos de múltiples pasos con estado y memoria corta. |
| `research` | `time.now`, `web.*`, `text.chunk`, `scratchpad.*` | Agentes de investigación, lectura web y síntesis documental. |
| `data-ops` | `json.*`, `csv.*`, `text.*`, `math.*` | Agentes de transformación, limpieza y análisis de datos estructurados. |

---

## 4. Estructura del Repositorio (`WarToolsAI`)

```text
WarToolsAI/
├── .github/
│   └── workflows/
│       ├── ci-dotnet.yml
│       ├── ci-node.yml
│       ├── ci-python.yml
│       └── release-publish.yml
├── docs/
│   ├── architecture.md
│   ├── security-model.md
│   └── presets.md
├── spec/
│   ├── registry-manifest.json          # Definición canónica de las 50+ tools y sus esquemas
│   └── contracts/                      # Casos de prueba JSON compartidos entre C#, Python y TS
│       ├── time.json
│       ├── kv.json
│       ├── scratchpad.json
│       ├── json.json
│       └── text.json
├── packages/
│   ├── dotnet/
│   │   ├── WarToolsAI.slnx
│   │   └── src/WarlockCode.WarToolsAI/
│   ├── node/
│   │   └── package.json
│   └── python/
│       └── pyproject.toml
├── scripts/
│   ├── generate-issues.py              # Script para crear los issues en GitHub desde este catálogo
│   └── sync-manifest.py                # Verifica paridad de herramientas entre los 3 lenguajes
├── LICENSE
└── WarToolsAI.md
```

---

## 5. Catálogo Priorizado de 50 Funcionalidades (Listo para Issues)

Las funcionalidades están ordenadas estrictamente por **criticidad e impacto** desde **P0 (Núcleo indispensable para cualquier agente)** hasta **P4 (Capacidades avanzadas y especializadas)**, facilitando la creación directa de *issues* e hitos (*milestones*) en el repositorio.

---

### Milestone 1 — Prioridad P0: Núcleo Crítico del Agente (Issues #01 – #12)
> *Sin estas capacidades básicas (reloj real, memoria clave-valor de sesión y cuaderno de trabajo estructurado), casi cualquier agente sufre alucinaciones temporales, pérdida de estado o saturación del historial de chat.*

#### Issue #01 · `time.now`
* **Dominio:** `time` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Ninguna (Stdlib)
* **Descripción:** Devuelve la fecha y hora actual exacta en formato ISO-8601, timestamp Unix (segundos y milisegundos), día de la semana y zona horaria solicitada (IANA, ej. `UTC`, `America/Bogota`, `America/New_York`).
* **Input:** `{ timezone?: string }`
* **Output:** `{ iso: string, unixMs: number, date: string, time: string, weekday: string, timezone: string }`

#### Issue #02 · `time.diff`
* **Dominio:** `time` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Ninguna (Stdlib)
* **Descripción:** Calcula la diferencia exacta entre dos fechas/horas ISO-8601 expresada en días, horas, minutos, segundos y días hábiles opcionales.
* **Input:** `{ start: string, end: string, unit?: "seconds" | "minutes" | "hours" | "days" }`
* **Output:** `{ totalSeconds: number, totalHours: number, totalDays: number, humanReadable: string }`

#### Issue #03 · `time.add`
* **Dominio:** `time` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Ninguna (Stdlib)
* **Descripción:** Suma o resta intervalos de tiempo (minutos, horas, días, semanas, meses) a una fecha base o a la hora actual, manejando correctamente cambios de mes y años bisiestos.
* **Input:** `{ baseDate?: string, amount: number, unit: "minutes" | "hours" | "days" | "weeks" | "months", timezone?: string }`
* **Output:** `{ resultIso: string, resultDate: string, weekday: string }`

#### Issue #04 · `time.convert_tz`
* **Dominio:** `time` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Ninguna (Stdlib)
* **Descripción:** Convierte una marca temporal de una zona horaria IANA origen a una zona horaria destino preservando el instante exacto.
* **Input:** `{ dateTime: string, fromTimezone: string, toTimezone: string }`
* **Output:** `{ convertedIso: string, offsetChange: string }`

#### Issue #05 · `kv.set`
* **Dominio:** `kv` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store enchufable (Memoria por defecto / SQLite o archivo opcional)
* **Descripción:** Almacena un valor serializable (string, número, booleano, objeto o lista) bajo una clave dentro de un *namespace* de sesión, con soporte opcional de expiración (`ttlSeconds`).
* **Input:** `{ key: string, value: any, namespace?: string, ttlSeconds?: number }`
* **Output:** `{ key: string, namespace: string, expiresAt: string | null, stored: true }`

#### Issue #06 · `kv.get`
* **Dominio:** `kv` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store enchufable
* **Descripción:** Recupera el valor asociado a una clave dentro de un *namespace*, indicando si existe, si expiró y su marca de última actualización.
* **Input:** `{ key: string, namespace?: string }`
* **Output:** `{ found: boolean, key: string, value: any | null, updatedAt: string | null }`

#### Issue #07 · `kv.delete`
* **Dominio:** `kv` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store enchufable
* **Descripción:** Elimina una clave específica o limpia un *namespace* completo cuando el agente termina una subtarea.
* **Input:** `{ key: string, namespace?: string }`
* **Output:** `{ deleted: boolean, key: string }`

#### Issue #08 · `kv.list`
* **Dominio:** `kv` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store enchufable
* **Descripción:** Lista las claves activas (no expiradas) dentro de un *namespace*, con soporte de filtrado por prefijo (`prefix`) para que el agente inspeccione qué tiene guardado sin cargar valores pesados.
* **Input:** `{ namespace?: string, prefix?: string, limit?: number }`
* **Output:** `{ keys: string[], count: number }`

#### Issue #09 · `scratchpad.set_plan`
* **Dominio:** `scratchpad` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store de sesión
* **Descripción:** Define o reemplaza el plan de ejecución estructurado del agente con una lista ordenada de pasos (`id`, `title`, `status`), evitando que el agente pierda el hilo en tareas largas.
* **Input:** `{ goal: string, steps: Array<{ id: string, title: string }>, sessionId?: string }`
* **Output:** `{ goal: string, steps: Array<{ id: string, title: string, status: "pending" }> }`

#### Issue #10 · `scratchpad.update_step`
* **Dominio:** `scratchpad` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store de sesión
* **Descripción:** Actualiza el estado de un paso del plan (`pending`, `in_progress`, `completed`, `blocked`, `skipped`) y permite adjuntar un resumen breve del resultado obtenido.
* **Input:** `{ stepId: string, status: string, resultSummary?: string, sessionId?: string }`
* **Output:** `{ updated: true, progressPercent: number, nextPendingStep: object | null }`

#### Issue #11 · `scratchpad.add_note`
* **Dominio:** `scratchpad` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store de sesión
* **Descripción:** Guarda una nota estructurada o hallazgo intermedio etiquetado (`tag`, `content`) separado de la conversación principal.
* **Input:** `{ content: string, tag?: string, sessionId?: string }`
* **Output:** `{ noteId: string, totalNotes: number }`

#### Issue #12 · `scratchpad.get_workspace`
* **Dominio:** `scratchpad` · **Prioridad:** `P0 - Crítica` · **Dependencias:** Store de sesión
* **Descripción:** Devuelve una vista compacta y limpia del estado actual del espacio de trabajo (objetivo, progreso de pasos y notas recientes) para rehidratar contexto tras compactación.
* **Input:** `{ sessionId?: string, includeNotes?: boolean }`
* **Output:** `{ goal: string, steps: array, notes: array, progressPercent: number }`

---

### Milestone 2 — Prioridad P1: Acceso Web Limpio y Manipulación Estructurada (Issues #13 – #24)
> *Herramientas esenciales para agentes que consultan información externa, procesan respuestas de APIs y manipulan JSON sin llenar su contexto de ruido.*

#### Issue #13 · `web.fetch_markdown`
* **Dominio:** `web` · **Prioridad:** `P1 - Alta` · **Dependencias:** Cliente HTTP + Extractor HTML-to-Markdown
* **Descripción:** Descarga una página web pública (respetando allowlist/blocklist de dominios y timeouts), elimina scripts, estilos, navegación y publicidad, y devuelve el contenido principal en Markdown limpio y acotado a `maxChars`.
* **Input:** `{ url: string, maxChars?: number, includeLinks?: boolean }`
* **Output:** `{ url: string, title: string, markdown: string, truncated: boolean, charCount: number }`

#### Issue #14 · `web.fetch_json`
* **Dominio:** `web` · **Prioridad:** `P1 - Alta` · **Dependencias:** Cliente HTTP
* **Descripción:** Realiza una petición HTTP `GET` controlada a un endpoint JSON público o autorizado con cabeceras configurables y límite de tamaño de respuesta.
* **Input:** `{ url: string, headers?: Record<string, string>, timeoutMs?: number }`
* **Output:** `{ statusCode: number, data: any, contentType: string }`

#### Issue #15 · `web.extract_links`
* **Dominio:** `web` · **Prioridad:** `P1 - Alta` · **Dependencias:** Cliente HTTP + Parser HTML
* **Descripción:** Extrae los enlaces relevantes de una URL (`text`, `href`, `isExternal`), filtrando anclas vacías o recursos estáticos para que un agente de navegación decida qué página visitar después.
* **Input:** `{ url: string, sameDomainOnly?: boolean, filterPattern?: string }`
* **Output:** `{ baseUrl: string, links: Array<{ text: string, href: string }>, count: number }`

#### Issue #16 · `web.extract_metadata`
* **Dominio:** `web` · **Prioridad:** `P1 - Alta` · **Dependencias:** Cliente HTTP + Parser HTML
* **Descripción:** Extrae título, descripción (`meta description`), OpenGraph (`og:*`), autor, fecha de publicación y idioma de una página sin descargar todo el cuerpo.
* **Input:** `{ url: string }`
* **Output:** `{ title: string, description: string, author: string | null, publishedAt: string | null, language: string | null }`

#### Issue #17 · `json.query`
* **Dominio:** `json` · **Prioridad:** `P1 - Alta` · **Dependencias:** Motor JSONPath / JMESPath ligero
* **Descripción:** Consulta y extrae subconjuntos específicos de un documento JSON grande mediante una expresión de ruta (`$.items[*].name`), evitando que el agente tenga que leer objetos masivos completos.
* **Input:** `{ data: object | string, expression: string }`
* **Output:** `{ matches: any[], count: number }`

#### Issue #18 · `json.repair`
* **Dominio:** `json` · **Prioridad:** `P1 - Alta` · **Dependencias:** Ninguna
* **Descripción:** Repara cadenas JSON malformadas (comillas simples, comas finales sobrantes, bloques envueltos en Markdown `` ```json ``, llaves sin cerrar) y devuelve el objeto válido junto con el detalle de correcciones aplicadas.
* **Input:** `{ rawText: string }`
* **Output:** `{ repaired: boolean, data: any, fixesApplied: string[] }`

#### Issue #19 · `json.validate`
* **Dominio:** `json` · **Prioridad:** `P1 - Alta` · **Dependencias:** Validador JSON Schema Draft-07/2020-12
* **Descripción:** Valida un objeto JSON contra un JSON Schema dado y devuelve una lista clara y accionable de errores por ruta para que el agente pueda autocorregir su salida.
* **Input:** `{ data: any, schema: object }`
* **Output:** `{ valid: boolean, errors: Array<{ path: string, message: string }> }`

#### Issue #20 · `json.diff`
* **Dominio:** `json` · **Prioridad:** `P1 - Alta` · **Dependencias:** Ninguna
* **Descripción:** Compara dos objetos JSON y devuelve exactamente qué claves fueron añadidas, eliminadas o modificadas con sus valores anteriores y nuevos.
* **Input:** `{ before: any, after: any }`
* **Output:** `{ hasChanges: boolean, added: object, removed: object, modified: object }`

#### Issue #21 · `text.chunk`
* **Dominio:** `text` · **Prioridad:** `P1 - Alta` · **Dependencias:** Ninguna
* **Descripción:** Divide textos largos en fragmentos (*chunks*) deterministas respetando límites de párrafos, oraciones o encabezados Markdown, con solapamiento (*overlap*) configurable.
* **Input:** `{ text: string, maxChars: number, overlapChars?: number, strategy?: "paragraph" | "sentence" | "markdown" }`
* **Output:** `{ chunks: Array<{ index: number, text: string, charCount: number }>, totalChunks: number }`

#### Issue #22 · `text.regex_extract`
* **Dominio:** `text` · **Prioridad:** `P1 - Alta` · **Dependencias:** Motor Regex seguro con timeout
* **Descripción:** Extrae coincidencias y grupos de captura desde un texto utilizando expresiones regulares con protección contra *catastrophic backtracking* (ReDoS).
* **Input:** `{ text: string, pattern: string, flags?: string, maxMatches?: number }`
* **Output:** `{ matches: Array<{ fullMatch: string, groups: string[], index: number }>, count: number }`

#### Issue #23 · `text.count_tokens_approx`
* **Dominio:** `text` · **Prioridad:** `P1 - Alta` · **Dependencias:** Ninguna
* **Descripción:** Estima de forma rápida y determinista el número de tokens, palabras, líneas y caracteres de un texto antes de enviarlo a otro paso o almacenarlo.
* **Input:** `{ text: string }`
* **Output:** `{ approxTokens: number, words: number, lines: number, chars: number }`

#### Issue #24 · `text.diff`
* **Dominio:** `text` · **Prioridad:** `P1 - Alta` · **Dependencias:** Ninguna
* **Descripción:** Genera un *diff* unificado limpio entre dos versiones de un texto o documento para que el agente verifique qué cambió tras una edición.
* **Input:** `{ original: string, updated: string, contextLines?: number }`
* **Output:** `{ unifiedDiff: string, additions: number, deletions: number }`

---

### Milestone 3 — Prioridad P2: Cálculos Exactos, Datos Tabulares y Sistema de Archivos Sandboxed (Issues #25 – #38)
> *Los LLMs fallan con aritmética precisa, agregaciones tabulares y manipulación de archivos; estas herramientas delegan esas tareas a código determinista y seguro.*

#### Issue #25 · `math.eval`
* **Dominio:** `math` · **Prioridad:** `P2 - Media` · **Dependencias:** Parser AST matemático seguro (sin `eval`)
* **Descripción:** Evalúa expresiones matemáticas y financieras con precisión decimal exacta (`Decimal`), soportando paréntesis, potencias, porcentajes y funciones estándar (`round`, `ceil`, `floor`, `sqrt`, `abs`, `min`, `max`).
* **Input:** `{ expression: string, precision?: number }`
* **Output:** `{ result: string, numeric: number }`

#### Issue #26 · `math.stats`
* **Dominio:** `math` · **Prioridad:** `P2 - Media` · **Dependencias:** Ninguna
* **Descripción:** Calcula estadísticas descriptivas exactas sobre una lista numérica: suma, promedio, mediana, moda, mínimo, máximo, desviación estándar y percentiles (`p50`, `p90`, `p95`, `p99`).
* **Input:** `{ values: number[] }`
* **Output:** `{ count: number, sum: number, mean: number, median: number, min: number, max: number, stdDev: number, p95: number }`

#### Issue #27 · `math.convert_unit`
* **Dominio:** `math` · **Prioridad:** `P2 - Media` · **Dependencias:** Ninguna
* **Descripción:** Convierte valores entre unidades físicas e informáticas estándar (longitud, masa, temperatura, tiempo, almacenamiento `B/KB/MB/GB/TB` y `KiB/MiB/GiB`).
* **Input:** `{ value: number, fromUnit: string, toUnit: string }`
* **Output:** `{ value: number, unit: string }`

#### Issue #28 · `csv.parse`
* **Dominio:** `csv` · **Prioridad:** `P2 - Media` · **Dependencias:** Parser CSV RFC-4180
* **Descripción:** Convierte texto CSV/TSV en una lista de objetos JSON tipados, detectando delimitador automáticamente y paginando filas para no desbordar contexto.
* **Input:** `{ csvText: string, delimiter?: string, limit?: number, offset?: number }`
* **Output:** `{ headers: string[], rows: object[], totalRows: number, returnedRows: number }`

#### Issue #29 · `csv.summarize`
* **Dominio:** `csv` · **Prioridad:** `P2 - Media` · **Dependencias:** Parser CSV
* **Descripción:** Inspecciona un dataset CSV y devuelve su perfil estructural: columnas, tipos inferidos, valores nulos, valores únicos de muestra y rangos numéricos sin volcar todas las filas.
* **Input:** `{ csvText: string, sampleSize?: number }`
* **Output:** `{ rowCount: number, columns: Array<{ name: string, inferredType: string, nullCount: number, sampleValues: any[] }> }`

#### Issue #30 · `csv.filter_aggregate`
* **Dominio:** `csv` · **Prioridad:** `P2 - Media` · **Dependencias:** Parser CSV
* **Descripción:** Filtra filas por condiciones simples (`eq`, `gt`, `lt`, `contains`) y ejecuta agregaciones (`count`, `sum`, `avg`, `min`, `max`) agrupadas por columna.
* **Input:** `{ csvText: string, filter?: object, groupBy?: string, aggregations?: array }`
* **Output:** `{ results: object[], matchedRows: number }`

#### Issue #31 · `fs.list_dir`
* **Dominio:** `fs` · **Prioridad:** `P2 - Media` · **Dependencias:** Sandbox Path Resolver
* **Descripción:** Lista archivos y subdirectorios dentro de la carpeta raíz autorizada (`fsRoot`), bloqueando cualquier intento de *path traversal* (`../`).
* **Input:** `{ relativePath?: string, recursive?: boolean, maxDepth?: number }`
* **Output:** `{ path: string, entries: Array<{ name: string, type: "file" | "dir", sizeBytes: number }> }`

#### Issue #32 · `fs.read_file`
* **Dominio:** `fs` · **Prioridad:** `P2 - Media` · **Dependencias:** Sandbox Path Resolver
* **Descripción:** Lee un archivo de texto dentro del directorio sandbox por rango de líneas (`startLine`, `endLine`) o límite de caracteres para inspección controlada.
* **Input:** `{ relativePath: string, startLine?: number, endLine?: number, maxChars?: number }`
* **Output:** `{ path: string, content: string, totalLines: number, truncated: boolean }`

#### Issue #33 · `fs.write_file`
* **Dominio:** `fs` · **Prioridad:** `P2 - Media` · **Dependencias:** Sandbox Path Resolver
* **Descripción:** Crea o sobrescribe un archivo dentro del directorio sandbox, creando subdirectorios intermedios si están permitidos y validando extensiones autorizadas.
* **Input:** `{ relativePath: string, content: string, overwrite?: boolean }`
* **Output:** `{ path: string, bytesWritten: number, created: boolean }`

#### Issue #34 · `fs.search_text`
* **Dominio:** `fs` · **Prioridad:** `P2 - Media` · **Dependencias:** Sandbox Path Resolver
* **Descripción:** Busca cadenas o patrones dentro de archivos de texto del sandbox (estilo `grep` acotado), devolviendo archivo, número de línea y fragmento coincidente.
* **Input:** `{ query: string, relativePath?: string, filePattern?: string, maxResults?: number }`
* **Output:** `{ matches: Array<{ file: string, line: number, snippet: string }>, totalMatches: number }`

#### Issue #35 · `kv.incr`
* **Dominio:** `kv` · **Prioridad:** `P2 - Media` · **Dependencias:** Store enchufable
* **Descripción:** Incrementa o decrementa de forma atómica un contador numérico en el almacén clave-valor (útil para contar reintentos, iteraciones o elementos procesados).
* **Input:** `{ key: string, delta?: number, namespace?: string }`
* **Output:** `{ key: string, value: number }`

#### Issue #36 · `text.redact_pii`
* **Dominio:** `text` · **Prioridad:** `P2 - Media` · **Dependencias:** Ninguna
* **Descripción:** Detecta y enmascara información sensible común (correos electrónicos, teléfonos, tarjetas con validación Luhn, direcciones IP y tokens/API keys) antes de registrar o compartir texto.
* **Input:** `{ text: string, types?: Array<"email" | "phone" | "card" | "ip" | "secret"> }`
* **Output:** `{ redactedText: string, findingsCount: number, typesDetected: string[] }`

#### Issue #37 · `text.template_render`
* **Dominio:** `text` · **Prioridad:** `P2 - Media` · **Dependencias:** Motor de plantillas sin ejecución de código
* **Descripción:** Renderiza plantillas seguras con marcadores `{{variable}}` y condicionales básicos usando un diccionario de datos, sin permitir ejecución arbitraria de código.
* **Input:** `{ template: string, variables: Record<string, any>, strict?: boolean }`
* **Output:** `{ rendered: string, missingVariables: string[] }`

#### Issue #38 · `json.flatten`
* **Dominio:** `json` · **Prioridad:** `P2 - Media` · **Dependencias:** Ninguna
* **Descripción:** Aplana estructuras JSON anidadas a claves con notación de punto (`user.address.city`) o reconstruye un objeto anidado a partir de claves aplanadas (`unflatten`).
* **Input:** `{ data: object, mode?: "flatten" | "unflatten", separator?: string }`
* **Output:** `{ result: object }`

---

### Milestone 4 — Prioridad P3: Identificadores, Criptografía, Validación y Seguridad de Agentes (Issues #39 – #46)
> *Utilidades deterministas de integridad, seguridad defensiva y generación de identificadores.*

#### Issue #39 · `crypto.hash`
* **Dominio:** `crypto` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Stdlib Crypto
* **Descripción:** Calcula hashes criptográficos (`SHA-256`, `SHA-384`, `SHA-512`, `BLAKE2b`) sobre cadenas o contenido codificado en Base64 para verificar integridad o deduplicar documentos.
* **Input:** `{ content: string, algorithm?: "sha256" | "sha384" | "sha512", encoding?: "utf8" | "base64" }`
* **Output:** `{ algorithm: string, hex: string, base64: string }`

#### Issue #40 · `crypto.uuid`
* **Dominio:** `crypto` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Stdlib Crypto
* **Descripción:** Genera identificadores únicos ordenables por tiempo (`UUIDv7`) o aleatorios (`UUIDv4`) y `ULID` para correlacionar tareas, eventos o registros creados por el agente.
* **Input:** `{ version?: "v4" | "v7" | "ulid", count?: number }`
* **Output:** `{ ids: string[] }`

#### Issue #41 · `encoding.base64`
* **Dominio:** `encoding` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Stdlib
* **Descripción:** Codifica y decodifica cadenas UTF-8 o payloads en Base64 y Base64URL con validación de formato.
* **Input:** `{ input: string, action: "encode" | "decode", urlSafe?: boolean }`
* **Output:** `{ output: string }`

#### Issue #42 · `encoding.jwt_inspect`
* **Dominio:** `encoding` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Stdlib
* **Descripción:** Decodifica la cabecera y el payload de un token JWT (sin verificar secreto ni exponer credenciales) e informa si está expirado (`exp`) respecto a la hora actual.
* **Input:** `{ token: string }`
* **Output:** `{ header: object, payload: object, isExpired: boolean, expiresAt: string | null }`

#### Issue #43 · `security.scan_prompt_injection`
* **Dominio:** `security` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Motor heurístico determinista
* **Descripción:** Analiza texto proveniente de fuentes externas (páginas web, documentos, correos) en busca de patrones de inyección indirecta de instrucciones, caracteres Unicode ocultos o suplantación de roles.
* **Input:** `{ text: string }`
* **Output:** `{ riskLevel: "low" | "medium" | "high", flags: string[], sanitizedText: string }`

#### Issue #44 · `security.url_inspect`
* **Dominio:** `security` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Stdlib URL / IP
* **Descripción:** Analiza una URL antes de visitarla o entregarla al usuario: descompone protocolo, dominio, parámetros, detecta direcciones IP privadas/locales (protección SSRF) y dominios punycode sospechosos.
* **Input:** `{ url: string }`
* **Output:** `{ valid: boolean, protocol: string, host: string, isPrivateNetwork: boolean, isPunycode: boolean, queryParams: object }`

#### Issue #45 · `validate.batch_rules`
* **Dominio:** `validate` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Ninguna
* **Descripción:** Evalúa un conjunto de reglas declarativas (`required`, `min`, `max`, `regex`, `enum`, `email`, `iso_date`) sobre uno o varios registros de datos y devuelve un reporte de cumplimiento.
* **Input:** `{ records: object[], rules: Record<string, object> }`
* **Output:** `{ validCount: number, invalidCount: number, errors: array }`

#### Issue #46 · `state.checkpoint`
* **Dominio:** `state` · **Prioridad:** `P3 - Baja/Especializada` · **Dependencias:** Store de sesión
* **Descripción:** Guarda o restaura una instantánea nombrada del estado combinado (`scratchpad` + `kv` de la sesión actual) para permitir retrocesos (*rollback*) seguros si una rama de razonamiento falla.
* **Input:** `{ action: "save" | "restore" | "list", checkpointName?: string, sessionId?: string }`
* **Output:** `{ checkpointName: string, timestamp: string, availableCheckpoints: string[] }`

---

### Milestone 5 — Prioridad P4: Orquestación, Autodescubrimiento y Observabilidad Ligera (Issues #47 – #50)
> *Meta-herramientas opcionales para kits con muchas capacidades activas, depuración de ejecuciones y formateo de entregables.*

#### Issue #47 · `catalog.search`
* **Dominio:** `catalog` · **Prioridad:** `P4 - Meta-Tool` · **Dependencias:** Registro interno WarToolsAI
* **Descripción:** Permite que el agente busque herramientas disponibles dentro del catálogo completo de **WarToolsAI** por palabra clave o dominio sin necesidad de tenerlas todas cargadas en su contexto inicial.
* **Input:** `{ query: string, domain?: string, includeDisabled?: boolean }`
* **Output:** `{ results: Array<{ name: string, domain: string, enabled: boolean, summary: string }> }`

#### Issue #48 · `doc.extract_tables`
* **Dominio:** `doc` · **Prioridad:** `P4 - Avanzada` · **Dependencias:** Parser HTML/Markdown
* **Descripción:** Extrae tablas desde texto Markdown o HTML y las convierte en arreglos JSON estructurados con cabeceras normalizadas.
* **Input:** `{ content: string, format: "markdown" | "html" }`
* **Output:** `{ tables: Array<{ headers: string[], rows: object[] }>, tableCount: number }`

#### Issue #49 · `doc.to_markdown_report`
* **Dominio:** `doc` · **Prioridad:** `P4 - Avanzada` · **Dependencias:** Ninguna
* **Descripción:** Ensambla un reporte profesional en Markdown a partir de secciones estructuradas (título, resumen ejecutivo, tablas de datos, hallazgos y metadatos de generación).
* **Input:** `{ title: string, summary?: string, sections: Array<{ heading: string, body: string, table?: object[] }> }`
* **Output:** `{ markdown: string, charCount: number }`

#### Issue #50 · `trace.log_event`
* **Dominio:** `trace` · **Prioridad:** `P4 - Avanzada` · **Dependencias:** Store de sesión / Sink opcional
* **Descripción:** Registra un hito estructurado de auditoría (`level`, `step`, `message`, `metadata`) con timestamp exacto dentro de la ejecución actual para exportar trazas limpias al finalizar el flujo.
* **Input:** `{ step: string, message: string, level?: "info" | "warn" | "error", metadata?: object, sessionId?: string }`
* **Output:** `{ recorded: true, timestamp: string, eventCount: number }`

---

## 6. Convención de Respuesta Estándar de Todas las Herramientas

Toda herramienta en **C#**, **Python** y **TypeScript** devuelve un sobre (*envelope*) uniforme para que tanto el agente como el código anfitrión manejen éxitos y errores de manera consistente:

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

En caso de error controlado (por ejemplo, herramienta apagada, dominio no autorizado o esquema inválido):

```json
{
  "ok": false,
  "tool": "fs.read_file",
  "data": null,
  "error": {
    "code": "SANDBOX_PATH_DENIED",
    "message": "La ruta solicitada sale del directorio raíz permitido (fsRoot).",
    "recoverable": true
  },
  "meta": {
    "durationMs": 0,
    "truncated": false
  }
}
```

---

## 7. Pipeline CI/CD y Sincronización Multi-Registro

1. **Manifiesto Único (`spec/registry-manifest.json`):** Define el nombre exacto, descripción, prioridad, parámetros y esquema de salida de las 50+ herramientas.
2. **Validación de Paridad Automática:** Antes de cualquier release, el CI verifica que los paquetes de **.NET**, **Python** y **TypeScript** implementen exactamente las mismas herramientas y pasen los contratos compartidos en `spec/contracts/`.
3. **Publicación Sincronizada:** Al crear un tag `vX.Y.Z`, GitHub Actions publica simultáneamente en **NuGet** (`WarlockCode.WarToolsAI`), **PyPI** (`warlockcode-wartools-ai`) y **npm** (`@warlockcode/wartools-ai`).