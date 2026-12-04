# WarToolsAI

**Give your AI agent tools, but only the ones you turn on.**

A tool runtime and [MCP](https://modelcontextprotocol.io) server for AI agents, with identical SDKs for TypeScript, Python and .NET.

![WarToolsAI](assets/wartoolsai-banner.svg)

## What is it?

A catalog of **59 small, deterministic utilities** for agents (clock and timezones, key-value memory, planning scratchpad, sandboxed files, guarded web fetch, JSON/CSV tooling, hashing, prompt-injection scanning...). 54 of them are in the latest release (`0.1.2`); see the [catalog](catalog.md).

| | How | Use it when |
| :--- | :--- | :--- |
| **MCP server** | One command; Claude Code, Claude Desktop or any MCP client sees the tools | You want tools in an existing client, no code |
| **SDK** | `WarTools.create(...)` and `kit.execute(name, input)` | You are building your own agent or backend |

Both expose the same tools, inputs, outputs and error codes; parity is enforced by shared contract tests.

## Why Default-Off?

Every tool schema you send costs tokens on every request, and every tool is something the model can misuse. WarToolsAI starts with **zero tools**: nothing is registered, sent to the model or executable until you enable it by name, glob or [preset](presets.md).

```text
enable: ["time.now", "kv.*"]   ->  6 tools exposed, everything else invisible
preset: "none" (default)       ->  0 tools, 0 schema tokens
```

All 54 released schemas together are roughly **3,900 tokens**; a preset is a fraction of that. A disabled tool that is called returns `TOOL_DISABLED` and does not run.

## Where next

- [Quickstart](quickstart.md): running in one minute.
- Guides: [Node/TypeScript](guide-node.md), [Python](guide-python.md), [.NET](guide-dotnet.md).
- [Security model](security-model.md), [approval gate](approval-gate.md), [budget guard](budget-guard.md), [retry and idempotency](retry-idempotency.md).
