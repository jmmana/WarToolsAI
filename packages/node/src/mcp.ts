import crypto from 'node:crypto';
import http from 'node:http';
import readline from 'node:readline';
import { isIP } from 'node:net';
import type { WarTools } from './WarTools.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, any>;
}

export async function handleMcpMessage(kit: WarTools, msg: JsonRpcRequest): Promise<Record<string, unknown> | null> {
  const id = msg.id ?? null;

  if (msg.method === 'notifications/initialized') {
    return null;
  }
  if (msg.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }
  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'wartools-ai', version: '0.1.0' },
        capabilities: { tools: {} },
      },
    };
  }
  if (msg.method === 'tools/list') {
    const tools = kit.getToolDefinitions().map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
    return { jsonrpc: '2.0', id, result: { tools } };
  }
  if (msg.method === 'tools/call') {
    const name = String(msg.params?.name ?? '');
    const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Record<string, unknown>;
    const envelope = await kit.execute(name, args);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(envelope) }],
        isError: !envelope.ok,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

export function startMcpStdioServer(kit: WarTools): void {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed) as JsonRpcRequest;
      const response = await handleMcpMessage(kit, msg);
      if (response !== null && msg.id !== undefined) {
        process.stdout.write(JSON.stringify(response) + '\n');
      }
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n',
      );
    }
  });
}

const MAX_BODY_BYTES = 1024 * 1024;
const LOOPBACK_HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

export function isLoopbackBind(host: string): boolean {
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (h === 'localhost') return true;
  const family = isIP(h);
  if (family === 4) return h.split('.')[0] === '127';
  if (family === 6) {
    const groups = expandIPv6(h);
    if (!groups) return false;
    if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true;
    // ::ffff:127.x.y.z (IPv4-mapped)
    return groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff && (groups[6]! >> 8) === 127;
  }
  return false;
}

function expandIPv6(addr: string): number[] | null {
  let a = addr;
  const zone = a.indexOf('%');
  if (zone >= 0) a = a.slice(0, zone);
  const lastColon = a.lastIndexOf(':');
  const tail = a.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (isIP(tail) !== 4) return null;
    const o = tail.split('.').map(Number);
    a = a.slice(0, lastColon + 1) + (((o[0]! << 8) | o[1]!).toString(16)) + ':' + (((o[2]! << 8) | o[3]!).toString(16));
  }
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const all = [...head, ...Array(fill).fill('0'), ...rest].map((g) => parseInt(g, 16));
  return all.length === 8 && all.every((n) => Number.isInteger(n)) ? all : null;
}

export interface McpSseOptions {
  /** Allow binding to a non-loopback host. The server is unauthenticated; default false. */
  allowRemote?: boolean;
}

export function startMcpSseServer(
  kit: WarTools,
  port = 3333,
  host = '127.0.0.1',
  options: McpSseOptions = {},
): Promise<http.Server> {
  const clients = new Map<string, http.ServerResponse>();
  const loopback = isLoopbackBind(host);
  if (!loopback && !options.allowRemote) {
    return Promise.reject(
      new Error(
        `Refusing to bind the unauthenticated MCP SSE server to non-loopback host "${host}". Pass --allow-remote (allowRemote: true) to override.`,
      ),
    );
  }
  if (!loopback) {
    process.stderr.write(
      `WARNING: MCP SSE server bound to non-loopback host "${host}" without authentication; anyone who can reach it can run enabled tools.\n`,
    );
  }
  const boundHost = host.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1');
  const hostAllowed = (hdr: string | undefined): boolean => {
    if (loopback && LOOPBACK_HOST_RE.test(hdr ?? '')) return true;
    if (!hdr) return false;
    let name = hdr.toLowerCase();
    const m = /^(\[[^\]]+\]|[^:]+)(:\d+)?$/.exec(name);
    if (!m) return false;
    name = m[1]!.replace(/^\[(.*)\]$/, '$1');
    return name === boundHost || LOOPBACK_HOST_RE.test(hdr);
  };

  const reject = (res: http.ServerResponse, status: number, message: string): void => {
    res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(JSON.stringify({ error: message }));
  };

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin !== undefined && !LOOPBACK_ORIGIN_RE.test(origin)) return reject(res, 403, 'Forbidden origin');
    if (!hostAllowed(req.headers.host)) return reject(res, 403, 'Forbidden host');

    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/sse') {
      const sessionId = crypto.randomUUID();
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      clients.set(sessionId, res);
      res.write(`event: endpoint\ndata: /messages?sessionId=${sessionId}\n\n`);
      req.on('close', () => clients.delete(sessionId));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/messages') {
      const sessionId = url.searchParams.get('sessionId') ?? '';
      const sseRes = clients.get(sessionId);
      if (!sseRes) return reject(res, 404, 'Unknown session');
      const ctype = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (ctype !== 'application/json') return reject(res, 415, 'Content-Type must be application/json');
      const declared = Number(req.headers['content-length'] ?? 0);
      if (declared > MAX_BODY_BYTES) return reject(res, 413, 'Payload too large');

      const chunks: Buffer[] = [];
      let size = 0;
      let aborted = false;
      req.on('data', (chunk: Buffer) => {
        if (aborted) return;
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          aborted = true;
          chunks.length = 0;
          req.pause();
          reject(res, 413, 'Payload too large');
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', async () => {
        if (aborted) return;
        let msg: JsonRpcRequest;
        try {
          msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) as JsonRpcRequest;
        } catch {
          return reject(res, 400, 'Invalid JSON-RPC payload');
        }
        res.writeHead(202, { 'Content-Type': 'text/plain' });
        res.end('Accepted');
        try {
          const response = await handleMcpMessage(kit, msg);
          if (response !== null && msg.id !== undefined && clients.get(sessionId) === sseRes) {
            sseRes.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
          }
        } catch {
          /* handleMcpMessage reports errors as JSON-RPC responses */
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolve(server);
    });
  });
}
