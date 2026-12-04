# Changelog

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
