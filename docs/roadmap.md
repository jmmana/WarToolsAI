# Roadmap

## Done

- Canonical manifest and shared contract suites (`spec/`), with parity checks in CI.
- Node/TypeScript, Python and .NET SDKs, published on npm, PyPI and NuGet (`0.1.2`).
- MCP server over stdio (Node, Python) and HTTP SSE (Node).
- Approval gate ([#68](https://github.com/jmmana/WarToolsAI/issues/68)) budget guard ([#66](https://github.com/jmmana/WarToolsAI/issues/66)) and retry/idempotency ([#67](https://github.com/jmmana/WarToolsAI/issues/67)).
- 60 tools on `main`, 54 of them in the latest release; see the [catalog](catalog.md) for per-tool status.

## Planned

Tracked in [GitHub issues](https://github.com/jmmana/WarToolsAI/issues): retry with backoff and idempotency cache ([#67](https://github.com/jmmana/WarToolsAI/issues/67)), `SqliteKvStore` ([#65](https://github.com/jmmana/WarToolsAI/issues/65)), `kv.search` ([#64](https://github.com/jmmana/WarToolsAI/issues/64)), `security.redact_secrets` ([#60](https://github.com/jmmana/WarToolsAI/issues/60)), and an optional ML package ([#69](https://github.com/jmmana/WarToolsAI/issues/69), design only).
