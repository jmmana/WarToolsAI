# Presets & Token Budget

By default (`preset: "none"`, `enable: []`), WarToolsAI exposes **0 tools** (`0` schema tokens injected into the LLM context).

| Preset | Tools Active | Selectors | Intended Use Case |
| :--- | :---: | :--- | :--- |
| `none` | 0 | `[]` | Strict Default-Off baseline |
| `minimal` | 9 | `time.*`, `kv.get`, `kv.set`, `kv.delete`, `kv.list`, `catalog.search` | Lightweight stateful agents |
| `agent-core` | 16 | `time.*`, `kv.*`, `scratchpad.*`, `state.checkpoint`, `catalog.search`, `trace.log_event` | Planning, memory, checkpoints, and tracing |
| `research` | 13 | `time.now`, `web.*`, `text.*`, `doc.*`, `security.url_inspect` | Guarded web & document pipelines |
| `data-ops` | 16 | `json.*`, `csv.*`, `math.*`, `validate.batch_rules`, `crypto.*`, `encoding.*` | Deterministic data transformation & validation |
