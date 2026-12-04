# Envelope y códigos de error

Toda llamada, en cualquier SDK y por MCP, devuelve el mismo envelope:

```jsonc
{
  "ok": false,
  "tool": "kv.get",
  "data": null,                  // salida de la herramienta cuando ok es true
  "error": { "code": "TOOL_DISABLED", "message": "...", "recoverable": false },
  "meta": { "durationMs": 1, "truncated": false }
}
```

`meta` también puede traer `approvalId` y `approvalExpiresAt` (approval gate) y `callsUsed` / `callsRemaining` (budget guard), `cacheHit` / `attempts` ([reintentos e idempotencia](retry-idempotency.md)). La salida se limita a `maxOutputChars`; si se corta, `meta.truncated` es `true`.

## Códigos de error

Runtime y políticas:

| Código | Significado |
| :--- | :--- |
| `TOOL_DISABLED` | La herramienta no está habilitada. No se ejecuta. |
| `TOOL_NOT_FOUND` | Nombre de herramienta desconocido. |
| `INVALID_INPUT` | La entrada no cumple el esquema. |
| `APPROVAL_REQUIRED`, `APPROVAL_PENDING`, `APPROVAL_DENIED`, `APPROVAL_EXPIRED`, `APPROVAL_MISMATCH`, `APPROVAL_INVALID` | Ver [approval gate](approval-gate.md). |
| `BUDGET_EXCEEDED` | Se alcanzó un límite de llamadas, por herramienta o de costo. Ver [budget guard](budget-guard.md). |
| `RATE_LIMITED`, `UPSTREAM_UNAVAILABLE` | Fallos transitorios de `web.*` (HTTP 429, 502/503/504); se reintentan con opt-in. Ver [reintentos e idempotencia](retry-idempotency.md). |
| `EXECUTION_ERROR`, `TIMEOUT` | La herramienta falló o excedió el tiempo. |

Seguridad (ver [modelo de seguridad](security-model.md)): `SANDBOX_PATH_DENIED`, `DOMAIN_NOT_ALLOWED`, `PRIVATE_NETWORK_BLOCKED`, `UNSUPPORTED_PROTOCOL`, `REDIRECT_ERROR`, `TOO_MANY_REDIRECTS`, `DNS_RESOLUTION_FAILED`.

Específicos de herramienta: `INVALID_TIMEZONE`, `FILE_NOT_FOUND`, `FILE_EXISTS`, `INVALID_JSON_RESPONSE`, `HTTP_REQUEST_FAILED`, `INVALID_REGEX`, `EXPRESSION_ERROR`, `DIVISION_BY_ZERO`, `UNSUPPORTED_UNIT`, `INVALID_JWT`, `MISSING_TEMPLATE_VARIABLES`, `REPAIR_FAILED`, `PATCH_CONFLICT`, `INPUT_TOO_LARGE`, `STEP_NOT_FOUND`, `CHECKPOINT_NOT_FOUND`.

Los casos de referencia están en `spec/contracts/*.json`.
