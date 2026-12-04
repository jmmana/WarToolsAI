# Node / TypeScript

```bash
npm i @warlockcode/wartools-ai
```

```ts
import { WarTools, JsonFileKvStore } from '@warlockcode/wartools-ai';

const kit = WarTools.create({
  preset: 'none',
  enable: ['time.now', 'kv.*', 'fs.read_file'],
  security: {
    fsRoot: './workspace',
    httpAllowDomains: ['api.github.com'],
    maxOutputChars: 16000,
    timeoutMs: 10000,
  },
  store: new JsonFileKvStore('./.wartools-store.json'),
});

const res = await kit.execute('time.now', { timezone: 'America/Bogota' });
if (res.ok) console.log(res.data);
else console.error(res.error?.code);
```

- `kit.execute(nombre, entrada)` devuelve un [`WarToolEnvelope`](envelope.md); no lanza excepción por errores de herramienta.
- Las opciones de runtime van en `runtime`: `approval` ([approval gate](approval-gate.md); `kit.approve(id)` / `kit.deny(id)`) y `budget` ([budget guard](budget-guard.md); `kit.budgetUsage()`), `retry` e `idempotency` ([reintentos e idempotencia](retry-idempotency.md)).
- El CLI del servidor MCP es el binario `wartools-ai` del paquete: `npx -y @warlockcode/wartools-ai --preset agent-core`.
