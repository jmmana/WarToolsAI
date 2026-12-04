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

const sqliteMod = await import(path.join(pkgDir, 'dist', 'esm', 'stores-sqlite.js'));
let sqliteAvailable = true;
try {
  new sqliteMod.SqliteKvStore(':memory:').close();
} catch {
  sqliteAvailable = false; // node:sqlite needs Node >= 22.5; sqlite contract cases are skipped on 18/20
}

function makeStore(kind, storeFile) {
  if (!kind) return undefined;
  if (kind === 'sqlite') return new sqliteMod.SqliteKvStore(`${storeFile}.db`);
  return new esmPkg.JsonFileKvStore(storeFile);
}

const flakySeen = new Set();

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
      if (req.url.startsWith('/flaky')) {
        // First request per distinct URL answers 503, later ones 200 (used by the retry contracts).
        if (!flakySeen.has(req.url)) {
          flakySeen.add(req.url);
          res.writeHead(503);
          res.end('unavailable');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ flaky: 'ok' }));
        return;
      }
      if (req.url.startsWith('/ratelimit')) {
        res.writeHead(429);
        res.end('slow down');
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

// Contract runtimes are JSON: approval.onRequest is "approve" | "deny" | "throw" and maps to a host callback.
function contractRuntime(rt) {
  if (!rt) return { approval: { mode: 'off' } };
  const approval = { ...(rt.approval ?? {}) };
  const decision = approval.onRequest;
  if (decision !== undefined) {
    approval.onRequest = async (req) => {
      if (decision === 'throw') throw new Error('host failure');
      return decision === 'approve' && /^apr_[0-9a-f]{32}$/.test(req.approvalId) && /^[0-9a-f]{16}$/.test(req.argsHash);
    };
  }
  return { ...rt, approval };
}

const { server: localServer, baseUrl: localHttpUrl } = await startLocalTestServer();
test.after(() => {
  localServer.close();
});

const contractFiles = fs.readdirSync(contractsDir).filter((f) => f.endsWith('.json')).sort();
assert.ok(contractFiles.length > 0, 'Expected contract files in spec/contracts');

for (const file of contractFiles) {
  const contract = JSON.parse(fs.readFileSync(path.join(contractsDir, file), 'utf-8'));

  test(`Contract Suite [${contract.domain}] (${contract.cases.length} cases)`, async () => {
    for (const c of contract.cases) {
      if (c.persistentStore === 'sqlite' && !sqliteAvailable) continue;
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
            // Contract cases opt in to the approval gate via config.runtime; otherwise it is off.
            runtime: contractRuntime(c.config?.runtime),
            enable: c.config?.enable ?? [],
            security: {
              ...(c.config?.security ?? {}),
              ...(c.useSandboxFs ? { fsRoot } : {}),
            },
            store: makeStore(c.persistentStore, storeFile),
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

        vars.LAST_APPROVAL_ID = '';
        for (const step of c.steps ?? []) {
          if (step.sleepMs) {
            await new Promise((r) => setTimeout(r, step.sleepMs));
            continue;
          }
          if (step.approve || step.deny) {
            const done = step.approve ? kit.approve(vars.LAST_APPROVAL_ID) : kit.deny(vars.LAST_APPROVAL_ID);
            assert.equal(done, true, `${c.id}: approve/deny step failed`);
            continue;
          }
          const sr = await kit.execute(step.tool, replacePlaceholders(step.input ?? {}, vars));
          if (sr.meta.approvalId) vars.LAST_APPROVAL_ID = sr.meta.approvalId;
          if (step.expect) {
            assert.equal(sr.ok, step.expect.ok, `${c.id}: step ${step.tool} ok mismatch (${sr.error?.code})`);
            if (step.expect.errorCode) assert.equal(sr.error?.code, step.expect.errorCode, `${c.id}: step errorCode`);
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

        for (const k of c.expect.metaKeys ?? []) {
          assert.ok(k in res.meta, `${c.id}: meta missing key ${k}`);
        }

        for (const k of c.expect.metaKeysAbsent ?? []) {
          assert.ok(!(k in res.meta), `${c.id}: meta unexpectedly has key ${k}`);
        }

        if (c.expect.metaEquals) {
          for (const [k, v] of Object.entries(c.expect.metaEquals)) {
            assert.deepEqual(res.meta[k], v, `${c.id}: meta.${k} mismatch`);
          }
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
          // Secrets must never reach the sink: check both the file written and the exported events.
          const traceText = fs.readFileSync(traceFile, 'utf-8') + JSON.stringify(exported);
          if (c.expect.traceContainsText !== undefined) {
            assert.ok(traceText.includes(c.expect.traceContainsText), `${c.id}: trace did not contain "${c.expect.traceContainsText}"`);
          }
          for (const leak of [].concat(c.expect.traceNotContainsText ?? [])) {
            assert.ok(!traceText.includes(leak), `${c.id}: trace leaked "${leak}"`);
          }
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

test('MCP stdio approval gate: APPROVAL_REQUIRED and token-guarded out-of-band approval', async () => {
  const cliPath = path.join(pkgDir, 'dist', 'esm', 'cli.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wartools-mcp-appr-'));
  const child = spawn(process.execPath, [cliPath, '--enable', 'fs.write_file', '--fs-root', root], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, WARTOOLS_ADMIN_TOKEN: 'sekret' },
  });
  const pending = new Map();
  let buf = '';
  child.stdout.on('data', (ch) => {
    buf += ch.toString('utf-8');
    const parts = buf.split('\n');
    buf = parts.pop() ?? '';
    for (const l of parts) {
      if (!l.trim()) continue;
      const m = JSON.parse(l);
      pending.get(m.id)?.(m);
    }
  });
  let n = 0;
  const rpc = (method, params) =>
    new Promise((resolve) => {
      const id = ++n;
      pending.set(id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  try {
    const list = await rpc('tools/list', {});
    const wf = list.result.tools.find((t) => t.name === 'fs.write_file');
    assert.ok(wf.inputSchema.properties.approvalId, 'tools/list must expose approvalId for gated tools');
    assert.ok(wf.description.includes('APPROVAL_REQUIRED'), 'tools/list must describe the approval retry flow');
    const args = { relativePath: 'a.txt', content: 'hi' };
    const first = await rpc('tools/call', { name: 'fs.write_file', arguments: args });
    assert.equal(first.result.isError, true);
    const env1 = JSON.parse(first.result.content[0].text);
    assert.equal(env1.error.code, 'APPROVAL_REQUIRED');
    const approvalId = env1.meta.approvalId;
    assert.ok(approvalId);
    const bad = await rpc('wartools/approval', { id: approvalId, decision: 'approve', token: 'nope' });
    assert.ok(bad.error);
    const good = await rpc('wartools/approval', { id: approvalId, decision: 'approve', token: 'sekret' });
    assert.equal(good.result.ok, true);
    const second = await rpc('tools/call', { name: 'fs.write_file', arguments: { ...args, approvalId } });
    assert.equal(JSON.parse(second.result.content[0].text).ok, true);
    const replay = await rpc('tools/call', { name: 'fs.write_file', arguments: { ...args, approvalId } });
    assert.equal(JSON.parse(replay.result.content[0].text).error.code, 'APPROVAL_INVALID');
  } finally {
    child.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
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
    assert.equal(msgRes.status, 200);
    const payload = await msgRes.json();
    const envelope = JSON.parse(payload.result.content[0].text);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.data.numeric, 42);
    sseAbort.abort();
  } finally {
    server.close();
  }
});
