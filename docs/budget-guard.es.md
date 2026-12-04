# Guardia de presupuesto (#66)

Opcional: está desactivada cuando `runtime.budget` no está presente. `runtime.budget = { maxCalls?, maxCallsPerTool?: {tool: int}, maxCost?, costFn?(tool, input) -> number }`. Los límites deben ser enteros positivos (`maxCost`: número finito positivo), de lo contrario `create()` lanza una excepción. `costFn` es código del host y nunca proviene de JSON.

Orden del pipeline: `resolve -> enabled -> approval -> budget.reserve -> dispatch -> budget.commit -> envelope`.

- La reserva es síncrona antes del dispatch, así que las llamadas concurrentes no pueden exceder el presupuesto.
- Superar cualquier límite devuelve `BUDGET_EXCEEDED` (recoverable: false) con `meta.callsUsed` / `meta.callsRemaining` (este último solo cuando `maxCalls` está definido).
- Una llamada despachada cuenta aunque la herramienta falle. `TOOL_DISABLED`, las herramientas desconocidas y los resultados `APPROVAL_*` nunca llegan a la reserva.
- Un `costFn` que lanza una excepción o devuelve un número negativo o no finito falla cerrado con `BUDGET_EXCEEDED`.
- El estado vive en el `PolicyStateStore`, indexado por `policyScope` (nunca por el `sessionId` de entrada, que es falsificable), bajo `budget:calls`, `budget:cost`, `budget:tool:<name>`. `kv.*` y `state.checkpoint` no pueden reiniciarlo.
- Los reintentos y los aciertos de caché no consumen presupuesto adicional (ver [reintentos e idempotencia](retry-idempotency.md)).

Uso: `WarTools.budgetUsage()` (Node), `budget_usage()` (Python), `BudgetUsage()` (.NET) devuelven `{callsUsed, callsRemaining?, costUsed}`. Los envelopes exitosos y los denegados incluyen `meta.callsUsed` / `meta.callsRemaining` cuando hay un presupuesto configurado.
