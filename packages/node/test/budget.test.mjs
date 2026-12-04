import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { WarTools } = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));

const base = { enable: ['time.now'], runtime: { approval: { mode: 'off' } } };

test('budget guard: maxCalls exhausts with BUDGET_EXCEEDED and meta', async () => {
  const w = WarTools.create({ ...base, runtime: { ...base.runtime, budget: { maxCalls: 2 } } });
  const a = await w.execute('time.now', {});
  assert.equal(a.ok, true);
  assert.equal(a.meta.callsUsed, 1);
  assert.equal(a.meta.callsRemaining, 1);
  await w.execute('time.now', {});
  const c = await w.execute('time.now', {});
  assert.equal(c.ok, false);
  assert.equal(c.error.code, 'BUDGET_EXCEEDED');
  assert.equal(c.meta.callsUsed, 2);
  assert.equal(c.meta.callsRemaining, 0);
});

test('budget guard: cost function and absent budget', async () => {
  const w = WarTools.create({ ...base, runtime: { ...base.runtime, budget: { maxCost: 5, costFn: () => 3 } } });
  assert.equal((await w.execute('time.now', {})).ok, true);
  assert.equal((await w.execute('time.now', {})).error.code, 'BUDGET_EXCEEDED');
  const free = WarTools.create(base);
  const r = await free.execute('time.now', {});
  assert.equal(r.meta.callsUsed, undefined);
  assert.throws(() => WarTools.create({ ...base, runtime: { budget: { maxCalls: 0 } } }));
});
