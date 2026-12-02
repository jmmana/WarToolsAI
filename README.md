<div align="center">

<img src="docs/assets/wartoolsai-banner.svg" width="100%" alt="WarToolsAI by WarlockCode">

[![License: MIT](https://img.shields.io/badge/License-MIT-37a78d)](LICENSE)
[![Status: TS/Node Workbench Active](https://img.shields.io/badge/Workbench-50%2F50%20Tools%20Implemented-37a78d)](docs/roadmap.md)
[![Runtime: Node.js 22 + TypeScript](https://img.shields.io/badge/Runtime-Node.js%2022%20%2B%20TS-5d71bf)](WarToolsAI.md)
[![GitHub issues](https://img.shields.io/github/issues/jmmana/WarToolsAI)](https://github.com/jmmana/WarToolsAI/issues)

**Modular, Default-Off tool runtime and specification for AI agents.**

[English](README.md) · [Español](README.es.md) · [Roadmap](docs/roadmap.md) · [Architecture](docs/architecture.md) · [Security Model](docs/security-model.md) · [Contribute](CONTRIBUTING.md)

</div>

---

## Overview

Loading dozens of unrequested tool schemas into an agent's context window degrades tool-selection accuracy, increases token overhead per turn, and expands the attack surface. **WarToolsAI** enforces a **Zero-By-Default (`defaultState: "off"`)** architecture across 50 deterministic tools organized by domain (`domain.action`).

No tool is exposed or executable unless explicitly opted in via preset, domain wildcard (`time.*`), or exact tool name (`time.now`). Every invocation returns a uniform, predictable JSON envelope (`ok`, `tool`, `data`, `error`, `meta`) so host applications and agents handle successes, disabled tools, and validation failures consistently.

---

## Current Implementation Status

| Component | Status | Notes |
| --- | --- | --- |
| **Technical Specification & Contracts** | Complete | Full 50-issue architecture, presets, and security model ([WarToolsAI.md](WarToolsAI.md)) |
| **TypeScript / Node.js Runtime & Workbench** | Implemented (50 / 50) | All 50 tools (#01–#50), Default-Off policy, session store, sandboxed FS, and web UI |
| **MCP Server (`stdio` / HTTP SSE)** | Planned | Planned transport layer over the active registry |
| **Python SDK (`warlockcode-wartools-ai`)** | Planned | Target: PyPI (`>= 3.10`, Pydantic v2) |
| **.NET SDK (`WarlockCode.WarToolsAI`)** | Planned | Target: NuGet (`net8.0`, `net9.0`, `netstandard2.0`) |

---

## Quick Start (Workbench & API)

Run the TypeScript/Node.js runtime, interactive 50-tool playground, and documentation browser locally:

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000`. Useful scripts:

```bash
npm run build   # Build production frontend bundle
npm run lint    # Run ESLint + TypeScript typecheck (tsc --noEmit)
npm start       # Run production Express server on port 3000
```

### HTTP API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/catalog` | Return metadata and contracts for all 50 registered tools |
| `POST` | `/api/tools/definitions` | Export JSON schemas strictly for currently enabled tools |
| `POST` | `/api/tools/execute` | Execute a tool against an explicit `config` and return the standard envelope |
| `GET` | `/api/session` | Inspect active KV store, scratchpad plan/notes, checkpoints, and trace log |
| `POST` | `/api/session/reset` | Clear in-memory session state |
| `GET` | `/api/docs/:docId` | Retrieve repository markdown documentation |

---

## Explicit Opt-In & Presets

The registry boots with **0 active tools**. Select capabilities through `wartools.config.json`, environment variables, presets, or explicit tool lists:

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

Available presets (see [docs/presets.md](docs/presets.md)):

| Preset | Selectors | Intended Use Case |
| --- | --- | --- |
| `none` | *(none)* | Default state. Zero tools exposed. |
| `minimal` | `time.now`, `kv.get`, `kv.set`, `scratchpad.add_note` | Lightweight assistants needing clock and short-term notes. |
| `agent-core` | `time.*`, `scratchpad.*`, `kv.*` | Multi-step autonomous agents with persistent session plan and KV state. |
| `research` | `time.now`, `web.*`, `text.chunk`, `scratchpad.*` | Allowlisted web retrieval, chunking, and synthesis. |
| `data-ops` | `json.*`, `csv.*`, `text.*`, `math.*` | Deterministic JSON/CSV transformation and exact arithmetic. |

---

## Tool Catalog (50 / 50 Implemented in Node/TS)

| Priority | Count | Domains & Capabilities | Representative Tools |
| --- | --- | --- | --- |
| **P0** | 12 / 12 | Clock, session KV store, and structured scratchpad | `time.now`, `time.diff`, `kv.set`, `scratchpad.set_plan` |
| **P1** | 12 / 12 | Allowlisted web fetch, JSON utilities, and text processing | `web.fetch_markdown`, `json.repair`, `json.validate`, `text.chunk` |
| **P2** | 14 / 14 | Safe AST math, CSV analytics, sandboxed FS, PII redaction | `math.eval`, `csv.filter_aggregate`, `fs.read_file`, `text.redact_pii` |
| **P3** | 8 / 8 | Hashing, UUIDv7/ULID, JWT inspection, defensive security | `crypto.hash`, `encoding.jwt_inspect`, `security.url_inspect`, `state.checkpoint` |
| **P4** | 4 / 4 | Catalog discovery, table extraction, reporting, and tracing | `catalog.search`, `doc.extract_tables`, `doc.to_markdown_report`, `trace.log_event` |

See the complete issue-by-issue checklist in [docs/roadmap.md](docs/roadmap.md).

---

## Standard Response Envelope

Every tool invocation returns a consistent envelope across success and controlled error states:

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

When a tool is disabled or violates a sandbox boundary, execution fails deterministically without throwing unhandled exceptions:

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

## Architecture & Security

- **Zero-By-Default Enforcement**: Activation policy is checked before every tool dispatch.
- **Filesystem Isolation**: `fs.*` tools canonicalize paths via `realpath` inside `./workspace` and reject traversal (`../`) or symlink escapes.
- **Network & SSRF Controls**: `web.*` tools require explicit `httpAllowDomains` entries, validate DNS resolution against private/loopback IP ranges, enforce hop-by-hop redirect checks, and bound response sizes/timeouts.
- **Safe Expression Evaluation**: `math.eval` uses a dedicated recursive-descent AST parser with zero `eval` or dynamic code execution.

Read the full specifications in [docs/architecture.md](docs/architecture.md) and [docs/security-model.md](docs/security-model.md).

---

## Contributing & License

Review [CONTRIBUTING.md](CONTRIBUTING.md) and pick an open language target or transport task from [docs/roadmap.md](docs/roadmap.md). Report security vulnerabilities privately following [SECURITY.md](SECURITY.md).

Released under the [MIT License](LICENSE) by **WarlockCode**.
