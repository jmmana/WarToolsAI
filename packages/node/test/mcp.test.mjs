import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import readline from 'node:readline';
import http from 'node:http';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/esm/cli.js');

function startStdio(args = []) {
  const child = spawn(process.execPath, [CLI, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  const rl = readline.createInterface({ input: child.stdout });
  const queue = [];
  const waiters = [];
  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    const w = waiters.shift();
    if (w) w(msg); else queue.push(msg);
  });
  const next = () =>
    new Promise((resolve, reject) => {
      if (queue.length) return resolve(queue.shift());
      const t = setTimeout(() => reject(new Error('timeout waiting for response')), 10000);
      waiters.push((m) => { clearTimeout(t); resolve(m); });
    });
  const send = (obj) => child.stdin.write((typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n');
  const rpc = async (id, method, params) => { send({ jsonrpc: '2.0', id, method, params }); return next(); };
  const close = () => { try { child.kill('SIGKILL'); } catch {} };
  return { rpc, send, next, close };
}

async function withServer(args, fn) {
  const s = startStdio(args);
  try { await fn(s); } finally { s.close(); }
}

test('initialize returns protocolVersion, serverInfo, tools capability', () =>
  withServer([], async (s) => {
    const r = await s.rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(r.id, 1);
    assert.ok(r.result.protocolVersion);
    assert.ok(r.result.serverInfo.name);
    assert.ok(r.result.capabilities.tools);
  }));

test('Default-Off: tools/list is empty without --enable', () =>
  withServer([], async (s) => {
    const r = await s.rpc(1, 'tools/list');
    assert.deepEqual(r.result.tools, []);
  }));

test('tools/list contains exactly the enabled tool', () =>
  withServer(['--enable', 'math.eval'], async (s) => {
    const r = await s.rpc(1, 'tools/list');
    assert.deepEqual(r.result.tools.map((t) => t.name), ['math.eval']);
  }));

test('tools/call enabled tool succeeds', () =>
  withServer(['--enable', 'math.eval'], async (s) => {
    const r = await s.rpc(1, 'tools/call', { name: 'math.eval', arguments: { expression: '1+2' } });
    assert.equal(r.result.isError, false);
    const env = JSON.parse(r.result.content[0].text);
    assert.equal(env.ok, true);
  }));

test('tools/call disabled tool returns TOOL_DISABLED', () =>
  withServer(['--enable', 'math.eval'], async (s) => {
    const r = await s.rpc(1, 'tools/call', { name: 'time.now', arguments: {} });
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, /TOOL_DISABLED/);
  }));

test('tools/call invalid input returns INVALID_INPUT', () =>
  withServer(['--enable', 'time.add'], async (s) => {
    const r = await s.rpc(1, 'tools/call', { name: 'time.add', arguments: { amount: 'abc', unit: 'days' } });
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, /INVALID_INPUT/);
  }));

test('unknown method returns -32601', () =>
  withServer([], async (s) => {
    const r = await s.rpc(7, 'nope/nothing');
    assert.equal(r.id, 7);
    assert.equal(r.error.code, -32601);
  }));

test('malformed JSON line returns -32700', () =>
  withServer([], async (s) => {
    s.send('{not json');
    const r = await s.next();
    assert.equal(r.error.code, -32700);
    assert.equal(r.id, null);
  }));

test('SSE transport: endpoint event, POST message, response over stream', async () => {
  let port;
  const child = spawn(process.execPath, [CLI, '--transport', 'sse', '--port', '0', '--enable', 'math.eval'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let req;
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('server did not start')), 10000);
      child.stderr.on('data', (d) => { const m = /listening on http:\/\/[^:]+:(\d+)\/sse/.exec(String(d)); if (m) { port = Number(m[1]); clearTimeout(t); resolve(); } });
      child.on('error', reject);
    });
    const events = [];
    let buf = '';
    const waiters = [];
    const pump = () => { while (waiters.length && events.length) waiters.shift()(events.shift()); };
    const nextEvent = () => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('SSE timeout')), 10000);
      waiters.push((e) => { clearTimeout(t); resolve(e); });
      pump();
    });
    req = http.get({ host: '127.0.0.1', port, path: '/sse' }, (res) => {
      assert.match(res.headers['content-type'], /text\/event-stream/);
      res.setEncoding('utf8');
      res.on('data', (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = {};
          for (const l of block.split('\n')) {
            const m = /^(\w+): ?(.*)$/.exec(l);
            if (m) ev[m[1]] = m[2];
          }
          events.push(ev); pump();
        }
      });
    });
    const ep = await nextEvent();
    assert.equal(ep.event, 'endpoint');
    const rawPost = (pth, body, headers = {}) => new Promise((resolve, reject) => {
      let done = false;
      const r = http.request({ host: '127.0.0.1', port, path: pth, method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
        done = true; res.resume(); res.on('end', () => resolve(res.statusCode)); res.on('error', () => resolve(res.statusCode));
      });
      r.on('error', (e) => { if (!done) reject(e); });
      r.end(body);
    });
    const post = (body, headers) => rawPost(ep.data, body, headers);
    const rpc = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(await post(rpc), 202);
    const msg = await nextEvent();
    assert.equal(msg.event, 'message');
    assert.deepEqual(JSON.parse(msg.data).result.tools.map((t) => t.name), ['math.eval']);
    assert.equal(await post('{bad'), 400);
    assert.equal(await rawPost('/messages?sessionId=nope', rpc), 404);
    assert.equal(await rawPost('/messages', rpc), 404);
    assert.equal(await post(rpc, { 'Content-Type': 'text/plain' }), 415);
    assert.equal(await post(rpc, { Origin: 'http://evil.example' }), 403);
    assert.equal(await post(rpc, { Host: 'evil.example' }), 403);
    assert.equal(await post(rpc, { Origin: 'http://localhost:3000' }), 202);
    assert.equal(await post('x'.repeat(1024 * 1024 + 1)), 413);
    const getStatus = (headers) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/sse', headers }, (res) => { res.destroy(); resolve(res.statusCode); }).on('error', reject);
    });
    assert.equal(await getStatus({ Origin: 'http://evil.example' }), 403);
    assert.equal(await getStatus({ Host: 'evil.example' }), 403);
  } finally {
    if (req) req.destroy();
    child.kill('SIGKILL');
  }
});
