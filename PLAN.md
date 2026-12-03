# PLAN — WarToolsAI: issues #54–#69 + mejoras a #13 #18 #24 #29 #30 #36 #43 #47 #50

Planificador: opus · 2026-12-03 · Clasificación S/M/L **estimada** (haiku la confirma antes de cada issue, según CLAUDE.md).
Abreviaturas: `N` = `packages/node/src` · `P` = `packages/python/src/warlockcode_wartools_ai` · `D` = `packages/dotnet/src/WarlockCode.WarToolsAI` · `M` = `spec/registry-manifest.json` · `C/x` = `spec/contracts/x.json` · runners: `Tn` = `packages/node/test/contracts.test.mjs`, `Tp` = `packages/python/tests/test_contracts.py`, `Td` = `packages/dotnet/tests/WarlockCode.WarToolsAI.Tests/ContractTests.cs`.

## 0. Hallazgos del código que condicionan el plan

1. **Dispatch monolítico**: `N/WarTools.ts` (`dispatch()`, un `switch` con las 50 tools, 1734 líneas), `P/tools.py` (`dispatch_tool`, cadena de `if`, 1533 líneas), `D/Tools/CoreTools.cs` (`ToolDispatcher` con `switch` → clases por dominio). Cada tool nueva tocaría los mismos 3 archivos → conflictos y cero paralelismo.
2. **`scripts/sync-manifest.py` está cableado** a 50 tools, issues 1..50 contiguos, 17 dominios/contratos, y solo busca nombres en `WarTools.ts`, `tools.py` y `D/Tools/*.cs`. Los 3 runners asertan `17` archivos de contrato. Los ids 54–64 y los dominios nuevos `logs` (#59) y `agent` (#61) lo rompen.
3. **Build CJS**: `packages/node/scripts/build.mjs` renombra `.js→.cjs` solo en el nivel superior de `dist/cjs`; un módulo en subcarpeta (`N/lib/x.ts`) rompe `require`.
4. **Ejecutor sin middleware**: `execute()` (N `WarTools.ts`, P `registry.py`, D `WarTools.cs`) = lookup → enabled → dispatch → sobre. `meta` = `{durationMs, truncated}` en `N/types.ts`, `P/models.py`, `D/Models.cs` y la copia `src/shared/types.ts`.
5. **`sessionId` lo pone el LLM** (viene en el input). Presupuesto/aprobaciones por `sessionId` son falsificables.
6. **`state.checkpoint` restore reemplaza toda la KV de la sesión** → el estado de política (presupuesto, aprobaciones, caché) NO puede vivir en `KvStore`.
7. **Workbench** (`server/wartoolsEngine.ts`) crea un runtime por llamada compartiendo store/traceSink → el estado de política y la bóveda deben ser inyectables.
8. **Política DST ya fijada por contrato** en `time.convert_tz` (`naive_dst_gap` → offset previo; `naive_dst_ambiguous` → primera ocurrencia). #54 la reutiliza.
9. **Contratos existentes que cambian**: `text.diff.unified` (formato sin `@@`, #24); `text.redact_pii.card_luhn/types_filter` (`[REDACTED_*]`, #36); `csv.summarize.types_and_nulls` (`dataEquals` profundo sobre `columns`, #29); `json.repair` devuelve `fixesApplied` (#18 pide `repairsApplied`).
10. **Trampas de paridad**: regex `\d \w \s` (ASCII en JS, Unicode en Py/.NET), grupos con nombre (`(?P<>)` solo Py), lookbehind; índices UTF-16 (JS/.NET) vs code points (Py); `lower()` (sigma final, `İ`); redondeo (`toFixed` vs `round`/`Math.Round` bancarios); `List.Sort` inestable en .NET; JSON (`ensure_ascii`, System.Text.Json escapa no-ASCII); `datetime.fromisoformat` limitado en Py 3.10; CI Node 18/20/22 (`node:sqlite` solo ≥ 22.5).
11. **.NET no tiene servidor MCP**: "paridad MCP" = Node (stdio + SSE) y Python (stdio).

## 1. Orden de desarrollo (lotes)

| Lote | Issues (orden interno) | Por qué aquí |
| :--- | :--- | :--- |
| **L0 Infra** (sin issue propio; abrir issue `chore` o PR con `Refs`) | L0.1 sync + runners v2 + build CJS · L0.2 registro de handlers por dominio (3 SDKs en paralelo) · L0.3 datos compartidos + UnicodeKit | Sin esto todo lo demás choca en 3 archivos y `sync:check` falla con la tool 51. Refactor sin cambio de comportamiento: la suite actual es la red. **Parar aquí para revisión del dueño** (CLAUDE.md). |
| **L1 Texto/diff + quick wins** | #24 → #56 → #18 → #13 | #56 es P1 sin dependencias y valida el registro modular con tools simples; #24 va antes porque #56 consume su formato; #18 y #13 son mejoras independientes y baratas. |
| **L2 Seguridad de contenido** | #60 → #36 → #43 → #50(a) | #60 es P1 y crea PatternEngine + catálogo de secretos que reutilizan #36, #43, la redacción de trazas y #59. Concentra las revisiones opus/fable de contenido sensible. |
| **L3 Runtime/pipeline** | #68 → #66 → #67 → #50(b) | #68 es P1 (base de tools con escritura). Los tres tocan el mismo ejecutor: un único mini-plan opus con el orden de etapas fijado, implementación estrictamente secuencial. #50(b) fija `ToolCallRecord` para #61. |
| **L4 Tiempo + observabilidad** | #55 → #54 → #59 → #61 | #55 crea TimeKit (fechas civiles), #54 añade la parte zonal/DST. #59 necesita PatternEngine (L2); #61 necesita `ToolCallRecord`/`argsHash` (L3). |
| **L5 Text-intelligence** | #58 → #57 → #62 → #63 → #47 | TextKit nace en #58 (tokenizador + BM25), #57 añade segmentador + TF-IDF/coseno, #62 n-gramas de caracteres; #63 son reglas; #47 reutiliza TF-IDF sobre el manifiesto. |
| **L6 Store + datos** | #65 → #64 → #29 → #30 | #64 depende de #65 y de BM25 (L5). #29/#30 comparten módulo csv y helpers estadísticos; #30 abre lectura por ruta (sandbox) y cierra el ciclo. |
| **L7 (fuera de ciclo)** | #69 | Solo diseño opus cuando existan las versiones deterministas (#43, #61, #58, #47) y sus benchmarks; paquetes aparte, nunca en el core. |

## 2. Abstracciones compartidas (construir una vez)

| ID | Abstracción y contenido | Node / Python / .NET | Usan | Lote |
| :--- | :--- | :--- | :--- | :--- |
| A1 | **Registro de handlers + `ToolContext`** (`input, sessionId, security, store, traceSink, catalog, activeTools`, luego `vault`, `policy`). Un módulo por dominio con mapa `nombre → handler`; `tools.py` queda como fachada (`dispatch_tool`, `ToolExecutionError`) para no romper imports. Helpers de red/HTML/sandbox salen a lib (`safeFetchText`, `isPrivateIp`, `htmlToMarkdown`, `resolveSandboxPath`). | `N/tools/index.ts`, `N/tools/<dom>.ts`, `N/lib/{net,html,sandbox}.ts` / `P/handlers/__init__.py`, `P/handlers/<dom>.py`, `P/_lib/{net,html,sandbox}.py` / `D/Tools/ToolRegistry.cs`, `D/Tools/<Dom>Tools.cs` | todos | L0.2 |
| A2 | **Runner de contratos v2** (idéntico en `Tn/Tp/Td`): dominios desde el manifiesto (no `17`), suite no-dominio `C/runtime.json`, `steps[]` con `expect` por paso, `config` pasa claves extra al `create` (p. ej. `runtime`), `expect.metaEquals`, `traceContainsText`/`traceNotContainsText`, paso `approve`, store por env `WARTOOLS_CONTRACT_STORE=memory|json|sqlite`, fixtures HTTP nuevos `/rich`, `/flaky?key=&fail=n`, `/status/{code}`. `sync-manifest.py` v2: ids únicos, dominios = archivos de contrato, ≥3 casos/tool nueva, glob `**/*` por SDK. | `Tn`, `Tp`, `Td`, `scripts/sync-manifest.py`, `packages/node/scripts/build.mjs` (CJS recursivo + `require("../x.js")`) | todos; #13, #60, #66–#68, #65 | L0.1 |
| A3 | **Datos compartidos por codegen**: `spec/data/*.json` → `scripts/gen-shared-data.py` genera constantes; `sync:check` falla si están desactualizadas o si un regex usa construcciones no portables (lookbehind, grupos con nombre, `\d\w\s`, posesivos). Evita empaquetar JSON extra en dist/package-data/contentFiles. | `N/generated/shared-data.ts` / `P/_generated/shared_data.py` / `D/Generated/SharedData.g.cs` | #36 #43 #57 #59 #60 #62 #63 #50 | L0.3 (mecanismo); datasets en su lote |
| A4 | **UnicodeKit/NumKit**: iteración por code point y conversión de offsets (spans en **code points**), `foldCase` = NFKC → lower → NFD sin marcas `Mn` → `ς→σ`, clases de carácter por categoría Unicode (sin regex), `round4(x)=floor(x·1e4+0.5)/1e4`, orden estable con desempate explícito (índice), `jaccard(setA,setB)`. | `N/lib/unicode.ts` / `P/_lib/unicode.py` / `D/Lib/UnicodeKit.cs` | #36 #43 #47 #57–#64 #61 | L0.3 |
| A5 | **UnifiedDiff**: split de líneas preservando EOL (CRLF/LF/mixto), LCS por DP con desempate "borrar antes que insertar" y tope de líneas, hunks con 3 líneas de contexto, parser `@@ -a,b +c,d @@` y `\ No newline at end of file`. | `N/lib/udiff.ts` / `P/_lib/udiff.py` / `D/Lib/UnifiedDiff.cs` | #24 #56 | L1 |
| A6 | **PatternEngine + catálogo**: patrones (`spec/data/secret-patterns.json`, `pii-patterns.json`, `injection-signals.json`) → hallazgos `{type,start,end,value}`; solapes por prioridad → inicio → longitud; validadores (Luhn, rango IPv4, entropía); render `detect_only` / `[REDACTED_X]` (legacy) / `[X_n]` / `<SECRET_n>`; tope de entrada (anti-ReDoS) y `matchTimeout` en .NET. | `N/lib/patterns.ts` / `P/_lib/patterns.py` / `D/Lib/PatternEngine.cs` | #60 #36 #43 #50 #59 | L2 (#60) |
| A7 | **SecretVault + RedactingTraceSink**: bóveda solo en memoria por sesión con TTL; `toJSON`/`__repr__`/`ToString` devuelven `[SecretVault n entries]`; excluida de snapshot, checkpoint, KvStore y trazas. Decorador de `TraceSink` que aplica A6 + valores de la bóveda antes de registrar. | `N/runtime/{vault,redacting-trace-sink}.ts` / `P/runtime/{vault,redacting_trace_sink}.py` / `D/Runtime/{SecretVault,RedactingTraceSink}.cs` | #60 #50 (#68 fase 2) | L2 |
| A8 | **CanonicalJson + `argsHash` + `ToolCallRecord`**: writer propio estilo JCS/RFC 8785 (claves ordenadas por UTF-16, números con formato ES, sin escapar no-ASCII), `argsHash = sha256(canon(args sin sessionId/approvalId))[0:16]`; `ToolCallRecord {tool,argsHash,ok,errorCode?,outputLen,durationMs,timestamp}` = formato de ventana de trazas (#50 ↔ #61). | `N/lib/canonical.ts` / `P/_lib/canonical.py` / `D/Lib/CanonicalJson.cs` | #68 #67 #61 #50 | L3 (#68) |
| A9 | **ExecutionPipeline + PolicyStateStore**: etapas fijas `resolve → enabled → approval → budget.reserve → cache.lookup → retry(dispatch) → budget.commit → cache.store → recorder → envelope`; `ToolExecutionError.transient`; flags por tool en `M` (`sideEffects`, `requiresApproval`); `meta` con campos opcionales aditivos. `PolicyStateStore` (get/set/delete JSON por scope+clave con TTL; memoria por defecto) separado de `KvStore` para que `kv.*`/`state.checkpoint` no puedan tocarlo. | `N/runtime/{pipeline,policy-store,errors}.ts` / `P/runtime/{pipeline,policy_store}.py` / `D/Runtime/{ExecutionPipeline,PolicyStateStore}.cs`; modifica `execute()` y modelos | #68 #66 #67 #50(b) (#60 fase 2) | L3 |
| A10 | **TimeKit**: parseo ISO estricto propio (fecha / fecha-hora con offset; no depender de `fromisoformat` 3.10), aritmética civil (días desde época, bisiestos, weekday ISO 1–7), `zonedLocalToInstant` extraído de `time.convert_tz` con su política DST, `instantToLocal`. | `N/lib/timekit.ts` / `P/_lib/timekit.py` / `D/Lib/TimeKit.cs` (mueve `ResolveTz`) | #55 #54 (+refactor de `time.convert_tz` sin cambio) | L4 |
| A11 | **LogTemplate**: máscaras en orden fijo (timestamps → UUID → IP → hex≥8 → números) reutilizando patrones de A6, tokenización por espacios, agrupación tipo Drain con constantes fijas, orden `count desc, firstIndex asc`. | `N/lib/logtemplate.ts` / `P/_lib/logtemplate.py` / `D/Lib/LogTemplate.cs` | #59 (#61 si se añade `errorCode` a la ventana) | L4 |
| A12 | **TextKit**: tokenizador (A4), stopwords es/en/pt/fr/de/it (`spec/data/stopwords.json`), segmentador de oraciones (`spec/data/abbreviations.json`; decimales, URLs, emails, elipsis), TF-IDF, coseno, BM25 (k1=1.2, b=0.75, IDF `ln(1+(N−n+0.5)/(n+0.5))`), n-gramas de palabra y carácter. Todas las salidas float pasan por `round4`. | `N/lib/textkit.ts` / `P/_lib/textkit.py` / `D/Lib/TextKit.cs` | #58 #57 #62 #63 #47 #64 | L5 (#58) |
| A13 | **Búsqueda en store**: método opcional `search` en `KvStore`/`IKvStore`; por defecto escaneo + BM25 de A12 en el runtime; Sqlite usa FTS5 solo para prefiltrar y re-puntúa con A12 → mismo ranking en todos los stores. **Stats** (cuantil tipo 7, MAD, sesgo poblacional) para csv. | `N/stores.ts`, `P/stores.py`, `D/KvStore.cs`; stats en `N/lib/stats.ts` / `P/_lib/stats.py` / `D/Lib/Stats.cs` | #64 #65 / #29 #30 | L6 |

Reglas para todo el código compartido: sin dependencias nuevas en el core; el orden de claves y empates siempre explícito; floats a 4 decimales con `round4`; regex solo del subconjunto portable con clases explícitas (`[0-9]`, `[A-Za-z]`); spans y límites de longitud en code points.

## 3. Tabla por issue

Todo issue de tool toca además `M` (entrada insertada tras la última tool de su dominio), `C/<dominio>` y el módulo del dominio en los 3 SDKs (`N/tools/<dom>.ts`, `P/handlers/<dom>.py`, `D/Tools/<Dom>Tools.cs`). "Seg." = revisión final opus (fable si opus ya falló).

| # | Item | Cl. | Impl → Rev | Depende de | Archivos específicos | Riesgos | Seg. |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| L0 | Infra (A1–A4) | L | sonnet ×3 (un SDK cada uno) → opus | — | `scripts/sync-manifest.py`, `build.mjs`, `Tn/Tp/Td`, `N/WarTools.ts`→`N/tools/*`, `P/tools.py`→`P/handlers/*`, `D/Tools/*`, `spec/data/`, `scripts/gen-shared-data.py`, `package.json` | refactor grande cubierto solo por contratos; CJS en subcarpetas; compat de imports Py | No |
| 24 | text.diff estándar | M | sonnet → sonnet + opus (contrato público) | L0 | A5, `C/text.json` (actualiza `text.diff.unified`) | cambia la salida actual; O(n·m) → tope | No |
| 56 | text.apply_patch | M | sonnet → sonnet | #24 | A5 (parser) | CRLF/mixto, `\ No newline`, desplazamiento entre hunks, hunks solapados; caso round-trip diff→apply | No |
| 18 | json.repair `repairsApplied` | S | sonnet → haiku (formato PR) | L0 | `C/json.json` | renombrado rompe → añadir `repairsApplied` y mantener `fixesApplied`; saltos de línea literales exigen escáner de strings | No |
| 13 | web.fetch_markdown destilado | M | sonnet → sonnet | L0 (fixture `/rich`) | `N/lib/html.ts` (+P, D), `C/web.json` | métricas en `data` (decisión 1); tablas/código con regex paritaria; no tocar SSRF | No |
| 60 | security.redact_secrets + bóveda | L | opus mini-plan → sonnet → opus | L0 | A6, A7, `spec/data/secret-patterns.json`, `C/security.json`, `N/index.ts`, `P/__init__.py` | falsos positivos (entropía), ReDoS, fuga por snapshot/checkpoint/trazas/excepciones, colisión con `<SECRET_n>` ya presente, aislamiento por sesión | Sí |
| 36 | text.redact_pii mejoras | M | sonnet → opus | #60 | A6, `spec/data/pii-patterns.json`, `C/text.json` | compat `[REDACTED_*]` (numeradas y `mode` opt-in); teléfonos/direcciones es/en vs fechas e ids; spans | Sí |
| 43 | scan_prompt_injection modos/score | L | opus mini-plan → sonnet → opus | #60 | A6, `spec/data/injection-signals.json`, `C/security.json` | falsos positivos (docs, código, textos de seguridad) obligatorios; `riskScore` paritario; `positive_high` debe seguir `high` | Sí |
| 50a | trazas sin secretos | S | (mismo subagente que #60) → opus | #60 | A7, `C/trace.json` | el decorador no debe alterar `eventCount` | Sí |
| 68 | approval gate | L | opus mini-plan (trío #66–68) → sonnet → opus | L0 | A8, A9, `M` (flags), `N/mcp.ts`, `N/cli.ts`, `P/mcp.py`, `src/shared/types.ts`, `server/wartoolsEngine.ts`, `C/runtime.json`, `C/fs.json` (opt-out) | autoaprobación del LLM vía MCP, replay, binding a `argsHash`, TTL, estado compartido en workbench | Sí |
| 66 | budget guard | L | sonnet → opus | #68 | A9, `C/runtime.json` | `sessionId` falsificable → límite global; carrera en Node async (reservar-confirmar); semántica con retry/caché/aprobación; `costFn` no serializable | No |
| 67 | retry + idempotencia | L | sonnet → opus | #66 | A8, A9, `N/lib/net.ts` (+P, D: `RATE_LIMITED`/5xx), `M` (`sideEffects`), `C/runtime.json`, `C/web.json` | nunca reintentar efectos laterales; jitter no determinista (inyectar `sleep`/`random`, contratos con jitter 0); caché con datos sensibles solo en memoria | No |
| 50b | `ToolCallRecord` en trazas | S | (mismo subagente que #67) → sonnet | #67 | A8, A9 | activarlo por defecto rompería `trace.log_event.sink_and_export` → opt-in `traceToolCalls` | No |
| 55 | time.business_days | M | sonnet → sonnet | L0 | A10, `C/time.json` | weekend ISO 1–7, `end` exclusivo/inclusivo, inicio no hábil, `add` negativo, exactamente uno de `end`/`add`, topes | No |
| 54 | time.cron_next | L | opus mini-plan → sonnet → opus | #55 | A10, `C/time.json` | DST (política de `convert_tz` + deduplicar), DOM/DOW en OR (Vixie), búsqueda por campos con horizonte (p. ej. 5 años), 29-feb, `count`≤100, IANA en netstandard2.0, `description` exacta (inglés) | No |
| 59 | logs.cluster_templates | M | sonnet → sonnet | L2 | A11, `C/logs.json` (nuevo), dominio nuevo en `M` | constantes Drain fijas, orden determinista, umbral `isRare`, `maxLines`/`maxClusters`, `<VAR>` según el issue | No |
| 61 | agent.detect_loop | M | sonnet → sonnet + opus (12 features) | #50b | A8, A4 (Jaccard), `C/agent.json` (nuevo), dominio nuevo en `M` | pesos constantes y floats paritarios, prioridad entre patrones, ventana vacía/máx 200, `argsHash` del llamador = el del runtime (documentar A8) | No |
| 58 | text.rerank_chunks | M | sonnet → sonnet + opus (diseño TextKit) | L0 | A12, `docs/benchmarks/rerank.md` | IDF sin negativos, empates, NDCG@5 con dataset propio documentado (licencia) | No |
| 57 | text.summarize_extractive | M | sonnet → sonnet | #58 | A12 (segmentador, TF-IDF), `spec/data/abbreviations.json` | reglas de segmentación paritarias; `maxSentences` > total; `queryBias` | No |
| 62 | text.detect_language | M | sonnet → sonnet | #57 | A12 (n-gramas char), `spec/data/{lang-profiles,stopwords}.json` | textos cortos/mixtos, es vs pt, `und` sin señal, confianza paritaria, urgencia multilingüe | No |
| 63 | doc.detect_type | M | sonnet → sonnet | L0 | `spec/data/doc-signatures.json` | precedencia JSON/YAML/MD/código, 512 code points, `suggestedTool` ∈ catálogo y nunca habilita | No |
| 47 | catalog.search `recommendedTools` | M | sonnet → sonnet | #57 | A12 | nunca habilita (Default-Off); compat de `results` | No |
| 65 | SqliteKvStore | M | sonnet → opus (empaquetado) | L0 | `N/stores-sqlite.ts` + `packages/node/package.json` (`exports./sqlite`), `P/stores_sqlite.py`, `packages/dotnet/src/WarlockCode.WarToolsAI.Sqlite/` + `WarToolsAI.slnx`, `.github/workflows/*.yml` | driver Node (decisión 3), FTS5 ausente → fallback, TTL/limpieza, versión de esquema, CI Node 18/20 | No |
| 64 | kv.search | M | sonnet → opus (interfaz pública) | #65, #58 | A13, `N/stores.ts`, `P/stores.py`, `D/KvStore.cs`, `C/kv.json` | ranking idéntico entre stores, stringificación de valores JSON, `snippet` en code points, TTL expirados fuera | No |
| 29 | csv.summarize perfil | M | sonnet → sonnet | L0 | A13 (stats), `C/csv.json` | cuantil/sesgo/MAD definidos; MAD=0; actualizar `types_and_nulls` (campos nuevos rompen `dataEquals`) | No |
| 30 | csv.filter_aggregate consultas | L | opus mini-plan → sonnet → opus | #29 | `N/lib/sandbox.ts` (+P, D), `C/csv.json` | lectura por ruta = superficie de sandbox; compat del input actual (`filter`, `aggregations`, etiquetas `sum_tokens`, `count_*`); `maxRows` 50; JSON/JSONL | Sí |
| 69 | épica wartools-ml | L | opus (solo diseño) | #43 #61 #58 #47 + benchmarks | paquetes aparte | fuera del core; paridad numérica ONNX; procedencia de etiquetas | — |

## 4. Paralelo vs secuencial

**Carriles paralelos tras L0** (archivos propios disjuntos; solo comparten `M`, docs y exports):

| Carril | Secuencia | Archivos propios |
| :--- | :--- | :--- |
| A Texto | #24 → #56 → #18 → #13 → #58 → #57 → #62 → #63 → #47 | módulos `text`, `json`, `web` (solo `lib/html`), `doc`, `catalog`; A5, A12 |
| B Seguridad | #60 + #50a → #36 → #43 → #59 | módulo `security`, nuevo `logs`; A6, A7, A11 |
| C Runtime | #68 → #66 → #67 + #50b → #61 | `execute()` en los 3 SDKs, modelos/tipos, `mcp`/`cli`, `server/wartoolsEngine.ts`, `lib/net` (retry), nuevo `agent`; A8, A9 |
| D Tiempo/datos | #55 → #54 → #29 → #30 → #65 → #64 (#64 espera a #58) | módulos `time`, `csv`, stores; A10, A13 |

**Secuenciales obligatorios (mismo archivo)**:
- Ejecutor y modelos (`N/WarTools.ts`, `N/types.ts`, `P/registry.py`, `P/models.py`, `D/WarTools.cs`, `D/Models.cs`, `src/shared/types.ts`): L0.2 → #68 → #66 → #67 → #50b.
- Runners `Tn/Tp/Td` y `sync-manifest.py`: solo L0.1. Si un issue necesita algo nuevo, PR propio y secuencial.
- Módulo `text` + `C/text.json`: #24 → #56 → **#36** → #58 → #57 → #62. #36 (carril B) y #24/#56 (carril A) editan funciones distintas del mismo archivo: no en simultáneo; mergear L1 antes de abrir #36.
- `lib/net`: #67 (carril C) y #13 no chocan si L0 separó `net` de `html`.
- A12 TextKit: #58 → #57 → #62 → #47 → #64. A6 PatternEngine: #60 → #36 → #43 → #59. A10: #55 → #54. csv: #29 → #30. Stores: #65 → #64.
- Exports `N/index.ts` y `P/__init__.py` (#60, #68, #65): conflictos triviales, rebase.

**Reglas de merge**: en `M` insertar tras la última tool del dominio y no reformatear (si se conserva `totalTools`, el conflicto es mecánico → haiku). Casos nuevos al final del bloque de su tool en `C/x`. Docs (`README.md`, `README.es.md`, `docs/presets.md`, `docs/roadmap.md`, `docs/architecture.md`, `WarToolsAI.md`) en un solo PR de haiku al cerrar cada lote. Issues S que comparten archivos con otro issue van en el mismo subagente (#50a con #60, #50b con #67).

## 5. Mejoras a issues existentes

| Mejora | Cuándo | Junto con | Compatibilidad |
| :--- | :--- | :--- | :--- |
| #24 text.diff | L1, primero | #56 (mismo subagente, PRs separados) | cambia `text.diff.unified` → contrato actualizado y revisión opus |
| #18 json.repair | L1 | — | `repairsApplied` nuevo, `fixesApplied` se mantiene (deprecado) |
| #13 web.fetch_markdown | L1 | — | métricas en `data.metrics` (decisión 1); fixture `/rich` viene de L0 |
| #36 redact_pii | L2, tras #60 | #60 (catálogo + engine) | etiquetas numeradas y `mode` opt-in; salida por defecto intacta |
| #43 scan_prompt_injection | L2, tras #36 | #60 (engine); #69 después | `flags` se conserva; `mode` por defecto `advisory`; campos nuevos aditivos |
| #50 trace | (a) L2 con #60 · (b) L3 con #67 | #60 / #67, antes de #61 | `traceToolCalls` opt-in; `eventCount` actual intacto |
| #47 catalog.search | L5, último | TextKit | `recommendedTools` solo si llega `message`; nunca habilita |
| #29 csv.summarize | L6 | #30 (mismo módulo) | campos aditivos; se actualiza `types_and_nulls` |
| #30 csv.filter_aggregate | L6, último | #29; sandbox | forma nueva `query` junto a la actual; lectura por ruta con revisión opus |

Conviene hacer cada mejora junto con su issue nuevo cuando comparten abstracción (A5: #24 con #56; A6: #36/#43 con #60; A8: #50 con #61). El resto (#18, #13, #29, #30) son independientes y pueden adelantarse si un carril queda libre.

## 6. Decisiones abiertas para el dueño

1. **`meta` del sobre.** #66/#67 piden `callsUsed`, `callsRemaining`, `cacheHit`, `attempts` en `meta` (y #69 `ml`); CLAUDE.md dice que el sobre no cambia. **Recomiendo** permitir solo campos opcionales aditivos en `meta`, presentes únicamente con la política activa (contratos actuales intactos; `schemaVersion` 1.1.0). Métricas propias de una tool (#13) van en `data`.
2. **Crecimiento implícito de presets.** Los selectores `time.*`, `kv.*`, `text.*` y `doc.*` meterían solas las tools nuevas: `minimal` 9→11, `agent-core` 16→19, `research` 13→18, con etiquetas y docs con conteos erróneos. **Recomiendo** congelar los 5 presets como listas explícitas (superficie estable al actualizar) y añadir presets nuevos opt-in (p. ej. `agent-safety`: `security.redact_secrets`, `security.scan_prompt_injection`, `agent.detect_loop`). Los dominios nuevos `logs` y `agent` quedan sin preset. Se aplica en L0.
3. **SQLite (#65).** **Recomiendo**: Node con `node:sqlite` (sin compilar nativos) como subpath `@warlockcode/wartools-ai/sqlite` con import perezoso y soporte declarado solo para Node ≥ 22.5 (los tests se saltan en 18/20); Python con `sqlite3` de la stdlib en un módulo aparte con import perezoso; .NET en paquete separado `WarlockCode.WarToolsAI.Sqlite` (Microsoft.Data.Sqlite). Sin FTS5 → fallback a escaneo + BM25.
4. **Restaurar secretos (#60).** **Recomiendo** que ninguna tool devuelva secretos al LLM. La restauración sería una sustitución de `<SECRET_n>` en los args dentro del pipeline (L3), solo para tools en una allowlist del host (`secrets.injectInto`) y nunca en outputs ni trazas. Fase 1 (L2): enmascarar + bóveda. Fase 2: tras #68.
5. **Approval gate (#68) y alcance de las políticas.** **Recomiendo** que se aplique por defecto a las tools con `requiresApproval` en el manifiesto (hoy `fs.write_file`) con opt-out explícito `approval: { mode: 'off' }`. La aprobación nunca es una tool visible al LLM: llega por SDK (`approve(id)`), callback del host o prompt del CLI. En MCP el modelo vuelve a llamar con `approvalId` tras la aprobación fuera de banda; el token es de un solo uso y va ligado a `tool + argsHash`. Presupuesto y aprobación usan un scope de instancia/transporte además del `sessionId` del input, que es falsificable.

Decisiones que el plan ya toma (revertibles): codegen para `spec/data` (A3); spans y longitudes en code points; weekend ISO 1–7 en #55; máscara `<VAR>` en #59 como dice el issue; `round4` half-up; descripción de CRON en inglés; contratos de runtime en `C/runtime.json`; `PolicyStateStore` separado de `KvStore`.
