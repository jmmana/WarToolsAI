<div align="center">

<img src="docs/assets/wartoolsai-banner.svg" width="100%" alt="WarToolsAI by WarlockCode — Modular, Default-Off tool runtime for AI agents">

<br/>

[![License: MIT](https://img.shields.io/badge/License-MIT-37a78d?style=flat-square)](LICENSE)
[![Tools: 50/50 Implemented in Node/TS](https://img.shields.io/badge/Node%2FTS%20Workbench-50%2F50%20Tools-37a78d?style=flat-square)](docs/roadmap.md)
[![Runtime: Node.js 22 + TypeScript](https://img.shields.io/badge/Runtime-Node.js%2022%20%2B%20TypeScript-5d71bf?style=flat-square)](WarToolsAI.md)
[![Policy: Default-Off](https://img.shields.io/badge/Security-Zero--By--Default-1e293b?style=flat-square)](docs/security-model.md)
[![GitHub issues](https://img.shields.io/github/issues/jmmana/WarToolsAI?style=flat-square&color=5d71bf)](https://github.com/jmmana/WarToolsAI/issues)

**Modular, Default-Off tool runtime and 50-tool specification for AI agents.**  
Zero unrequested schemas in your prompt. Deterministic JSON envelopes. Sandboxed by design.

[English](README.md) · [Español](README.es.md) · [Architecture](docs/architecture.md) · [Roadmap (50 Issues)](docs/roadmap.md) · [Presets](docs/presets.md) · [Security Model](docs/security-model.md) · [Handoff Notes](IMPLEMENTATION_HANDOFF.md)

</div>

---

## Why WarToolsAI?

Most agent toolkits and MCP servers expose dozens of tools at startup. Dumping 40–50 tool definitions into a model's context window degrades tool-selection accuracy, burns schema tokens on every turn, and widens the security blast radius.

**WarToolsAI** solves this with a **Zero-By-Default (`defaultState: "off"`)** architecture:

- **Explicit Opt-In Only:** The registry starts with **0 active tools**. Host applications enable only what an agent actually needs—by preset (`agent-core`), domain wildcard (`time.*`, `kv.*`), or exact tool name (`time.now`).
- **Lazy Schema Exposure:** Only enabled tools are exported via `getToolDefinitions()` or `/api/tools/definitions`, keeping prompt context lean and predictable.
- **Deterministic Response Envelopes:** Every invocation—success, validation error, disabled tool, or sandbox block—returns the same `{ ok, tool, data, error, meta }` structure without unhandled exceptions.
- **Sandboxed Execution by Default:** Filesystem access is canonicalized inside `./workspace`, outbound HTTP requires explicit domain allowlists plus SSRF/DNS checks, and math evaluation uses a dedicated AST parser without `eval`.

---

## Architecture Overview

```mermaid
flowchart LR
    Host["Host / AI Agent"] --> Policy["Activation Policy (Default-Off)"]
    Catalog["50-Tool Catalog (P0–P4)"] --> Policy
    Policy --> Registry["Active Tool Registry"]
    Registry --> Defs["Export Active Schemas"]
    Registry --> Dispatch["Validation & Security Guardrails"]
    Dispatch --> Handler["Deterministic Tool Handler"]
    Handler --> Envelope["{ ok, tool, data, error, meta }"]
```

---

## Implementation Status

| Deliverable | Status | Scope & Notes |
| --- | --- | --- |
| **Technical Specification & Contracts** | Design Ready | Full 50-issue design, presets, and security model ([WarToolsAI.md](WarToolsAI.md)); `spec/registry-manifest.json` & `spec/contracts/` pending |
| **Interactive Workbench (Node.js / TS)** | **Running Prototype (50 / 50)** | Express API + React playground in `server/wartoolsEngine.ts` (in-memory session + `./workspace` FS) |
| **npm Standalone Package (`@warlockcode/wartools-ai`)** | Pending (`packages/node`) | Decoupled ESM/CJS + `.d.ts`, pluggable `KvStore`, trace sink, and automated contract tests |
| **MCP Server (`stdio` / HTTP SSE)** | Pending | `npx @warlockcode/wartools-ai --enable ...` exposing only enabled tools |
| **Python SDK (`warlockcode-wartools-ai`)** | Pending (`packages/python`) | PyPI distribution (`Python >= 3.10`, `py.typed`, Pydantic v2) passing shared contracts |
| **.NET SDK (`WarlockCode.WarToolsAI`)** | Pending (`packages/dotnet`) | NuGet distribution (`net8.0`, `net9.0`, `netstandard2.0`) passing shared contracts |
| **CI Parity & Contract Suite** | Pending | `.github/workflows/ci-*.yml` and `scripts/sync-manifest.py` |

---

## Quick Start

### 1. Run the Interactive Workbench & API

```bash
npm install
npm run dev
```

The Express + Vite workbench boots on **`http://0.0.0.0:3000`** with four integrated modules:

1. **Catalog** — Browse all 50 tools (`P0`–`P4`), toggle presets/domains/individual tools, and track schema token savings in real time.
2. **Playground** — Execute any tool with JSON inputs, inspect the `{ ok, tool, data, error, meta }` envelope, and monitor live session state (`KV`, `Scratchpad`, `Checkpoints`, `Traces`).
3. **Configuration** — Tune security boundaries (`fsRoot`, `httpAllowDomains`, `maxOutputChars`, `timeoutMs`) and export `wartools.config.json`, CLI/env flags, or SDK snippets.
4. **Documentation** — Read all repository specifications and architecture diagrams rendered directly inside the app.

Available scripts:

```bash
npm run build   # Compile production frontend bundle (Vite)
npm run lint    # Run ESLint + strict TypeScript check (tsc --noEmit)
npm start       # Serve production build via Express on port 3000
```

### 2. Test the Default-Off Runtime via HTTP

Calling a disabled tool under `preset: "none"` returns a controlled `TOOL_DISABLED` error instead of executing:

```bash
curl -s -X POST http://localhost:3000/api/tools/execute \
  -H "Content-Type: application/json" \
  -d '{"tool":"time.now","input":{"timezone":"America/Bogota"},"config":{"preset":"none","enable":[]}}'
```

Enabling the tool explicitly executes the handler and returns the standard envelope:

```bash
curl -s -X POST http://localhost:3000/api/tools/execute \
  -H "Content-Type: application/json" \
  -d '{"tool":"time.now","input":{"timezone":"America/Bogota"},"config":{"preset":"none","enable":["time.now"]}}'
```

### HTTP API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/catalog` | Returns metadata, signatures, and schemas for all 50 tools |
| `POST` | `/api/tools/definitions` | Returns JSON schemas exclusively for tools active under the provided `config` |
| `POST` | `/api/tools/execute` | Validates activation policy + inputs, executes the tool, and returns `WarToolEnvelope` |
| `GET` | `/api/session` | Inspects active session `kv`, `scratchpad`, `checkpoints`, and `traces` |
| `POST` | `/api/session/reset` | Clears in-memory session state |
| `GET` | `/api/docs` / `/api/docs/:docId` | Lists and serves repository Markdown documentation |

---

## Explicit Opt-In & Presets

Configure active capabilities through `wartools.config.json`, presets, or explicit selectors:

```json
{
  "defaultState": "off",
  "enable": ["time.now", "kv.get", "kv.set", "scratchpad.*"],
  "security": {
    "fsRoot": "./workspace",
    "httpAllowDomains": ["example.com", "api.github.com"],
    "maxOutputChars": 16000,
    "timeoutMs": 10000
  }
}
```

| Preset | Enabled Selectors | Best For |
| --- | --- | --- |
| `none` | *(none — 0 tools)* | Default state. Strict manual opt-in. |
| `minimal` | `time.now`, `kv.get`, `kv.set`, `scratchpad.add_note` | Lightweight assistants needing time awareness and quick notes. |
| `agent-core` | `time.*`, `scratchpad.*`, `kv.*` | Multi-step autonomous agents with persistent plans and KV state. |
| `research` | `time.now`, `web.*`, `text.chunk`, `scratchpad.*` | Allowlisted web extraction, chunking, and structured synthesis. |
| `data-ops` | `json.*`, `csv.*`, `text.*`, `math.*` | Deterministic JSON/CSV transformation and exact numerical computation. |

---

## Complete 50-Tool Catalog (`P0`–`P4`)

All 50 tools from [docs/roadmap.md](docs/roadmap.md) are implemented in `server/wartoolsEngine.ts` and cataloged in `src/shared/catalog.ts`:

| Priority | Count | Domains & Tools |
| --- | --- | --- |
| **P0 · Agent Core** | 12 / 12 | `time.now`, `time.diff`, `time.add`, `time.convert_tz` · `kv.set`, `kv.get`, `kv.delete`, `kv.list` · `scratchpad.set_plan`, `scratchpad.update_step`, `scratchpad.add_note`, `scratchpad.get_workspace` |
| **P1 · Web & Structured Data** | 12 / 12 | `web.fetch_markdown`, `web.fetch_json`, `web.extract_links`, `web.extract_metadata` · `json.query`, `json.repair`, `json.validate`, `json.diff` · `text.chunk`, `text.regex_extract`, `text.count_tokens_approx`, `text.diff` |
| **P2 · Math, CSV & Files** | 14 / 14 | `math.eval`, `math.stats`, `math.convert_unit` · `csv.parse`, `csv.summarize`, `csv.filter_aggregate` · `fs.list_dir`, `fs.read_file`, `fs.write_file`, `fs.search_text` · `kv.incr` · `text.redact_pii`, `text.template_render` · `json.flatten` |
| **P3 · Crypto, Validation & Security** | 8 / 8 | `crypto.hash`, `crypto.uuid` · `encoding.base64`, `encoding.jwt_inspect` · `security.scan_prompt_injection`, `security.url_inspect` · `validate.batch_rules` · `state.checkpoint` |
| **P4 · Catalog, Docs & Tracing** | 4 / 4 | `catalog.search` · `doc.extract_tables`, `doc.to_markdown_report` · `trace.log_event` |

---

## Standard Response Envelope

Success responses and controlled errors share a single predictable contract:

```json
{
  "ok": true,
  "tool": "time.now",
  "data": {
    "iso": "2026-12-01T19:30:00-05:00",
    "unixMs": 1796171400000,
    "date": "2026-12-01",
    "time": "19:30:00",
    "weekday": "Tuesday",
    "timezone": "America/Bogota"
  },
  "error": null,
  "meta": {
    "durationMs": 1,
    "truncated": false
  }
}
```

```json
{
  "ok": false,
  "tool": "fs.read_file",
  "data": null,
  "error": {
    "code": "SANDBOX_PATH_DENIED",
    "message": "Requested path escapes the configured fsRoot (./workspace).",
    "recoverable": true
  },
  "meta": {
    "durationMs": 1,
    "truncated": false
  }
}
```

---

## Security & Guardrails

- **Default-Off Policy Gate:** Activation is verified before dispatching any tool handler (`TOOL_DISABLED`).
- **Sandboxed Filesystem (`./workspace`):** `fs.*` operations resolve paths with `fs.realpath` and block `../` traversal or symlink escapes (`SANDBOX_PATH_DENIED`).
- **SSRF & Domain Allowlists:** `web.*` tools reject unapproved hosts (`DOMAIN_NOT_ALLOWED`), inspect resolved DNS records against private/loopback IP ranges (`PRIVATE_NETWORK_BLOCKED`), validate redirects hop-by-hop, and enforce `timeoutMs`.
- **Safe Expression & Template Engines:** `math.eval` evaluates arithmetic via a recursive-descent AST parser (zero `eval`/`Function`), and `text.template_render` performs pure `{{variable}}` substitution without code execution.
- **Advisory Defensive Tools:** Built-in `text.redact_pii` (with Luhn card check), `security.url_inspect`, and `security.scan_prompt_injection` help sanitize untrusted inputs.

See [docs/security-model.md](docs/security-model.md) and [SECURITY.md](SECURITY.md).

---

## Repository Structure

```text
WarToolsAI/
├── docs/
│   ├── assets/wartoolsai-banner.svg   # Vector hero banner
│   ├── architecture.md                # Runtime architecture & flow
│   ├── presets.md                     # Official opt-in presets
│   ├── roadmap.md                     # 50-issue checklist (P0–P4)
│   └── security-model.md              # Sandboxing & network rules
├── server/
│   └── wartoolsEngine.ts              # Deterministic 50-tool runtime & session store
├── src/
│   ├── shared/                        # Canonical catalog, presets, and TypeScript types
│   ├── components/                    # Catalog, Playground, Configuration, and Docs views
│   └── App.tsx                        # Main workbench application
├── server.ts                          # Express + Vite server (port 3000)
├── workspace/                         # Sandboxed fsRoot directory for fs.* tools
├── WarToolsAI.md                      # Complete Spanish technical specification
├── IMPLEMENTATION_HANDOFF.md          # Detailed implementation inventory & GitHub handoff
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

---

## Contributing & License

Contributions for standalone language packages (`.NET`, `Python`, `npm`), MCP transports, and shared contract tests are welcome. Please review [CONTRIBUTING.md](CONTRIBUTING.md) and pick an open target from [docs/roadmap.md](docs/roadmap.md).

Released under the [MIT License](LICENSE) by **WarlockCode**.
