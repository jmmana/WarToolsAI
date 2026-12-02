# Roadmap

> **Workbench Status (Node.js / TypeScript):** **50 / 50** tools implemented and executable in the local runtime.  
> **Pending Multi-Runtime Targets:** Standalone npm package packaging, Python SDK (`PyPI`), .NET SDK (`NuGet`), MCP server transport (`stdio` / `HTTP SSE`), and shared cross-language contract suite (`spec/contracts/`).

---

## P0 · Agent core (12 / 12 Implemented in Node/TS)

| Issue | Tool | Domain | Node/TS Workbench | .NET / Python / MCP |
| --- | --- | --- | --- | --- |
| [#1](https://github.com/jmmana/WarToolsAI/issues/1) | `time.now` | `time` | Implemented | Planned |
| [#2](https://github.com/jmmana/WarToolsAI/issues/2) | `time.diff` | `time` | Implemented | Planned |
| [#3](https://github.com/jmmana/WarToolsAI/issues/3) | `time.add` | `time` | Implemented | Planned |
| [#4](https://github.com/jmmana/WarToolsAI/issues/4) | `time.convert_tz` | `time` | Implemented | Planned |
| [#5](https://github.com/jmmana/WarToolsAI/issues/5) | `kv.set` | `kv` | Implemented | Planned |
| [#6](https://github.com/jmmana/WarToolsAI/issues/6) | `kv.get` | `kv` | Implemented | Planned |
| [#7](https://github.com/jmmana/WarToolsAI/issues/7) | `kv.delete` | `kv` | Implemented | Planned |
| [#8](https://github.com/jmmana/WarToolsAI/issues/8) | `kv.list` | `kv` | Implemented | Planned |
| [#9](https://github.com/jmmana/WarToolsAI/issues/9) | `scratchpad.set_plan` | `scratchpad` | Implemented | Planned |
| [#10](https://github.com/jmmana/WarToolsAI/issues/10) | `scratchpad.update_step` | `scratchpad` | Implemented | Planned |
| [#11](https://github.com/jmmana/WarToolsAI/issues/11) | `scratchpad.add_note` | `scratchpad` | Implemented | Planned |
| [#12](https://github.com/jmmana/WarToolsAI/issues/12) | `scratchpad.get_workspace` | `scratchpad` | Implemented | Planned |

## P1 · Web and structured data (12 / 12 Implemented in Node/TS)

| Issue | Tool | Domain | Node/TS Workbench | .NET / Python / MCP |
| --- | --- | --- | --- | --- |
| [#13](https://github.com/jmmana/WarToolsAI/issues/13) | `web.fetch_markdown` | `web` | Implemented | Planned |
| [#14](https://github.com/jmmana/WarToolsAI/issues/14) | `web.fetch_json` | `web` | Implemented | Planned |
| [#15](https://github.com/jmmana/WarToolsAI/issues/15) | `web.extract_links` | `web` | Implemented | Planned |
| [#16](https://github.com/jmmana/WarToolsAI/issues/16) | `web.extract_metadata` | `web` | Implemented | Planned |
| [#17](https://github.com/jmmana/WarToolsAI/issues/17) | `json.query` | `json` | Implemented | Planned |
| [#18](https://github.com/jmmana/WarToolsAI/issues/18) | `json.repair` | `json` | Implemented | Planned |
| [#19](https://github.com/jmmana/WarToolsAI/issues/19) | `json.validate` | `json` | Implemented | Planned |
| [#20](https://github.com/jmmana/WarToolsAI/issues/20) | `json.diff` | `json` | Implemented | Planned |
| [#21](https://github.com/jmmana/WarToolsAI/issues/21) | `text.chunk` | `text` | Implemented | Planned |
| [#22](https://github.com/jmmana/WarToolsAI/issues/22) | `text.regex_extract` | `text` | Implemented | Planned |
| [#23](https://github.com/jmmana/WarToolsAI/issues/23) | `text.count_tokens_approx` | `text` | Implemented | Planned |
| [#24](https://github.com/jmmana/WarToolsAI/issues/24) | `text.diff` | `text` | Implemented | Planned |

## P2 · Math, tabular data and files (14 / 14 Implemented in Node/TS)

| Issue | Tool | Domain | Node/TS Workbench | .NET / Python / MCP |
| --- | --- | --- | --- | --- |
| [#25](https://github.com/jmmana/WarToolsAI/issues/25) | `math.eval` | `math` | Implemented | Planned |
| [#26](https://github.com/jmmana/WarToolsAI/issues/26) | `math.stats` | `math` | Implemented | Planned |
| [#27](https://github.com/jmmana/WarToolsAI/issues/27) | `math.convert_unit` | `math` | Implemented | Planned |
| [#28](https://github.com/jmmana/WarToolsAI/issues/28) | `csv.parse` | `csv` | Implemented | Planned |
| [#29](https://github.com/jmmana/WarToolsAI/issues/29) | `csv.summarize` | `csv` | Implemented | Planned |
| [#30](https://github.com/jmmana/WarToolsAI/issues/30) | `csv.filter_aggregate` | `csv` | Implemented | Planned |
| [#31](https://github.com/jmmana/WarToolsAI/issues/31) | `fs.list_dir` | `fs` | Implemented | Planned |
| [#32](https://github.com/jmmana/WarToolsAI/issues/32) | `fs.read_file` | `fs` | Implemented | Planned |
| [#33](https://github.com/jmmana/WarToolsAI/issues/33) | `fs.write_file` | `fs` | Implemented | Planned |
| [#34](https://github.com/jmmana/WarToolsAI/issues/34) | `fs.search_text` | `fs` | Implemented | Planned |
| [#35](https://github.com/jmmana/WarToolsAI/issues/35) | `kv.incr` | `kv` | Implemented | Planned |
| [#36](https://github.com/jmmana/WarToolsAI/issues/36) | `text.redact_pii` | `text` | Implemented | Planned |
| [#37](https://github.com/jmmana/WarToolsAI/issues/37) | `text.template_render` | `text` | Implemented | Planned |
| [#38](https://github.com/jmmana/WarToolsAI/issues/38) | `json.flatten` | `json` | Implemented | Planned |

## P3 · Integrity, validation and agent security (8 / 8 Implemented in Node/TS)

| Issue | Tool | Domain | Node/TS Workbench | .NET / Python / MCP |
| --- | --- | --- | --- | --- |
| [#39](https://github.com/jmmana/WarToolsAI/issues/39) | `crypto.hash` | `crypto` | Implemented | Planned |
| [#40](https://github.com/jmmana/WarToolsAI/issues/40) | `crypto.uuid` | `crypto` | Implemented | Planned |
| [#41](https://github.com/jmmana/WarToolsAI/issues/41) | `encoding.base64` | `encoding` | Implemented | Planned |
| [#42](https://github.com/jmmana/WarToolsAI/issues/42) | `encoding.jwt_inspect` | `encoding` | Implemented | Planned |
| [#43](https://github.com/jmmana/WarToolsAI/issues/43) | `security.scan_prompt_injection` | `security` | Implemented | Planned |
| [#44](https://github.com/jmmana/WarToolsAI/issues/44) | `security.url_inspect` | `security` | Implemented | Planned |
| [#45](https://github.com/jmmana/WarToolsAI/issues/45) | `validate.batch_rules` | `validate` | Implemented | Planned |
| [#46](https://github.com/jmmana/WarToolsAI/issues/46) | `state.checkpoint` | `state` | Implemented | Planned |

## P4 · Catalog, documents and traces (4 / 4 Implemented in Node/TS)

| Issue | Tool | Domain | Node/TS Workbench | .NET / Python / MCP |
| --- | --- | --- | --- | --- |
| [#47](https://github.com/jmmana/WarToolsAI/issues/47) | `catalog.search` | `catalog` | Implemented | Planned |
| [#48](https://github.com/jmmana/WarToolsAI/issues/48) | `doc.extract_tables` | `doc` | Implemented | Planned |
| [#49](https://github.com/jmmana/WarToolsAI/issues/49) | `doc.to_markdown_report` | `doc` | Implemented | Planned |
| [#50](https://github.com/jmmana/WarToolsAI/issues/50) | `trace.log_event` | `trace` | Implemented | Planned |
