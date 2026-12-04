# Puerta de aprobación (#68)

Las herramientas marcadas con `"requiresApproval": true` en `spec/registry-manifest.json` (hoy: `fs.write_file`) no se ejecutan hasta que un **host** aprueba la llamada. El modelo nunca aprueba nada: no existe ninguna herramienta de aprobación en el catálogo, en `tools/list` ni en MCP. La puerta está activada por defecto (`approval.mode: 'required'`); para desactivarla hay que optar explícitamente con `approval: { mode: 'off' }`.

Orden del pipeline: `resolve → enabled (TOOL_DISABLED tiene prioridad) → approval → dispatch → envelope`.

## Flujo

1. El modelo llama a la herramienta. El runtime responde `ok: false`, `error.code = APPROVAL_REQUIRED`, con `meta.approvalId` y `meta.approvalExpiresAt`.
2. El host aprueba o deniega fuera de banda:
   - SDK: `kit.approve(id)` / `kit.deny(id)` (Node, `Approve`/`Deny` en .NET, `approve`/`deny` en Python).
   - Callback: `runtime.approval.onRequest(req) → true|false` (síncrono o asíncrono en Node y .NET, síncrono en Python). Recibe `{ approvalId, tool, argsHash, expiresAt }`. Una excepción o cualquier valor distinto de `true` significa denegar (fail closed). Cuando hay un callback configurado, no se emite ningún id pendiente.
   - MCP stdio (Node y Python): método JSON-RPC `wartools/approval` con parámetros `{ id, decision: 'approve'|'deny', token }`. Solo existe cuando `WARTOOLS_ADMIN_TOKEN` está definido; en caso contrario devuelve `-32601`. Un token incorrecto devuelve `-32001`.
   - MCP SSE (Node): `POST /approvals/{id}` con `Authorization: Bearer $WARTOOLS_ADMIN_TOKEN` y cuerpo `{ "decision": "approve"|"deny" }`.
   - Workbench: `executeWarTool('workbench/approval', { approvalId, decision }, config)`. Es una operación exclusiva del host y no forma parte del catálogo.
3. El modelo reintenta con **los mismos argumentos** más `approvalId`. El id es de un solo uso y está vinculado a `tool + argsHash + sessionId`. `argsHash` = sha256 del JSON canónico de los argumentos sin `sessionId`/`approvalId`, primeros 16 caracteres hexadecimales; es idéntico en todos los SDK.

Mientras la puerta está activa, `tools/list` añade una propiedad `approvalId` al esquema de entrada de las herramientas controladas y una indicación de reintento en su descripción.

## Códigos de error

| Código | recoverable | Significado |
| :--- | :---: | :--- |
| `APPROVAL_REQUIRED` | sí | No se dio `approvalId`; se creó una aprobación pendiente (`meta.approvalId`, `meta.approvalExpiresAt`). |
| `APPROVAL_PENDING` | sí | El id existe, pero el host todavía no ha decidido. |
| `APPROVAL_DENIED` | no | El host o `onRequest` denegó la llamada, o el callback lanzó una excepción. |
| `APPROVAL_EXPIRED` | sí | Expiró el TTL (por defecto 300000 ms, `approval.ttlMs`). |
| `APPROVAL_MISMATCH` | no | El id pertenece a otra herramienta o a argumentos distintos. |
| `APPROVAL_INVALID` | no | Id desconocido, ya usado (replay) o con un `sessionId` distinto. |

## Configuración

- Node: `WarTools.create({ runtime: { approval: { mode, ttlMs, onRequest }, policyStore, policyScope } })`.
- Python: `WarTools.create(runtime={"approval": {...}, "policyStore": ..., "policyScope": ...})`.
- .NET: `new WarToolsOptions { Runtime = new RuntimeOptions { Approval = new ApprovalOptions { ... }, PolicyStore, PolicyScope } }`.
- CLI: `--approval required|off` (por defecto `required`); la variable de entorno `WARTOOLS_ADMIN_TOKEN` habilita el canal MCP de aprobación fuera de banda.

El estado de las aprobaciones vive en un `PolicyStateStore` (en memoria por defecto), separado de `KvStore`. Nunca aparece en snapshots, checkpoints, `kv.*` ni trazas; restaurar un checkpoint no puede reactivar una aprobación ya usada. Los runtimes que comparten aprobaciones (como el workbench, que crea un runtime por llamada) deben compartir un `policyStore` y un `policyScope` fijo.

Los casos de contrato están en `spec/contracts/runtime.json`. Los runners asignan `config.runtime.approval.onRequest: "approve" | "deny" | "throw"` a un callback del host.
