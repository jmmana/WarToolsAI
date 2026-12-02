# `@warlockcode/wartools-ai`

Modular, Default-Off tool runtime and Model Context Protocol (MCP) server for AI agents.

## Installation

```bash
npm install @warlockcode/wartools-ai
```

## Quick Start (Default-Off)

```ts
import { WarTools, JsonFileKvStore } from '@warlockcode/wartools-ai';

const kit = WarTools.create({
  preset: 'none',
  enable: ['time.now', 'kv.*'],
  security: {
    fsRoot: './workspace',
    httpAllowDomains: ['api.github.com'],
    maxOutputChars: 16000,
    timeoutMs: 10000,
  },
  store: new JsonFileKvStore('./.wartools-store.json'),
});

const result = await kit.execute('time.now', { timezone: 'America/Bogota' });
```

## MCP Server CLI

```bash
# Stdio transport (default)
npx wartools-ai --preset agent-core

# HTTP SSE transport
npx wartools-ai --transport sse --port 3333 --enable time.now,kv.*
```
