# Roadmap & Delivery Status

## Completed Milestones

- **Canonical Specification (`spec/registry-manifest.json`)**: All 50 tools (`#1`–`#50`) across 17 domains and 5 presets defined in one source of truth.
- **Cross-Language Contracts (`spec/contracts/*.json`)**: 17 domain test suites covering happy path, `TOOL_DISABLED`, invalid inputs, `maxOutputChars` truncation, SSRF guards, symlink escapes, persistent KV TTL restarts, and trace sink exports.
- **Node.js / TypeScript Package (`packages/node`)**: `@warlockcode/wartools-ai` built to ESM + CJS + `.d.ts` with `JsonFileKvStore`, `FileTraceSink`, and MCP `stdio` + `HTTP SSE` CLI. Verified 20/20 test suites passing locally.
- **Python Package (`packages/python`)**: `warlockcode-wartools-ai` (`>= 3.10`, `py.typed`, Pydantic v2 schemas) verified locally against all 17 contract suites + MCP `stdio`.
- **.NET Package (`packages/dotnet`)**: `WarlockCode.WarToolsAI` (`net8.0`, `net9.0`, `netstandard2.0`) and `WarlockCode.WarToolsAI.Tests` created with 100% tool parity verified by `scripts/sync-manifest.py`.
- **CI Workflows (`.github/workflows/`)**: `ci-node.yml`, `ci-python.yml`, `ci-dotnet.yml`, and `release-publish.yml` configured.

## Remaining External Actions

- Run `dotnet test packages/dotnet/WarToolsAI.slnx -c Release` in CI or a local machine with the .NET 8/9 SDK (not installed inside AI Studio container).
- Commit and push changes to GitHub (`jmmana/WarToolsAI`) to trigger CI workflows and close Issues `#1`–`#50`.
