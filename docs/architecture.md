# WarToolsAI Architecture

WarToolsAI separates specification, runtime policy, transport, and workbench presentation into four clean layers:

1. **Canonical Spec (`spec/`)**:
   - `spec/registry-manifest.json` defines all 50 tools (`#1`–`#50`), 17 domains, 5 presets, input/output schemas, and schema token estimates.
   - `spec/contracts/<domain>.json` defines language-agnostic test fixtures covering happy paths, `TOOL_DISABLED`, invalid input handling, `maxOutputChars` truncation (`meta.truncated`), SSRF blocking, symlink sandbox escape detection (`SANDBOX_PATH_DENIED`), persistent KV TTL across restarts, and trace sink exports.
2. **Default-Off Policy Engine**:
   - Every runtime (`packages/node`, `packages/python`, `packages/dotnet`) initializes with `preset = "none"` and `enable = []`.
   - Selectors expand `*`, `<domain>.*`, or exact tool names (`time.now`) against the manifest.
3. **Pluggable Persistence & Traceability**:
   - `KvStore` / `IKvStore` supports `MemoryKvStore` and `JsonFileKvStore` (persisting KV entries with `ttlSeconds`, scratchpad state, and checkpoints per `sessionId`).
   - `TraceSink` / `ITraceSink` supports `MemoryTraceSink` and `FileTraceSink` JSONL export.
4. **Transports & Workbench**:
   - Node and Python provide MCP JSON-RPC servers (`stdio`, plus `HTTP SSE` in Node).
   - Root `server.ts` mounts the workbench API (`/api/catalog`, `/api/tools/execute`, `/api/session`, `/api/docs`) delegating directly to `packages/node/src`.
