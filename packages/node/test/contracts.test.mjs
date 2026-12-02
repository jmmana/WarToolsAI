import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(testDir, '..');
const rootDir = path.resolve(pkgDir, '..', '..');
const contractsDir = path.join(rootDir, 'spec', 'contracts');

const esmPkg = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));
const require = createRequire(import.meta.url);
const cjsPkg = require(path.join(pkgDir, 'dist', 'cjs', 'index.cjs'));

function startLocalTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/article') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html lang="en">
  <head>
    <title>WarTools Article</title>
    <meta name="description" content="Deterministic tool execution" />
    <meta name="author" content="WarlockCode" />
  </head>
  <body>
    <h1>WarTools Article</h1>
    <p>Hello World from local contract server.</p>
    <a href="/docs">Internal Docs</a>
    <a href="https://external.example.org/out">External Link</a>
  </body>
</html>`);
        return;
      }
      if (req.url === '/api/data') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ service: 'wartools', ok: true }));
        return;
      }
      if (req.url === '/slow') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ slow: true }));
          }
        }, 500);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function replacePlaceholders(value, vars) {
  if (typeof value === 'string') {
    let out = value;
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{{${k}}}`, v);
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((item) => replacePlaceholders(item, vars));
  if (value && typeof value === 'object') {
    const res = {};
    for (const [k, v] of Object.entries(value)) {
      res[k] = replacePlaceholders(v, vars);
    }
    return res;
  }
  return value;
}

const { server: localServer, baseUrl: localHttpUrl } = await startLocalTestServer();
test.after(() => {
  localServer.close();
});

const contractFiles = fs.readdirSync(contractsDir).filter((f) => f.endsWith('.json')).sort();
assert.equal(contractFiles.length, 17, 'Expected 17 domain contract files in spec/contracts');

