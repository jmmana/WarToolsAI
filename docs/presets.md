# Presets

Most agents need a small, explicit set of tools. Presets are planned opt-in shortcuts.

| Preset | Selectors |
| --- | --- |
| `none` | None. Default. |
| `minimal` | `time.now`, `kv.get`, `kv.set`, `scratchpad.add_note` |
| `agent-core` | `time.*`, `scratchpad.*`, `kv.*` |
| `research` | `time.now`, `web.*`, `text.chunk`, `scratchpad.*` |
| `data-ops` | `json.*`, `csv.*`, `text.*`, `math.*` |

Domain selectors may include more tools as their domain grows. Use exact names when the agent must have a fixed capability set. Host network and filesystem permissions still apply when a preset enables a tool.
