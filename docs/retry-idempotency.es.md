# Reintentos y caché de idempotencia (#67)

Dos etapas opcionales del runtime, desactivadas si falta su clave en `runtime`. Nada se reintenta ni se cachea salvo que la tool esté listada en `tools`.

```text
runtime.retry       = { tools, maxAttempts = 3, baseDelayMs = 200, maxDelayMs = 5000, jitter = 0.5, allowSideEffects = false, sleep?, random? }
runtime.idempotency = { tools, ttlMs = 60000, allowSideEffects = false }
```

`tools` es una lista no vacía de nombres exactos, `dominio.*` o `*`. Los valores inválidos (`maxAttempts` fuera de 1..10, `jitter` fuera de 0..1, `ttlMs` <= 0, `tools` vacío) hacen que `create()` lance una excepción. `sleep(ms)` y `random()` son hooks solo del host (nunca vienen de JSON) para probar sin esperar y con `jitter: 0`.

Orden del pipeline: `resolve -> enabled -> approval -> cache.lookup -> budget.reserve -> retry(dispatch) -> budget.commit -> cache.store -> envelope`.

## Reintentos

- Solo se reintentan fallos **transitorios**: `RATE_LIMITED` (HTTP 429), `UPSTREAM_UNAVAILABLE` (502/503/504), `TIMEOUT` y `HTTP_REQUEST_FAILED` de `web.*`. Todo lo demás (validación, sandbox, `INVALID_JSON_RESPONSE`, ...) falla en el primer intento.
- Espera tras el intento fallido `n`: `floor(min(maxDelayMs, baseDelayMs * 2^(n-1)) * (1 - jitter * random()))`. Con `jitter: 0` es totalmente determinista e idéntica en Node, Python y .NET.
- Las tools marcadas `sideEffects` en el manifiesto (`fs.write_file`, `kv.set`, `kv.delete`, `kv.incr`, escrituras de `scratchpad.*`, `state.checkpoint`, `trace.log_event`) nunca se reintentan salvo `allowSideEffects: true`.
- `meta.attempts` aparece en las tools con opt-in, tanto en éxito como en fallo.
- Todo el bucle de reintentos cuenta como una llamada para el [budget guard](budget-guard.md).

## Caché de idempotencia

- Clave: `(sessionId, tool, argsHash)`, con `argsHash` el hash canónico de los args sin `sessionId`/`approvalId` (ver [approval gate](approval-gate.md)). El orden de las claves no importa.
- Solo se cachean resultados exitosos, durante `ttlMs`. Un acierto omite el dispatch y el presupuesto (`meta.cacheHit: true`, sin `meta.attempts`); un fallo de caché en una tool con opt-in informa `meta.cacheHit: false`.
- Los aciertos devuelven una copia independiente; `meta.truncated` se recalcula.
- Las tools `sideEffects` nunca se cachean salvo `allowSideEffects: true`.
- Los valores viven solo en el `PolicyStateStore` (memoria por defecto), nunca en `KvStore`, snapshots, checkpoints ni trazas. Un `policyStore` personalizado que persista también persistirá los resultados cacheados.
- La aprobación se evalúa antes: un resultado cacheado de `fs.write_file` no puede saltarse la compuerta.
