# Roadmap

> **Current Status (`wartools-dod-v1`):** **0 / 50 issues closed.** All 50 handlers exist today **only as a local demo** inside `server/wartoolsEngine.ts` (Express + React workbench). Under the updated Definition of Done on GitHub Issues `#1`–`#50`, **none** of the issues are complete until the canonical manifest, shared contracts, decoupled multi-language packages, MCP server (`stdio` / `HTTP SSE`), and CI parity tests pass.

---

## Global Definition of Done (`wartools-dod-v1`)

Every issue (`#1`–`#50`) requires **all** of the following before using `Closes #N`:

1. **Canonical Manifest (`spec/registry-manifest.json`):** Single source of truth for `name`, `description`, `priority`, `inputSchema`, and `outputSchema` (currently duplicated in `src/shared/catalog.ts`).
2. **Shared Contracts (`spec/contracts/<domain>.json`):** Happy path, invalid input (`error.code`), output limit (`maxOutputChars`/truncation), disabled tool (`TOOL_DISABLED`), plus domain-specific boundary tests.
3. **Node Package (`packages/node`):** `@warlockcode/wartools-ai` (ESM + CJS + `.d.ts`), decoupled from Express/React, importable as `new WarTools(...)`.
4. **Python Package (`packages/python`):** `warlockcode-wartools-ai` (Python `>= 3.10`, `py.typed`, Pydantic v2) passing shared contracts.
5. **.NET Package (`packages/dotnet`):** `WarlockCode.WarToolsAI` (`net8.0` / `net9.0` / `netstandard2.0`) passing shared contracts.
6. **MCP Server:** Real MCP `stdio` + `HTTP SSE` exposure (`npx @warlockcode/wartools-ai --enable ...`) strictly honoring Default-Off.
7. **Standard Envelope:** Identical `{ ok, tool, data, error, meta: { durationMs, truncated } }` shape across Node, Python, .NET, and MCP.
8. **Automated CI Tests:** `ci-node.yml`, `ci-python.yml`, `ci-dotnet.yml` + `scripts/sync-manifest.py` parity verification.

### Domain-Specific Requirements Added to Issues

- **`kv.*` (`#5`–`#8`, `#35`):** Pluggable `KvStore` interface (in-memory default + persistent SQLite/file backend) respecting `ttlSeconds` across restarts.
- **`scratchpad.*` (`#9`–`#12`):** Persistence via the pluggable store and strict isolation by `sessionId`.
- **`web.*` (`#13`–`#16`):** Identical allowlist/blocklist, private/loopback IP blocking, redirect validation, and timeout behavior tested against a local test HTTP server (no internet dependency).
- **`fs.*` (`#31`–`#34`):** Canonical `fsRoot`, `../` traversal, symlink, and absolute-path escape rejection returning `SANDBOX_PATH_DENIED` across all 3 languages.
- **`security.*` (`#43`, `#44`):** Identical deterministic heuristics/verdicts across .NET/Python/TS with positive and false-positive contract fixtures.
- **`state.checkpoint` (`#46`):** Checkpoints survive process restarts when backed by a persistent store.
- **`trace.log_event` (`#50`):** Configurable trace sink (beyond in-memory buffer) and trace export.

---

## P0 · Agent core (0 / 12 DoD Complete · 12 Workbench Demos)

