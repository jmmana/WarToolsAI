# Changelog

## 1.1.0 - 2026-12-07

- New tool `kv.search`: keyword search over stored keys and values, ranked (key match 2, value match 1 per term, all terms required), with snippets and a limit (default 10, max 50). Read-only, identical in TypeScript, Python and .NET.
- 63 tools across 19 domains.

## 1.0.0 - 2026-12-05

First stable release. The tool contract (names, inputs, outputs, error codes and the envelope) is now covered by the shared contract tests and changes only with a major version.

- 62 tools across 19 domains, identical in TypeScript, Python and .NET.
- Runtime: approval gate, budget guard, retry with backoff and idempotency cache, secret vault.
- Stores: JSON file, in-memory and SQLite (`WarlockCode.WarToolsAI.Sqlite`, `node:sqlite`).
- MCP server over stdio and HTTP SSE; listed in the official MCP Registry as `io.github.jmmana/wartoolsai`.
- Docker image: `ghcr.io/jmmana/wartools-ai`.
- Documentation site: https://jmmana.github.io/WarToolsAI/


All notable changes. Versions are identical across npm, PyPI and NuGet.

## 0.1.4 - 2026-12-04
- MCP Registry entry (`server.json`), ownership markers and registry publish job.
- `security.redact_secrets`, `SecretVault` with `restore_secrets`/`vault_clear`, `RedactingTraceSink`.
- Runtime: retry with backoff and idempotency cache.

## 0.1.3 - 2026-12-04
- PyPI and NuGet packages work outside the repo checkout; one-line install in the README.
- `SqliteKvStore` for Node, Python and .NET; smoke test for the built packages.

## 0.1.2 - 2026-12-04
- Repository metadata so npm provenance verifies; GitHub Release created after the three registries publish.

## 0.1.1 - 2026-12-03
- Release workflow with Trusted Publishing to npm, PyPI and NuGet (npm already held 0.1.0).

## 0.1.0 - 2026-12-03
- First version: Default-Off tool runtime, MCP server and identical SDKs for Node/TS, Python and .NET, driven by `spec/registry-manifest.json` and shared contracts.
- Budget guard, approval gate, extractive summarizer, log template clustering, loop detector, language detector and further tools; EN/ES documentation site.
