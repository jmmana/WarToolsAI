# Presets & Token Budget

By default (`preset: "none"`, `enable: []`), WarToolsAI exposes **0 tools** (`0` schema tokens injected into the LLM context).

| Preset | Tools Active | Selectors | Intended Use Case |
| :--- | :---: | :--- | :--- |
| `none` | 0 | `[]` | Strict Default-Off baseline |
| `minimal` | 9 | `time.now`, `time.diff`, `time.add`, `time.convert_tz`, `kv.set`, `kv.get`, `kv.delete`, `kv.list`, `catalog.search` | Lightweight stateful agents |
| `agent-core` | 16 | 4 time tools, 5 kv tools (`kv.set`, `kv.get`, `kv.delete`, `kv.list`, `kv.incr`), 4 scratchpad tools, `state.checkpoint`, `catalog.search`, `trace.log_event` | Planning, memory, checkpoints, and tracing |
| `research` | 13 | 4 web tools, 6 text tools (`text.chunk`, `text.regex_extract`, `text.count_tokens_approx`, `text.diff`, `text.redact_pii`, `text.template_render`), 2 doc tools, `security.url_inspect` | Guarded web & document pipelines |
| `data-ops` | 16 | 5 json tools, 3 csv tools, 3 math tools, `validate.batch_rules`, 2 crypto tools, 2 encoding tools | Deterministic data transformation & validation |

Preset contents are **frozen explicit tool-name lists** in `spec/registry-manifest.json` (`selectors` holds exact tool names, never globs). Tools added later never join an existing preset implicitly. Your own `enable` entries still accept `*`, `<domain>.*` and exact names.

Each SDK test suite checks that every frozen list equals the pre-freeze glob expansion recorded in `spec/unit/preset-legacy.json`, so `minimal`, `agent-core` and `data-ops` are exactly the tools they resolved to before the freeze.

**`research` reconciliation (owner review requested).** The preset label always advertised 13 tools, but its glob selectors had drifted: `text.apply_patch` (#56) joined only through the old `text.*` glob, which is exactly the implicit growth this freeze prevents. A draft of this change also listed `time.now`, which brought the list to 15. The frozen preset keeps the advertised 13 tools: `web.*`, the six pre-#56 `text.*` tools, `doc.*` and `security.url_inspect`. To add the two tools back, use `enable: ["time.now", "text.apply_patch"]`. If the owner prefers a different 13 or a new count, change the manifest list, its label and `spec/unit/preset-legacy.json` together.
