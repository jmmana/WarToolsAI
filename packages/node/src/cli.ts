#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { WarTools } from './WarTools.js';
import { startMcpSseServer, startMcpStdioServer } from './mcp.js';
import { FileTraceSink, JsonFileKvStore } from './stores.js';
import type { PresetName } from './types.js';

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = 'true';
      }
    }
  }
  return args;
}

const flags = parseArgs(process.argv.slice(2));
let fileConfig: Record<string, any> = {};
if (flags.config && fs.existsSync(path.resolve(flags.config))) {
  fileConfig = JSON.parse(fs.readFileSync(path.resolve(flags.config), 'utf-8'));
}

const envEnable = (process.env.WARTOOLS_ENABLE ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const cliEnable = (flags.enable ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const preset = (flags.preset ?? fileConfig.preset ?? 'none') as PresetName;
const enable = [...(Array.isArray(fileConfig.enable) ? fileConfig.enable : []), ...envEnable, ...cliEnable];

const store = flags['store-file'] ? new JsonFileKvStore(flags['store-file']) : undefined;
const traceSink = flags['trace-file'] ? new FileTraceSink(flags['trace-file']) : undefined;

if (flags.approval !== undefined && flags.approval !== 'required' && flags.approval !== 'off') {
  process.stderr.write('--approval must be "required" or "off"\n');
  process.exit(2);
}
const approvalMode = flags.approval === 'off' ? 'off' : 'required';

const kit = WarTools.create({
  runtime: { approval: { mode: approvalMode } },
  preset,
  enable,
  security: {
    ...(fileConfig.security ?? {}),
    ...(flags['fs-root'] || process.env.WARTOOLS_FS_ROOT
      ? { fsRoot: flags['fs-root'] ?? process.env.WARTOOLS_FS_ROOT }
      : {}),
    ...(flags['allow-domains'] || process.env.WARTOOLS_HTTP_ALLOWLIST
      ? {
          httpAllowDomains: (flags['allow-domains'] ?? process.env.WARTOOLS_HTTP_ALLOWLIST ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : {}),
  },
  store,
  traceSink,
});

const transport = flags.transport ?? 'stdio';
if (transport === 'sse') {
  const port = Number(flags.port ?? 3333);
  const host = flags.host ?? '127.0.0.1';
  startMcpSseServer(kit, port, host).then(() => {
    process.stderr.write(`WarToolsAI MCP HTTP SSE listening on http://${host}:${port}/sse\n`);
  });
} else {
  startMcpStdioServer(kit);
}
