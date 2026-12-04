# Roadmap

## Hecho

- Manifiesto canónico y suites de contrato compartidas (`spec/`), con verificación de paridad en CI.
- SDK Node/TypeScript, Python y .NET, publicados en npm, PyPI y NuGet (`0.1.2`).
- Servidor MCP por stdio (Node, Python) y HTTP SSE (Node).
- Approval gate ([#68](https://github.com/jmmana/WarToolsAI/issues/68)) budget guard ([#66](https://github.com/jmmana/WarToolsAI/issues/66)) y reintentos/idempotencia ([#67](https://github.com/jmmana/WarToolsAI/issues/67)).
- 59 herramientas en `main`, 54 en el último release; mira el [catálogo](catalog.md) para el estado por herramienta.

## Planeado

En los [issues de GitHub](https://github.com/jmmana/WarToolsAI/issues): reintentos con backoff y caché de idempotencia ([#67](https://github.com/jmmana/WarToolsAI/issues/67)), `SqliteKvStore` ([#65](https://github.com/jmmana/WarToolsAI/issues/65)), `kv.search` ([#64](https://github.com/jmmana/WarToolsAI/issues/64)), `security.redact_secrets` ([#60](https://github.com/jmmana/WarToolsAI/issues/60)) y un paquete ML opcional ([#69](https://github.com/jmmana/WarToolsAI/issues/69), solo diseño).
