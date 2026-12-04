# Envelope and error codes

Every call, in every SDK and over MCP, returns the same envelope:

```jsonc
{
  "ok": false,
  "tool": "kv.get",
  "data": null,                  // tool output when ok is true
  "error": { "code": "TOOL_DISABLED", "message": "...", "recoverable": false },
  "meta": { "durationMs": 1, "truncated": false }
}
```

`meta` may also carry `approvalId` and `approvalExpiresAt` (approval gate) and `callsUsed` / `callsRemaining` (budget guard), `cacheHit` / `attempts` ([retry and idempotency](retry-idempotency.md)). Output is capped at `maxOutputChars`; when cut, `meta.truncated` is `true`.

## Error codes

Runtime and policy:

| Code | Meaning |
| :--- | :--- |
| `TOOL_DISABLED` | The tool is not enabled. It does not run. |
| `TOOL_NOT_FOUND` | Unknown tool name. |
| `INVALID_INPUT` | Input does not match the tool schema. |
| `APPROVAL_REQUIRED`, `APPROVAL_PENDING`, `APPROVAL_DENIED`, `APPROVAL_EXPIRED`, `APPROVAL_MISMATCH`, `APPROVAL_INVALID` | See [approval gate](approval-gate.md). |
| `BUDGET_EXCEEDED` | A call, per-tool or cost limit was hit. See [budget guard](budget-guard.md). |
| `RATE_LIMITED`, `UPSTREAM_UNAVAILABLE` | Transient `web.*` failures (HTTP 429, 502/503/504); retried when opted in. See [retry and idempotency](retry-idempotency.md). |
| `EXECUTION_ERROR`, `TIMEOUT` | The tool failed or timed out. |

Security (see [security model](security-model.md)): `SANDBOX_PATH_DENIED`, `DOMAIN_NOT_ALLOWED`, `PRIVATE_NETWORK_BLOCKED`, `UNSUPPORTED_PROTOCOL`, `REDIRECT_ERROR`, `TOO_MANY_REDIRECTS`, `DNS_RESOLUTION_FAILED`.

Tool-specific: `INVALID_TIMEZONE`, `FILE_NOT_FOUND`, `FILE_EXISTS`, `INVALID_JSON_RESPONSE`, `HTTP_REQUEST_FAILED`, `INVALID_REGEX`, `EXPRESSION_ERROR`, `DIVISION_BY_ZERO`, `UNSUPPORTED_UNIT`, `INVALID_JWT`, `MISSING_TEMPLATE_VARIABLES`, `REPAIR_FAILED`, `PATCH_CONFLICT`, `INPUT_TOO_LARGE`, `STEP_NOT_FOUND`, `CHECKPOINT_NOT_FOUND`.

The authoritative cases live in `spec/contracts/*.json`.
