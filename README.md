<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-dark.svg">
    <img alt="WarToolsAI" src="./docs/assets/logo-light.svg" width="520">
  </picture>

### Give your AI agent tools — but only the ones you turn on.

A tool runtime and [MCP](https://modelcontextprotocol.io) server for AI agents, with identical SDKs for **TypeScript, Python and .NET**. 63 deterministic tools, all **off** until you enable them.

<!-- Header buttons, download cards and the last sections: drawn every hour by .github/workflows/showcase.yml, following https://github.com/jmmana/.github/blob/main/STANDARD.md -->
<a href="https://registry.modelcontextprotocol.io/v0.1/servers?search=wartoolsai"><img alt="MCP Registry" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/button-mcp-registry.svg" height="36"></a>
<a href="https://github.com/jmmana/WarToolsAI/pkgs/container/wartools-ai"><img alt="Docker image" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/button-docker-image.svg" height="36"></a>
<a href="https://jmmana.github.io/WarToolsAI/"><img alt="Docs" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/button-docs.svg" height="36"></a>

<a href="#downloads"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/total-dark.svg"><img alt="Total downloads across PyPI, npm and NuGet" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/total-light.svg"></picture></a>

<a href="https://pepy.tech/projects/warlockcode-wartools-ai"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/pypi-dark.svg"><img alt="PyPI downloads" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/pypi-light.svg"></picture></a>
<a href="https://npm-stat.com/charts.html?package=@warlockcode/wartools-ai&amp;from=2026-12-04"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/npm-dark.svg"><img alt="npm downloads" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/npm-light.svg"></picture></a>
<a href="https://www.nuget.org/packages/WarlockCode.WarToolsAI"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/nuget-dark.svg"><img alt="NuGet downloads" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/nuget-light.svg"></picture></a>

[![CI Node](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-node.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-node.yml)
[![CI Python](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-python.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-python.yml)
[![CI .NET](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-dotnet.yml/badge.svg)](https://github.com/jmmana/WarToolsAI/actions/workflows/ci-dotnet.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)

**English** · [Español](./README.es.md)
</div>

<p align="center"><img src="./docs/assets/demo.gif" alt="WarToolsAI in action: tools/list, time.now works, fs.read_file is refused until you turn it on" width="760"></p>

---

## Start in 1 minute

Nothing to clone. The MCP server runs straight from npm with the `minimal` preset (9 tools: time, a tiny key-value memory and the catalog); everything else stays off.

[![Add to Cursor](https://img.shields.io/badge/Add%20to-Cursor-000000?style=for-the-badge&logo=cursor&logoColor=white)](https://cursor.com/en/install-mcp?name=wartools&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB3YXJsb2NrY29kZS93YXJ0b29scy1haSIsIi0tcHJlc2V0IiwibWluaW1hbCJdfQ==) [![Install in VS Code](https://img.shields.io/badge/Install%20in-VS%20Code-007ACC?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522wartools%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522%2540warlockcode%252Fwartools-ai%2522%252C%2522--preset%2522%252C%2522minimal%2522%255D%257D)

| Client | Do this |
| :--- | :--- |
| **Claude Code** | `claude mcp add wartools -- npx -y @warlockcode/wartools-ai --preset minimal` |
| **Claude Desktop** | Add to `claude_desktop_config.json`: `{"mcpServers": {"wartools": {"command": "npx", "args": ["-y", "@warlockcode/wartools-ai", "--preset", "minimal"]}}}` |
| **Cursor / VS Code** | Use the buttons above |
| **Python (`uvx`)** | `uvx --from warlockcode-wartools-ai wartools-ai --preset minimal` |
| **Docker** | `docker run -i --rm ghcr.io/jmmana/wartools-ai --preset minimal` |

Turn on more tools when you need them: `--preset research`, or `--enable "time.*,fs.read_file" --fs-root ./workspace`. Then try these in your client:

| Paste this | What happens |
| :--- | :--- |
| "What time is it in Tokyo?" | Calls `time.now` |
| "Remember that my deploy day is Friday." | Stores it with `kv.set`; ask again later and `kv.get` brings it back |
| "Which tools do you have?" | `catalog.search` lists only what is enabled |
| "Read the file notes.txt" | Rejected with `TOOL_DISABLED`: `fs.read_file` is off until you enable it |

## Try it before installing

[![WarToolsAI MCP server](https://glama.ai/mcp/servers/jmmana/WarToolsAI/badges/score.svg)](https://glama.ai/mcp/servers/jmmana/WarToolsAI)

The server is listed on [Glama](https://glama.ai/mcp/servers/jmmana/WarToolsAI). There you can browse its tools and see its quality score, and test it online with the [MCP Inspector](https://glama.ai/mcp/inspector).

[![WarToolsAI on mcprush](https://mcprush.com/badge/wartoolsai-mcp/card.svg)](https://mcprush.com/to/wartoolsai-mcp?ref=badge)

Also listed on [mcprush](https://mcprush.com/jmmana/wartoolsai-mcp), with its security grade.

## What is this?

WarToolsAI is a catalog of **63 small, deterministic utilities** for agents (clock and timezones, key-value memory, planning scratchpad, safe file access, web fetch, JSON/CSV tooling, hashing, prompt-injection scanning…). You can use it in two ways:

| | How | Use it when |
| :--- | :--- | :--- |
| **MCP server** | Run one command; Claude Code, Claude Desktop or any MCP client sees the tools | You want tools in an existing agent/client with no code |
| **SDK** | `WarTools.create(...)` + `kit.execute(name, input)` in Node, Python or .NET | You are building your own agent or backend |

Both expose the **same tools, same inputs/outputs and same error codes**; that parity is enforced by shared contract tests, not by convention.

## Why Default-Off?

Most tool servers advertise everything they have. Every tool schema you send costs tokens on every request, and every tool is something the model can misuse.

WarToolsAI starts with **zero tools**. Nothing is registered, serialized into the model's context or executable until you enable it by name, glob or preset:

```text
enable: ["time.now", "kv.*"]        →  6 tools exposed, everything else invisible
preset: "none" (default)            →  0 tools, 0 schema tokens
```

For scale: all the tool schemas together are roughly **3,900 tokens** (`approxSchemaTokens` in the manifest); a typical preset is a fraction of that. A disabled tool that is called anyway returns `TOOL_DISABLED`; it does not run.

## Install

Same version on all three registries. Pick your language:

| Registry | Package | Install | Version |
| :--- | :--- | :--- | :-: |
| **npm** | [`@warlockcode/wartools-ai`](https://www.npmjs.com/package/@warlockcode/wartools-ai) | `npm i @warlockcode/wartools-ai` | ![npm](https://img.shields.io/npm/v/@warlockcode/wartools-ai?label=) |
| **PyPI** | [`warlockcode-wartools-ai`](https://pypi.org/project/warlockcode-wartools-ai/) | `pip install warlockcode-wartools-ai` | ![PyPI](https://img.shields.io/pypi/v/warlockcode-wartools-ai?label=) |
| **NuGet** | [`WarlockCode.WarToolsAI`](https://www.nuget.org/packages/WarlockCode.WarToolsAI) | `dotnet add package WarlockCode.WarToolsAI` | ![NuGet](https://img.shields.io/nuget/v/WarlockCode.WarToolsAI?label=) |


## Quick start

> **Status:** `1.0.0`, published on all three registries: `npm i @warlockcode/wartools-ai` · `pip install warlockcode-wartools-ai` · `dotnet add package WarlockCode.WarToolsAI`.

```bash
git clone https://github.com/jmmana/WarToolsAI.git && cd WarToolsAI
npm ci && npm run build:node
```

### As an MCP server

```bash
# stdio (default), the agent-core preset
node packages/node/dist/esm/cli.js --preset agent-core

# only specific tools
node packages/node/dist/esm/cli.js --enable "time.now,kv.*,fs.read_file" --fs-root ./workspace
```

**Claude Code**

```bash
claude mcp add wartools -- node /absolute/path/WarToolsAI/packages/node/dist/esm/cli.js --preset agent-core
```

**Claude Desktop / any MCP client** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "wartools": {
      "command": "node",
      "args": ["/absolute/path/WarToolsAI/packages/node/dist/esm/cli.js", "--enable", "time.now,kv.*"]
    }
  }
}
```

HTTP SSE transport: `--transport sse --port 3333` (binds to `127.0.0.1` by default).

### As an SDK

<details open>
<summary><b>TypeScript</b></summary>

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
```
</details>

<details>
<summary><b>Python</b> (≥ 3.10)</summary>

```python
from warlockcode_wartools_ai import WarTools, JsonFileKvStore, SecurityConfig

kit = WarTools.create(
    preset="none",
    enable=["time.now", "kv.*"],
    security=SecurityConfig(fs_root="./workspace", http_allow_domains=["api.github.com"]),
    store=JsonFileKvStore("./.wartools-store.json"),
)

res = kit.execute("time.now", {"timezone": "America/Bogota"})
```
</details>

<details>
<summary><b>.NET</b> (net8.0 / net9.0 / netstandard2.0)</summary>

```csharp
using WarlockCode.WarToolsAI;

var kit = WarTools.Create(new WarToolsOptions
{
    Preset = "none",
    Enable = new[] { "time.now", "kv.*" },
    Store = new JsonFileKvStore("./.wartools-store.json")
});

var res = await kit.ExecuteAsync("time.now", new { timezone = "America/Bogota" });
```
</details>

## Optional: SqliteKvStore

A persistent `KvStore` backed by SQLite (namespaces, TTL expiry, optional FTS5 index). It is **not a tool** and never loaded by the core, so the core keeps zero dependencies. All three SDKs share the same on-disk schema (version 1).

| SDK | Import | Driver |
| :--- | :--- | :--- |
| Node | `import { SqliteKvStore } from '@warlockcode/wartools-ai/sqlite'` | built-in `node:sqlite`, Node >= 22.5 (22.5-22.12 needs `--experimental-sqlite`); on Node 18/20 constructing it throws a clear error |
| Python | `from warlockcode_wartools_ai import SqliteKvStore` | stdlib `sqlite3` (lazy import) |
| .NET | `using WarlockCode.WarToolsAI.Sqlite;` | separate package `WarlockCode.WarToolsAI.Sqlite` (Microsoft.Data.Sqlite) |

```ts
const kit = await WarTools.create({ enable: ['kv.*'], store: new SqliteKvStore('./.wartools.db') });
```

If SQLite was built without FTS5, `ftsAvailable` / `fts_available` / `FtsAvailable` is false and search falls back to scan + BM25.


## Use it with LangChain and LlamaIndex

```bash
pip install langchain-wartools          # LangChain BaseTool objects
pip install llama-index-tools-wartools  # LlamaIndex FunctionTool objects
```

```python
from warlockcode_wartools_ai import WarTools
from langchain_wartools import get_wartools_tools

tools = get_wartools_tools(WarTools.create(preset="minimal"))  # only the 9 tools you enabled
```

## Every call returns the same envelope

```jsonc
{
  "ok": true,
  "tool": "time.now",
  "data": { /* tool-specific output */ },
  "error": null,                       // or { "code": "INVALID_INPUT" | "TOOL_DISABLED" | ... }
  "meta": { "durationMs": 1, "truncated": false }
}
```

Output is capped by `maxOutputChars`; when it is cut, `meta.truncated` is `true`.

<!-- catalog:start -->
## Tool catalog and status

**63 tools shipped**, identical in TypeScript, Python and .NET. 0 more tool(s) planned.

| | Meaning |
| :-: | :--- |
| ✅ | Shipped and covered by the shared contract tests |
| 🟡 | Implemented, in review (open pull request) |
| ⏳ | Planned, tracked in an issue |
| 💡 | Idea, design only |

### Shipped tools

| | Tool | Domain | Priority | What it does |
| :-: | :--- | :--- | :-: | :--- |
| ✅ | `time.now` | time | P0 | Return current date/time in ISO-8601, Unix ms, weekday, and requested IANA timezone. |
| ✅ | `time.diff` | time | P0 | Calculate exact elapsed duration between two ISO-8601 timestamps. |
| ✅ | `time.add` | time | P0 | Add or subtract minutes, hours, days, weeks, or months from a base timestamp. |
| ✅ | `time.convert_tz` | time | P0 | Convert a timestamp from one IANA timezone to another. |
| ✅ | `time.business_days` | time | P2 | Count business days between two dates or add/subtract business days, with custom weekend and… |
| ✅ | `time.cron_next` | time | P2 | Compute the next N run times of a 5-field cron expression in an IANA timezone with… |
| ✅ | `kv.set` | kv | P0 | Persist a JSON value under a namespace/key with optional TTL. |
| ✅ | `kv.get` | kv | P0 | Retrieve a previously stored JSON value from a session namespace. |
| ✅ | `kv.delete` | kv | P0 | Delete a key from a KV namespace. |
| ✅ | `kv.list` | kv | P0 | List active non-expired keys in a namespace filtered by prefix. |
| ✅ | `scratchpad.set_plan` | scratchpad | P0 | Initialize or replace the active session execution goal and ordered step checklist. |
| ✅ | `scratchpad.update_step` | scratchpad | P0 | Transition a scratchpad step status and record a concise result summary. |
| ✅ | `scratchpad.add_note` | scratchpad | P0 | Append a tagged working memory note to the session scratchpad. |
| ✅ | `scratchpad.get_workspace` | scratchpad | P0 | Retrieve the full scratchpad plan, step statuses, notes, and completion percentage. |
| ✅ | `web.fetch_markdown` | web | P1 | Fetch an allowlisted HTTP/HTTPS document and convert HTML to clean Markdown. |
| ✅ | `web.fetch_json` | web | P1 | Execute a guarded HTTP GET request and parse the JSON response. |
| ✅ | `web.extract_links` | web | P1 | Extract and resolve anchor links from an allowlisted HTML page. |
| ✅ | `web.extract_metadata` | web | P1 | Extract page title, description, author, publication time, and HTML language metadata. |
| ✅ | `json.query` | json | P1 | Query JSON objects or strings using deterministic dot/bracket JSONPath expressions. |
| ✅ | `json.repair` | json | P1 | Repair malformed JSON output (markdown fences, trailing commas, single quotes, unclosed… |
| ✅ | `json.validate` | json | P1 | Validate a JSON payload against a structural schema and return field-level diagnostics. |
| ✅ | `json.diff` | json | P1 | Compare two JSON objects and report added, removed, and modified keys. |
| ✅ | `text.chunk` | text | P1 | Split long text into bounded chunks by paragraph, sentence, or markdown headings. |
| ✅ | `text.regex_extract` | text | P1 | Extract structured regex matches and capture groups with bounded output. |
| ✅ | `text.count_tokens_approx` | text | P1 | Estimate token count, word count, line count, and character count deterministically. |
| ✅ | `text.diff` | text | P1 | Generate a line-by-line unified diff between original and updated text. |
| ✅ | `text.apply_patch` | text | P1 | Apply a unified diff to text, tolerating line offsets and CRLF; fails atomically with… |
| ✅ | `text.rerank_chunks` | text | P1 | Rerank text chunks against a query with deterministic BM25 (no embeddings, no network). |
| ✅ | `text.detect_language` | text | P3 | Detect the language of a text (en, es, pt, fr, de, it or und) with a confidence score and a… |
| ✅ | `text.summarize_extractive` | text | P2 | Reduce a long text to its N most representative sentences (TF-IDF cosine centrality, optional… |
| ✅ | `logs.cluster_templates` | logs | P3 | Group log lines by template (timestamps, UUIDs, IPs, hex ids and numbers masked as <VAR>) and… |
| ✅ | `agent.detect_loop` | agent | P2 | Detect loops and stagnation in a window of tool calls (blind retry of an error, same call… |
| ✅ | `doc.detect_type` | doc | P2 | Detect document type (json, csv, markdown, html, yaml, code, text, empty) from the first 512… |
| ✅ | `math.eval` | math | P2 | Safely evaluate arithmetic expressions and math functions using a recursive-descent AST. |
| ✅ | `math.stats` | math | P2 | Compute descriptive statistics (count, sum, mean, median, min, max, stdDev, p95). |
| ✅ | `math.convert_unit` | math | P2 | Convert values across length, mass, duration, temperature, and digital storage units. |
| ✅ | `csv.parse` | csv | P2 | Parse delimited CSV/TSV text into typed row objects with pagination. |
| ✅ | `csv.summarize` | csv | P2 | Profile CSV columns, inferred types, null counts, and distinct sample values. |
| ✅ | `csv.filter_aggregate` | csv | P2 | Filter CSV rows and compute grouped count, sum, avg, min, or max aggregations. |
| ✅ | `fs.list_dir` | fs | P2 | List directory entries inside the canonical fsRoot sandbox. |
| ✅ | `fs.read_file` | fs | P2 | Read a file inside fsRoot with optional line range and maxChars limit. |
| ✅ | `fs.write_file` | fs | P2 | Write or update a file safely inside the configured fsRoot sandbox. |
| ✅ | `fs.search_text` | fs | P2 | Search for matching text lines across files inside fsRoot. |
| ✅ | `kv.search` | kv | P2 | Keyword search over stored KV keys and values with ranking and a limit. |
| ✅ | `kv.incr` | kv | P2 | Atomically increment or decrement a numeric counter in a KV namespace. |
| ✅ | `text.redact_pii` | text | P2 | Detect and redact emails, phones, Luhn payment cards, IPv4 addresses, and API secrets. |
| ✅ | `text.template_render` | text | P2 | Render mustache-style templates with strict mode detection for missing variables. |
| ✅ | `json.flatten` | json | P2 | Flatten nested JSON objects to dotted keys or unflatten them back into objects. |
| ✅ | `crypto.hash` | crypto | P3 | Compute SHA-256, SHA-384, or SHA-512 cryptographic digests in hex and base64. |
| ✅ | `crypto.uuid` | crypto | P3 | Generate UUID v4, UUID v7, or ULID identifiers deterministically formatted. |
| ✅ | `encoding.base64` | encoding | P3 | Encode or decode UTF-8 strings using standard or URL-safe Base64. |
| ✅ | `encoding.jwt_inspect` | encoding | P3 | Decode JWT header and claims without signature verification and check expiration. |
| ✅ | `security.scan_prompt_injection` | security | P3 | Scan untrusted text for prompt injection phrases, role impersonation, and hidden Unicode. |
| ✅ | `security.url_inspect` | security | P3 | Inspect a URL for protocol, private/loopback network status, punycode, and query params. |
| ✅ | `security.redact_secrets` | security | P1 | Detect and mask secrets (private keys, cloud/API tokens, JWT, bearer/basic auth, URL… |
| ✅ | `security.restore_secrets` | security | P1 | Restore <SECRET_n> placeholders from the session's in-memory vault (created by… |
| ✅ | `security.vault_clear` | security | P1 | Discard the session's in-memory secret vault; returns how many entries were removed. |
| ✅ | `validate.batch_rules` | validate | P3 | Validate arrays of records against field constraints (required, min, max, email, iso_date… |
| ✅ | `state.checkpoint` | state | P3 | Save, restore, or list named session checkpoints covering KV and scratchpad state. |
| ✅ | `catalog.search` | catalog | P4 | Search WarToolsAI capabilities by keyword, domain, or active policy status. |
| ✅ | `doc.extract_tables` | doc | P4 | Extract structured header/row tables from Markdown or HTML documents. |
| ✅ | `doc.to_markdown_report` | doc | P4 | Compile structured sections and data tables into a formatted Markdown report. |
| ✅ | `trace.log_event` | trace | P4 | Record a structured execution trace event to the configured session trace sink. |

### Planned tools

| | Tool | Domain | What it does | Tracking |
| :-: | :--- | :--- | :--- | :--- |
| | _Nothing pending_ | | | |

### Runtime and store features

| | Feature | What it does | Tracking |
| :-: | :--- | :--- | :--- |
| ✅ | Approval gate (`requiresApproval`) | Single-use approvals bound to tool, arguments and session | [#68](https://github.com/jmmana/WarToolsAI/issues/68) |
| ✅ | Budget guard | Per-session limits on calls, per-tool calls and cost | [#66](https://github.com/jmmana/WarToolsAI/issues/66) |
| ✅ | Retry with backoff + idempotency cache | Safe retries for flaky tools | [#67](https://github.com/jmmana/WarToolsAI/issues/67) |
| ✅ | `SqliteKvStore` | Persistent KV with TTL, namespaces and FTS5 | [#65](https://github.com/jmmana/WarToolsAI/issues/65) |
| 💡 | `wartools-ml` (ONNX models) | Optional separate package | [#69](https://github.com/jmmana/WarToolsAI/issues/69) |

Full schemas live in [`spec/registry-manifest.json`](./spec/registry-manifest.json), the single source of truth.
<!-- catalog:end -->

### Presets

| Preset | Tools | Selectors | For |
| :--- | :---: | :--- | :--- |
| `none` | 0 | — | Strict default |
| `minimal` | 9 | `time.*`, `kv.get/set/delete/list`, `catalog.search` | Light stateful agents |
| `agent-core` | 16 | `time.*`, `kv.*`, `scratchpad.*`, `state.checkpoint`, `catalog.search`, `trace.log_event` | Planning, memory, tracing |
| `research` | 14 | `time.now`, `web.*`, `text.*`, `doc.*`, `security.url_inspect` | Web and document pipelines |
| `data-ops` | 16 | `json.*`, `csv.*`, `math.*`, `validate.batch_rules`, `crypto.*`, `encoding.*` | Deterministic data work |

Presets and `enable` combine; see [`docs/presets.md`](./docs/presets.md).

## Security model

Tools that touch the outside world are fenced by configuration, not by trust in the model:

- **Filesystem (`fs.*`)**: confined to `fsRoot`; path traversal and symlink escapes return `SANDBOX_PATH_DENIED`.
- **Network (`web.*`)**: only domains in `httpAllowDomains` (`DOMAIN_NOT_ALLOWED`); literal and DNS-resolved private, loopback and link-local addresses are blocked (`PRIVATE_NETWORK_BLOCKED`); enforced timeouts.
- **Output limits**: every response is truncated at `maxOutputChars`.
- **MCP over HTTP** binds to loopback unless you pass `--host`.

Details and threat model: [`docs/security-model.md`](./docs/security-model.md). Report vulnerabilities per [`SECURITY.md`](./SECURITY.md).

### CLI configuration

| Flag / env | Purpose |
| :--- | :--- |
| `--preset <name>` | Start from a preset (default `none`) |
| `--enable a,b.*` · `WARTOOLS_ENABLE` | Enable tools by name or glob |
| `--fs-root <dir>` · `WARTOOLS_FS_ROOT` | Sandbox root for `fs.*` |
| `--allow-domains a.com,b.com` · `WARTOOLS_HTTP_ALLOWLIST` | Allowed hosts for `web.*` |
| `--store-file <path>` | Persist `kv.*` to a JSON file |
| `--trace-file <path>` | Write `trace.log_event` records to a file |
| `--config <file.json>` | Same options from a JSON file |
| `--transport stdio\|sse` · `--port` · `--host` | MCP transport |

## How it is built

| Layer | Location |
| :--- | :--- |
| Canonical manifest (tools, schemas, presets) | `spec/registry-manifest.json` |
| Shared contract tests (17 domain suites) | `spec/contracts/*.json` |
| Node / TypeScript SDK + MCP | `packages/node` → `@warlockcode/wartools-ai` |
| Python SDK + MCP (stdio) | `packages/python` → `warlockcode-wartools-ai` |
| .NET SDK | `packages/dotnet` → `WarlockCode.WarToolsAI` |
| Workbench (catalog, playground, policy export) | `apps/workbench/`, `npm run dev` → port 3000 |
| Parity check and CI | `scripts/sync-manifest.py`, `.github/workflows/` |

The three SDKs implement every tool independently and must pass the **same JSON contract suites**; `sync-manifest.py` fails CI if the manifest, contracts or any language drift apart. Architecture: [`docs/architecture.md`](./docs/architecture.md).

## Develop and verify

```bash
npm run sync:check    # manifest ↔ contracts ↔ Node/Python/.NET parity
npm run build:node
npm run test:node     # contracts, CJS, MCP stdio, MCP HTTP SSE
npm run test:python
npm run lint
dotnet test packages/dotnet/WarToolsAI.slnx -c Release
```

## Roadmap

Planned tools and runtime features (approval gates, budget limits, retries, SQLite store, cron/time math, patching…) are tracked in [issues](https://github.com/jmmana/WarToolsAI/issues) and [`docs/roadmap.md`](./docs/roadmap.md). Contributions welcome: see [`CONTRIBUTING.md`](./CONTRIBUTING.md).

## License

[MIT](./LICENSE) © WarlockCode

## Downloads

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/chart-dark.svg"><img alt="Downloads per day" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/chart-light.svg"></picture>

</div>

## Built by

<div align="center">

<a href="https://www.linkedin.com/in/jmmana/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/author-dark.svg"><img alt="Built by Juan Manuel Castillo Pinto" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/author-light.svg"></picture></a>

<a href="https://www.linkedin.com/in/jmmana/"><img alt="LinkedIn" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/linkedin.svg" height="36"></a>
<a href="https://wa.me/573502732433?text=Hi%20Juan%2C%20I%20found%20WarToolsAI%20on%20GitHub"><img alt="WhatsApp" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/whatsapp.svg" height="36"></a>
<a href="https://t.me/WarlockJuan"><img alt="Telegram" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/telegram.svg" height="36"></a>
<a href="mailto:jmmana@gmail.com"><img alt="jmmana@gmail.com" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/email.svg" height="36"></a>
<a href="https://warlockcode.com"><img alt="warlockcode.com" src="https://raw.githubusercontent.com/jmmana/WarToolsAI/badges/website.svg" height="36"></a>

</div>
