# WarToolsAI

**Dale herramientas a tu agente de IA, pero solo las que tú actives.**

Un runtime de herramientas y servidor [MCP](https://modelcontextprotocol.io) para agentes de IA, con SDK idénticos en TypeScript, Python y .NET.

![WarToolsAI](assets/wartoolsai-banner.svg)

## ¿Qué es?

Un catálogo de **62 utilidades pequeñas y deterministas** para agentes (reloj y zonas horarias, memoria clave-valor, scratchpad de planes, archivos en sandbox, web fetch protegido, JSON/CSV, hashes, detección de prompt injection...). 54 están en el último release (`0.1.2`); mira el [catálogo](catalog.md).

| | Cómo | Úsalo cuando |
| :--- | :--- | :--- |
| **Servidor MCP** | Un comando; Claude Code, Claude Desktop o cualquier cliente MCP ve las herramientas | Quieres herramientas en un cliente existente, sin código |
| **SDK** | `WarTools.create(...)` y `kit.execute(nombre, entrada)` | Construyes tu propio agente o backend |

Ambos exponen las mismas herramientas, entradas, salidas y códigos de error; la paridad la imponen pruebas de contrato compartidas.

## ¿Por qué Default-Off?

Cada esquema de herramienta cuesta tokens en cada petición, y cada herramienta es algo que el modelo puede usar mal. WarToolsAI arranca con **cero herramientas**: nada se registra, se envía al modelo ni se ejecuta hasta que lo habilitas por nombre, glob o [preset](presets.md).

```text
enable: ["time.now", "kv.*"]   ->  6 herramientas expuestas, el resto invisible
preset: "none" (por defecto)   ->  0 herramientas, 0 tokens de esquema
```

Los 54 esquemas publicados juntos suman unos **3,900 tokens**; un preset es una fracción. Una herramienta deshabilitada que se llama devuelve `TOOL_DISABLED` y no se ejecuta.

## Siguientes pasos

- [Empezar](quickstart.md): funcionando en un minuto.
- Guías: [Node/TypeScript](guide-node.md), [Python](guide-python.md), [.NET](guide-dotnet.md).
- [Modelo de seguridad](security-model.md), [approval gate](approval-gate.md), [budget guard](budget-guard.md), [reintentos e idempotencia](retry-idempotency.md).
