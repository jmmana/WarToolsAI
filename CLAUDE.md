# WarToolsAI — instrucciones para agentes

Runtime Default-Off de herramientas + servidor MCP + SDKs idénticos (Node/TS, Python, .NET). Fuente de verdad: `spec/registry-manifest.json`; contratos compartidos en `spec/contracts/*.json`. Ver `README.md`, `docs/architecture.md` y `CONTRIBUTING.md`.

## Regla: optimizar tokens con niveles de modelo

El agente principal **orquesta**; el trabajo lo hacen subagentes con el modelo más barato capaz de hacerlo bien (parámetro `model` de la herramienta Agent). Objetivo doble: issues terminados que cumplan su DoD y el mínimo gasto de tokens.

### Qué modelo para qué

| Modelo | Úsalo para |
| :--- | :--- |
| **haiku** | Explorar el repo (devolver SOLO rutas + resumen de 5–10 líneas) · clasificar issues S/M/L · correr tests/lint/build y resumir SOLO los fallos (archivo, test, error en 1 línea) · documentación de API ya implementada · cambios mecánicos (renombrados, imports, formato, checklists, changelog) · comprobar formato del PR |
| **sonnet** (por defecto) | Implementar issues S y M · escribir specs, contratos y tests · corregir fallos reportados por haiku · revisar trabajo de haiku |
| **opus** | Planear un lote UNA vez (`docs/internal/PLAN.md`) · diseñar issues L y revisarlos · escalado tras 2 fallos de sonnet · revisión final de P0 y de cambios a contratos/manifiesto públicos |
| **fable** | Último recurso: opus falló en el mismo problema, o revisión de código sensible a seguridad. Nunca en tareas rutinarias |

### Clasificación de cada issue (la hace haiku antes de empezar)

- **S**: una pieza aislada (una tool determinista simple, un patrón, un campo nuevo). → sonnet implementa.
- **M**: varias piezas o integración con lo existente (una tool nueva en los 3 SDKs + MCP, store pluggable). → sonnet; revisión corta de otro sonnet.
- **L**: runtime/middleware (budget, retry/idempotencia, approval gate), sandbox de `fs.*`, red/SSRF de `web.*`, `security.*` (`redact_secrets`, `scan_prompt_injection`), paridad de semántica delicada (CRON/DST). → opus escribe un mini-plan en el issue, sonnet implementa, opus revisa.
- **Seguridad** (sandbox, SSRF, secretos, approval tokens, prompt injection) y cambios al sobre estándar o al esquema del manifiesto → revisión final con opus; fable si opus ya falló.

### Flujo por issue

1. haiku lee el issue y explora: complejidad, archivos a tocar, contratos/tests existentes, dudas. Nada más.
2. El modelo asignado implementa con el MÍNIMO contexto (texto del issue + rutas de haiku). Primero manifiesto y contratos, luego Node, Python y .NET.
3. sonnet escribe los casos de contrato: feliz, `INVALID_INPUT`, límite/truncado, `TOOL_DISABLED` y bordes del issue.
4. haiku ejecuta solo lo afectado y devuelve el resumen de fallos al mismo modelo que implementó.
5. haiku actualiza docs/catálogo y marca el DoD del issue.
6. Revisión según la clasificación. Un commit por issue con el número en el mensaje.

### Escalado

haiku → sonnet → opus → fable. Sube solo tras **2 intentos fallidos** en el mismo nivel; nunca empieces más alto "por si acaso". Si fable falla, documenta el bloqueo en el issue y pasa al siguiente.

### Ahorro de tokens

- Subagentes reciben solo lo que necesitan (nunca el repo entero ni el historial) y devuelven resúmenes cortos, no archivos ni logs completos.
- Ediciones puntuales; no reescribas archivos enteros ni releas lo que acabas de editar.
- Tests afectados mientras iteras; la suite completa una vez al final del lote.
- Subagentes independientes (sin archivos en común) van en paralelo; agrupa issues S que comparten archivos en un solo subagente.
- Sin narración entre llamadas. Al cerrar un lote informa solo: terminados, bloqueados (con motivo) y siguiente lote.
- Para un lote de varios issues: opus genera `docs/internal/PLAN.md` (lotes de 5–10, orden por dependencias, clasificación estimada) y se detiene al terminar el primer lote para revisión.

## Calidad mínima (no negociable aunque cueste tokens)

- **Default-Off**: ninguna tool se registra ni se serializa sin habilitarse; por defecto 0 tools.
- **Paridad**: Node, Python y .NET pasan los mismos contratos con resultados idénticos; el sobre `{ ok, tool, data, error, meta }` no cambia.
- Cada criterio del DoD del issue tiene al menos un caso de contrato.
- Cero dependencias nuevas en el core; lo opcional (SQLite, ML/ONNX) va aparte y con carga perezosa.
- Sin telemetría. Nada de IA obligatoria.
- Los secretos nunca llegan a trazas, logs ni respuestas de debug.
- Licencia MIT; no copies código con licencia incompatible.

## Verificación

```bash
npm run sync:check && npm run build:node && npm run test:node && npm run test:python && npm run lint
dotnet test packages/dotnet/WarToolsAI.slnx -c Release   # si hay SDK de .NET
```

## Git

- Rama desde `main`, un PR enfocado por issue (`Refs #N` hasta cumplir todo el DoD; `Closes #N` al final).
- Mergea en verde con `--squash --delete-branch`; borra ramas y worktrees terminados.
- Commits como `33883620+jmmana@users.noreply.github.com`.

## WarSkills

Use the [WarSkills](https://github.com/jmmana/WarSkills) that fit the task. If this project's own rules differ, this project's rules win.

- **war-token-optimizer**: pick the model and delegate. Haiku explores and checks, Sonnet implements, and Opus is only for a short plan or a final review. Always pass `model` when launching a subagent.
- **war-naming** and **war-reuse-first**: for every new or renamed file, function or variable. Search before writing a new function.
- **war-file-splitter**: when a file grows too large or mixes responsibilities.
- **war-test-triage**: run only the affected tests and summarize failures in a few lines.
- **war-public-ready**: before every push to a public repository and before each release.
- **war-readme** and **war-release**: when changing the README or shipping a version.
- **war-size-budget**, **war-polyglot-sdk** and **war-mcp-server**: when the task is about bundle size, a multi-language SDK or an MCP server.