| Issue | Tool | Domain | Current State |
| --- | --- | --- | --- |
| [#1](https://github.com/jmmana/WarToolsAI/issues/1) | `time.now` | `time` | Open — Workbench handler only (DoD pending) |
| [#2](https://github.com/jmmana/WarToolsAI/issues/2) | `time.diff` | `time` | Open — Workbench handler only (DoD pending) |
| [#3](https://github.com/jmmana/WarToolsAI/issues/3) | `time.add` | `time` | Open — Workbench handler only (DoD pending) |
| [#4](https://github.com/jmmana/WarToolsAI/issues/4) | `time.convert_tz` | `time` | Open — Workbench handler only (DoD pending) |
| [#5](https://github.com/jmmana/WarToolsAI/issues/5) | `kv.set` | `kv` | Open — Workbench handler only (needs pluggable `KvStore`) |
| [#6](https://github.com/jmmana/WarToolsAI/issues/6) | `kv.get` | `kv` | Open — Workbench handler only (needs pluggable `KvStore`) |
| [#7](https://github.com/jmmana/WarToolsAI/issues/7) | `kv.delete` | `kv` | Open — Workbench handler only (needs pluggable `KvStore`) |
| [#8](https://github.com/jmmana/WarToolsAI/issues/8) | `kv.list` | `kv` | Open — Workbench handler only (needs pluggable `KvStore`) |
| [#9](https://github.com/jmmana/WarToolsAI/issues/9) | `scratchpad.set_plan` | `scratchpad` | Open — Workbench handler only (needs persistent `sessionId` store) |
| [#10](https://github.com/jmmana/WarToolsAI/issues/10) | `scratchpad.update_step` | `scratchpad` | Open — Workbench handler only (needs persistent `sessionId` store) |
| [#11](https://github.com/jmmana/WarToolsAI/issues/11) | `scratchpad.add_note` | `scratchpad` | Open — Workbench handler only (needs persistent `sessionId` store) |
| [#12](https://github.com/jmmana/WarToolsAI/issues/12) | `scratchpad.get_workspace` | `scratchpad` | Open — Workbench handler only (needs persistent `sessionId` store) |

## P1 · Web and structured data (0 / 12 DoD Complete · 12 Workbench Demos)

| Issue | Tool | Domain | Current State |
| --- | --- | --- | --- |
| [#13](https://github.com/jmmana/WarToolsAI/issues/13) | `web.fetch_markdown` | `web` | Open — Workbench handler only (needs local HTTP contract tests) |
| [#14](https://github.com/jmmana/WarToolsAI/issues/14) | `web.fetch_json` | `web` | Open — Workbench handler only (needs local HTTP contract tests) |
| [#15](https://github.com/jmmana/WarToolsAI/issues/15) | `web.extract_links` | `web` | Open — Workbench handler only (needs local HTTP contract tests) |
| [#16](https://github.com/jmmana/WarToolsAI/issues/16) | `web.extract_metadata` | `web` | Open — Workbench handler only (needs local HTTP contract tests) |
| [#17](https://github.com/jmmana/WarToolsAI/issues/17) | `json.query` | `json` | Open — Workbench handler only (DoD pending) |
| [#18](https://github.com/jmmana/WarToolsAI/issues/18) | `json.repair` | `json` | Open — Workbench handler only (DoD pending) |
| [#19](https://github.com/jmmana/WarToolsAI/issues/19) | `json.validate` | `json` | Open — Workbench handler only (DoD pending) |
| [#20](https://github.com/jmmana/WarToolsAI/issues/20) | `json.diff` | `json` | Open — Workbench handler only (DoD pending) |
| [#21](https://github.com/jmmana/WarToolsAI/issues/21) | `text.chunk` | `text` | Open — Workbench handler only (DoD pending) |
| [#22](https://github.com/jmmana/WarToolsAI/issues/22) | `text.regex_extract` | `text` | Open — Workbench handler only (DoD pending) |
| [#23](https://github.com/jmmana/WarToolsAI/issues/23) | `text.count_tokens_approx` | `text` | Open — Workbench handler only (DoD pending) |
| [#24](https://github.com/jmmana/WarToolsAI/issues/24) | `text.diff` | `text` | Open — Workbench handler only (DoD pending) |

## P2 · Math, tabular data and files (0 / 14 DoD Complete · 14 Workbench Demos)

| Issue | Tool | Domain | Current State |
| --- | --- | --- | --- |
| [#25](https://github.com/jmmana/WarToolsAI/issues/25) | `math.eval` | `math` | Open — Workbench handler only (DoD pending) |
| [#26](https://github.com/jmmana/WarToolsAI/issues/26) | `math.stats` | `math` | Open — Workbench handler only (DoD pending) |
| [#27](https://github.com/jmmana/WarToolsAI/issues/27) | `math.convert_unit` | `math` | Open — Workbench handler only (DoD pending) |
| [#28](https://github.com/jmmana/WarToolsAI/issues/28) | `csv.parse` | `csv` | Open — Workbench handler only (DoD pending) |
| [#29](https://github.com/jmmana/WarToolsAI/issues/29) | `csv.summarize` | `csv` | Open — Workbench handler only (DoD pending) |
| [#30](https://github.com/jmmana/WarToolsAI/issues/30) | `csv.filter_aggregate` | `csv` | Open — Workbench handler only (DoD pending) |
| [#31](https://github.com/jmmana/WarToolsAI/issues/31) | `fs.list_dir` | `fs` | Open — Workbench handler only (needs symlink/escape contracts) |
| [#32](https://github.com/jmmana/WarToolsAI/issues/32) | `fs.read_file` | `fs` | Open — Workbench handler only (needs symlink/escape contracts) |
| [#33](https://github.com/jmmana/WarToolsAI/issues/33) | `fs.write_file` | `fs` | Open — Workbench handler only (needs symlink/escape contracts) |
| [#34](https://github.com/jmmana/WarToolsAI/issues/34) | `fs.search_text` | `fs` | Open — Workbench handler only (needs symlink/escape contracts) |
| [#35](https://github.com/jmmana/WarToolsAI/issues/35) | `kv.incr` | `kv` | Open — Workbench handler only (needs pluggable `KvStore`) |
| [#36](https://github.com/jmmana/WarToolsAI/issues/36) | `text.redact_pii` | `text` | Open — Workbench handler only (DoD pending) |
| [#37](https://github.com/jmmana/WarToolsAI/issues/37) | `text.template_render` | `text` | Open — Workbench handler only (DoD pending) |
| [#38](https://github.com/jmmana/WarToolsAI/issues/38) | `json.flatten` | `json` | Open — Workbench handler only (DoD pending) |

## P3 · Integrity, validation and agent security (0 / 8 DoD Complete · 8 Workbench Demos)

| Issue | Tool | Domain | Current State |
| --- | --- | --- | --- |
| [#39](https://github.com/jmmana/WarToolsAI/issues/39) | `crypto.hash` | `crypto` | Open — Workbench handler only (DoD pending) |
| [#40](https://github.com/jmmana/WarToolsAI/issues/40) | `crypto.uuid` | `crypto` | Open — Workbench handler only (DoD pending) |
| [#41](https://github.com/jmmana/WarToolsAI/issues/41) | `encoding.base64` | `encoding` | Open — Workbench handler only (DoD pending) |
| [#42](https://github.com/jmmana/WarToolsAI/issues/42) | `encoding.jwt_inspect` | `encoding` | Open — Workbench handler only (DoD pending) |
| [#43](https://github.com/jmmana/WarToolsAI/issues/43) | `security.scan_prompt_injection` | `security` | Open — Workbench handler only (needs cross-language heuristic contracts) |
| [#44](https://github.com/jmmana/WarToolsAI/issues/44) | `security.url_inspect` | `security` | Open — Workbench handler only (needs cross-language heuristic contracts) |
| [#45](https://github.com/jmmana/WarToolsAI/issues/45) | `validate.batch_rules` | `validate` | Open — Workbench handler only (DoD pending) |
| [#46](https://github.com/jmmana/WarToolsAI/issues/46) | `state.checkpoint` | `state` | Open — Workbench handler only (needs persistent store support) |

## P4 · Catalog, documents and traces (0 / 4 DoD Complete · 4 Workbench Demos)

| Issue | Tool | Domain | Current State |
| --- | --- | --- | --- |
| [#47](https://github.com/jmmana/WarToolsAI/issues/47) | `catalog.search` | `catalog` | Open — Workbench handler only (DoD pending) |
| [#48](https://github.com/jmmana/WarToolsAI/issues/48) | `doc.extract_tables` | `doc` | Open — Workbench handler only (DoD pending) |
| [#49](https://github.com/jmmana/WarToolsAI/issues/49) | `doc.to_markdown_report` | `doc` | Open — Workbench handler only (DoD pending) |
| [#50](https://github.com/jmmana/WarToolsAI/issues/50) | `trace.log_event` | `trace` | Open — Workbench handler only (needs configurable sink + export) |
