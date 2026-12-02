import crypto from 'node:crypto';
import http from 'node:http';
import readline from 'node:readline';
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

export function startMcpSseServer(kit: WarTools, port = 3333, host = '127.0.0.1'): Promise<http.Server> {
  const clients = new Map<string, http.ServerResponse>();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${host}:${port}`);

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
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', async () => {
        try {
          const msg = JSON.parse(body) as JsonRpcRequest;
          const response = await handleMcpMessage(kit, msg);
          const sseRes = clients.get(sessionId);
          if (sseRes && response !== null) {
            sseRes.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(response ?? { ok: true }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON-RPC payload' }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => resolve(server));
  });
}
