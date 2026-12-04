# Arquitectura de WarToolsAI

WarToolsAI separa la especificación, la política del runtime, el transporte y la presentación del workbench en cuatro capas bien definidas:

1. **Especificación canónica (`spec/`)**:
   - `spec/registry-manifest.json` define las 51 herramientas, 17 dominios, 5 presets congelados (listas explícitas de nombres de herramientas), los esquemas de entrada y salida y las estimaciones de tokens de esquema.
   - `spec/contracts/<domain>.json` define accesorios de prueba independientes del lenguaje que cubren casos felices, `TOOL_DISABLED`, manejo de entradas inválidas, truncamiento por `maxOutputChars` (`meta.truncated`), bloqueo SSRF, detección de escape del sandbox por enlaces simbólicos (`SANDBOX_PATH_DENIED`), TTL persistente del KV tras reinicios y exportación de sinks de trazas.
   - `spec/data/*.json` contiene conjuntos de datos compartidos. `python3 scripts/gen-shared-data.py` genera `packages/node/src/generated/shared-data.ts`, `packages/python/src/warlockcode_wartools_ai/_generated/shared_data.py` y `packages/dotnet/src/WarlockCode.WarToolsAI/Generated/SharedData.g.cs`. `--check` (ejecutado por `npm run sync:check` mediante `scripts/sync-manifest.py`) falla cuando están desactualizados o cuando una cadena `pattern`/`regex` usa construcciones no portables (lookbehind, grupos con nombre, `\d \w \s \b`, cuantificadores posesivos, grupos atómicos).
   - `spec/unit/*.json` contiene vectores unitarios compartidos que todos los SDK verifican de forma idéntica (UnicodeKit/NumKit).
2. **Motor de políticas desactivado por defecto**:
   - Cada runtime (`packages/node`, `packages/python`, `packages/dotnet`) se inicializa con `preset = "none"` y `enable = []`.
   - Los presets son listas explícitas y congeladas de nombres de herramientas. Los selectores `enable` del usuario expanden `*`, `<domain>.*` o nombres exactos de herramientas (`time.now`) contra el manifiesto.
3. **Persistencia intercambiable y trazabilidad**:
   - `KvStore` / `IKvStore` admite `MemoryKvStore` y `JsonFileKvStore` (persisten entradas KV con `ttlSeconds`, estado del scratchpad y checkpoints por `sessionId`).
   - `TraceSink` / `ITraceSink` admite `MemoryTraceSink` y la exportación JSONL de `FileTraceSink`.
4. **Transportes y workbench**:
   - Node y Python proporcionan servidores MCP JSON-RPC (`stdio`, y además `HTTP SSE` en Node).
   - `apps/workbench/server.ts` monta la API del workbench (`/api/catalog`, `/api/tools/execute`, `/api/session`, `/api/docs`) delegando directamente en `packages/node/src`.
