# Presets y presupuesto de tokens

Por defecto (`preset: "none"`, `enable: []`), WarToolsAI expone **0 herramientas** (`0` tokens de esquema inyectados en el contexto del LLM).

| Preset | Herramientas activas | Selectores | Caso de uso previsto |
| :--- | :---: | :--- | :--- |
| `none` | 0 | `[]` | Línea base estricta de desactivación por defecto |
| `minimal` | 9 | `time.now`, `time.diff`, `time.add`, `time.convert_tz`, `kv.set`, `kv.get`, `kv.delete`, `kv.list`, `catalog.search` | Agentes ligeros con estado |
| `agent-core` | 16 | 4 herramientas de tiempo, 5 herramientas de kv (`kv.set`, `kv.get`, `kv.delete`, `kv.list`, `kv.incr`), 4 herramientas de scratchpad, `state.checkpoint`, `catalog.search`, `trace.log_event` | Planificación, memoria, checkpoints y trazabilidad |
| `research` | 14 | `time.now`, 4 herramientas web, 6 herramientas de texto (`text.chunk`, `text.regex_extract`, `text.count_tokens_approx`, `text.diff`, `text.redact_pii`, `text.template_render`), 2 herramientas de documentos, `security.url_inspect` | Pipelines web y de documentos protegidos |
| `data-ops` | 16 | 5 herramientas json, 3 herramientas csv, 3 herramientas math, `validate.batch_rules`, 2 herramientas crypto, 2 herramientas encoding | Transformación y validación de datos deterministas |

El contenido de los presets es una **lista explícita y congelada de nombres de herramientas** en `spec/registry-manifest.json` (`selectors` contiene nombres exactos, nunca globs). Las herramientas añadidas más adelante nunca entran implícitamente en un preset existente. Las entradas de `enable` que tú defines siguen aceptando `*`, `<domain>.*` y nombres exactos.

Cada suite de pruebas de los SDK comprueba que cada lista congelada es igual a la expansión previa al congelamiento por globs registrada en `spec/unit/preset-legacy.json`, de modo que `minimal`, `agent-core` y `data-ops` son exactamente las herramientas a las que se resolvían antes del congelamiento.

**Congelamiento de `research`.** La etiqueta anterior decía 13 herramientas, pero sus selectores (`time.now`, `web.*`, `text.*`, `doc.*`, `security.url_inspect`) se resolvían a 14 antes de que `text.apply_patch` (#56) entrara implícitamente a través de `text.*`. El preset congelado mantiene exactamente esas 14 herramientas (el comportamiento se conserva); para añadir `text.apply_patch` usa `enable: ["text.apply_patch"]`.
