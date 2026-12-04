import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { WarTools } = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));

let hits = 0;
const server = http.createServer((req, res) => {
  hits++;
  if (req.url === '/down') {
    res.writeHead(503);
    return res.end();
  }
  if (req.url === '/flaky2' && hits % 3 !== 0) {
    res.writeHead(429);
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end('{"ok":true}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const security = { httpAllowDomains: ['127.0.0.1'], allowPrivateTestLoopback: true };
const mk = (runtime) => WarTools.create({ enable: ['web.*', 'math.*', 'kv.*'], security, runtime: { approval: { mode: 'off' }, ...runtime } });

test('backoff doubles, is capped and uses injected sleep/random (floor)', async () => {
  const sleeps = [];
  const w = mk({ retry: { tools: ['web.fetch_json'], maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 250, jitter: 0, sleep: async (ms) => void sleeps.push(ms) } });
  const r = await w.execute('web.fetch_json', { url: `${base}/down` });
  assert.equal(r.error.code, 'UPSTREAM_UNAVAILABLE');
  assert.equal(r.meta.attempts, 4);
  assert.deepEqual(sleeps, [100, 200, 250]);

  const s2 = [];
  const j = mk({ retry: { tools: ['web.*'], maxAttempts: 3, baseDelayMs: 100, jitter: 0.5, random: () => 0.5, sleep: async (ms) => void s2.push(ms) } });
  await j.execute('web.fetch_json', { url: `${base}/down` });
  assert.deepEqual(s2, [75, 150]);
});

test('retries do not consume extra budget and cache hits are free', async () => {
  const w = mk({
    budget: { maxCalls: 2 },
    retry: { tools: ['web.fetch_json'], baseDelayMs: 0, sleep: async () => {} },
    idempotency: { tools: ['math.eval'] },
  });
  hits = 0;
  const r = await w.execute('web.fetch_json', { url: `${base}/flaky2` });
  assert.equal(r.ok, true);
  assert.equal(r.meta.attempts, 3);
  assert.equal(r.meta.callsUsed, 1);
  assert.equal((await w.execute('math.eval', { expression: '2*3' })).meta.callsUsed, 2);
  const hit = await w.execute('math.eval', { expression: '2*3' });
  assert.equal(hit.meta.cacheHit, true);
  assert.equal(hit.meta.callsUsed, 2);
  assert.equal((await w.execute('math.eval', { expression: '9' })).error.code, 'BUDGET_EXCEEDED');
});

test('cache is keyed by session and returns an independent copy', async () => {
  const w = mk({ idempotency: { tools: ['math.eval'] } });
  const a = await w.execute('math.eval', { expression: '1+1', sessionId: 's1' });
  a.data.numeric = 999;
  const b = await w.execute('math.eval', { expression: '1+1', sessionId: 's1' });
  assert.equal(b.meta.cacheHit, true);
  assert.equal(b.data.numeric, 2);
  const c = await w.execute('math.eval', { expression: '1+1', sessionId: 's2' });
  assert.equal(c.meta.cacheHit, false);
  assert.equal((await w.execute('math.eval', { sessionId: 's1', expression: '1+1' })).meta.cacheHit, true);
});

test('sideEffects tools need allowSideEffects; config is validated', async () => {
  const w = mk({ idempotency: { tools: ['kv.*'] } });
  await w.execute('kv.set', { key: 'k', value: 1 });
  assert.equal('cacheHit' in (await w.execute('kv.set', { key: 'k', value: 1 })).meta, false);
  const x = mk({ idempotency: { tools: ['kv.set'], allowSideEffects: true } });
  await x.execute('kv.set', { key: 'k', value: 1 });
  assert.equal((await x.execute('kv.set', { key: 'k', value: 1 })).meta.cacheHit, true);
  assert.throws(() => mk({ retry: { tools: [] } }));
  assert.throws(() => mk({ retry: { tools: ['web.*'], maxAttempts: 0 } }));
  assert.throws(() => mk({ retry: { tools: ['web.*'], jitter: 2 } }));
  assert.throws(() => mk({ idempotency: { tools: ['x'], ttlMs: -1 } }));
});