for (const file of contractFiles) {
  const contract = JSON.parse(fs.readFileSync(path.join(contractsDir, file), 'utf-8'));

  test(`Contract Suite [${contract.domain}] (${contract.cases.length} cases)`, async () => {
    for (const c of contract.cases) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wartools-contract-'));
      try {
        const fsRoot = path.join(tmpDir, 'sandbox');
        fs.mkdirSync(fsRoot, { recursive: true });
        const storeFile = path.join(tmpDir, 'store.json');
        const traceFile = path.join(tmpDir, 'trace.jsonl');

        fs.mkdirSync(path.join(tmpDir, 'sandbox2'));
        fs.writeFileSync(path.join(tmpDir, 'sandbox2', 'secret.txt'), 'SECRET_OUTSIDE_SANDBOX', 'utf-8');

        if (c.createSymlinkEscape) {
          // kind: "file" (default) -> outside file, "dir" -> outside dir holding a secret file, "dangling" -> missing outside file
          const kind = c.createSymlinkEscape.kind ?? 'file';
          const linkPath = path.join(fsRoot, c.createSymlinkEscape.linkName);
          if (kind === 'dir') {
            const outsideDir = path.join(tmpDir, 'outside_dir');
            fs.mkdirSync(outsideDir);
            fs.writeFileSync(path.join(outsideDir, 'SECRET_OUTSIDE_SANDBOX.txt'), 'SECRET_OUTSIDE_SANDBOX', 'utf-8');
            fs.symlinkSync(outsideDir, linkPath, 'dir');
          } else if (kind === 'dangling') {
            fs.symlinkSync(path.join(tmpDir, 'outside_missing.txt'), linkPath);
          } else {
            const outsideFile = path.join(tmpDir, 'outside_secret.txt');
            fs.writeFileSync(outsideFile, 'SECRET_OUTSIDE_SANDBOX', 'utf-8');
            fs.symlinkSync(outsideFile, linkPath);
          }
        }

        const buildKit = () =>
          esmPkg.WarTools.create({
            preset: c.config?.preset ?? 'none',
            enable: c.config?.enable ?? [],
            security: {
              ...(c.config?.security ?? {}),
              ...(c.useSandboxFs ? { fsRoot } : {}),
            },
            store: c.persistentStore ? new esmPkg.JsonFileKvStore(storeFile) : undefined,
            traceSink: c.useTraceSink ? new esmPkg.FileTraceSink(traceFile) : undefined,
          });

        let kit = buildKit();
        const vars = { LOCAL_HTTP_URL: localHttpUrl };

        if (Array.isArray(c.setup)) {
          for (const step of c.setup) {
            const setupRes = await kit.execute(step.tool, replacePlaceholders(step.input ?? {}, vars));
            assert.equal(setupRes.ok, true, `Setup ${step.tool} failed in ${c.id}: ${setupRes.error?.message}`);
          }
        }

        if (c.restartInstance) {
          kit = buildKit();
        }

        if (Array.isArray(c.preInput)) {
          for (const step of c.preInput) {
            const preRes = await kit.execute(step.tool, replacePlaceholders(step.input ?? {}, vars));
            assert.equal(preRes.ok, true, `Pre-input ${step.tool} failed in ${c.id}: ${preRes.error?.message}`);
          }
        }

        const res = await kit.execute(c.tool, replacePlaceholders(c.input ?? {}, vars));
        assert.equal(res.ok, c.expect.ok, `${c.id}: expected ok=${c.expect.ok}, got ok=${res.ok} (${res.error?.code}: ${res.error?.message})`);

        if (!c.expect.ok && c.expect.errorCode) {
          assert.equal(res.error?.code, c.expect.errorCode, `${c.id}: errorCode mismatch`);
        }

        if (c.expect.metaTruncated !== undefined) {
          assert.equal(res.meta.truncated, c.expect.metaTruncated, `${c.id}: meta.truncated mismatch`);
        }

        if (c.expect.dataKeys || c.expect.dataEquals || c.expect.dataContains) {
          assert.ok(res.data !== null && typeof res.data === 'object', `${c.id}: expected data to be a non-null object`);
        }

        if (c.expect.dataKeys && res.data && typeof res.data === 'object') {
          for (const key of c.expect.dataKeys) {
            assert.ok(key in res.data, `${c.id}: missing expected key "${key}"`);
          }
        }

        if (c.expect.dataEquals && res.data && typeof res.data === 'object') {
          for (const [k, expectedVal] of Object.entries(c.expect.dataEquals)) {
            assert.deepEqual(res.data[k], expectedVal, `${c.id}: data.${k} mismatch`);
          }
        }

        if (c.expect.dataContains && res.data && typeof res.data === 'object') {
          for (const [k, substr] of Object.entries(c.expect.dataContains)) {
            assert.ok(String(res.data[k] ?? '').includes(String(substr)), `${c.id}: data.${k} did not contain "${substr}"`);
          }
        }

        // Substring checks over the whole JSON-serialized data (e.g. nested entries/matches).
        if (c.expect.dataContainsText !== undefined) {
          assert.ok(JSON.stringify(res.data ?? null).includes(c.expect.dataContainsText), `${c.id}: data did not contain "${c.expect.dataContainsText}"`);
        }
        if (c.expect.dataNotContainsText !== undefined) {
          assert.ok(!JSON.stringify(res.data ?? null).includes(c.expect.dataNotContainsText), `${c.id}: data leaked "${c.expect.dataNotContainsText}"`);
        }

        if (c.useTraceSink && res.ok) {
          assert.equal(fs.existsSync(traceFile), true, `${c.id}: trace sink file was not written`);
          const exported = kit.exportTraces(c.input?.sessionId ?? 'default');
          assert.equal(exported.length, 1, `${c.id}: trace export count mismatch`);
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  });
}

test('CJS build exports WarTools and enforces Default-Off', async () => {
  const kit = cjsPkg.WarTools.create();
  assert.equal(kit.getActiveToolNames().length, 0);
  const disabled = await kit.execute('time.now', { timezone: 'UTC' });
  assert.equal(disabled.ok, false);
  assert.equal(disabled.error?.code, 'TOOL_DISABLED');

  const enabled = new cjsPkg.WarTools({ enable: ['time.now'] });
  const ok = await enabled.execute('time.now', { timezone: 'UTC' });
  assert.equal(ok.ok, true);
});

test('MCP stdio server honors Default-Off and executes enabled tools', async () => {
  const cliPath = path.join(pkgDir, 'dist', 'esm', 'cli.js');
  const child = spawn(process.execPath, [cliPath, '--enable', 'time.now'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const responses = [];
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf-8');
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim()) responses.push(JSON.parse(line));
    }
  });

  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'time.now', arguments: { timezone: 'UTC' } } });
  send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'kv.get', arguments: { key: 'x' } } });

  await new Promise((resolve) => {
    const check = setInterval(() => {
      if (responses.length >= 4) {
        clearInterval(check);
        resolve();
      }
    }, 20);
  });

  child.kill();
  const listRes = responses.find((r) => r.id === 2);
  assert.equal(listRes.result.tools.length, 1);
  assert.equal(listRes.result.tools[0].name, 'time.now');

  const callOk = responses.find((r) => r.id === 3);
  assert.equal(callOk.result.isError, false);
  const callDenied = responses.find((r) => r.id === 4);
  assert.equal(callDenied.result.isError, true);
  assert.equal(JSON.parse(callDenied.result.content[0].text).error.code, 'TOOL_DISABLED');
});

test('MCP HTTP SSE server exposes /sse endpoint and /messages RPC', async () => {
  const kit = esmPkg.WarTools.create({ enable: ['math.eval'] });
  const server = await esmPkg.startMcpSseServer(kit, 0, '127.0.0.1');
  try {
    const addr = server.address();
    const base = `http://127.0.0.1:${addr.port}`;
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${base}/sse`, { signal: sseAbort.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const { value } = await reader.read();
    const firstChunk = new TextDecoder().decode(value);
    const match = firstChunk.match(/data:\s*(\/messages\?sessionId=[^\s]+)/);
    assert.ok(match, 'SSE endpoint event should include messages URL');

    const msgRes = await fetch(`${base}${match[1]}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'math.eval', arguments: { expression: '6 * 7' } },
      }),
    });
    assert.equal(msgRes.status, 202);
    let streamed = '';
    while (!/event: message\ndata: .*\n\n/.test(streamed)) {
      const chunk = await reader.read();
      if (chunk.done) break;
      streamed += new TextDecoder().decode(chunk.value);
    }
    const payload = JSON.parse(/event: message\ndata: (.*)\n\n/.exec(streamed)[1]);
    const envelope = JSON.parse(payload.result.content[0].text);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.data.numeric, 42);
    sseAbort.abort();
  } finally {
    server.close();
  }
});
