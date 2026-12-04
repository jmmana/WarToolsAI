import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { WarTools } = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));

test('trace sink redacts secrets and keeps eventCount', async () => {
  const w = WarTools.create({ preset: 'none', enable: ['trace.*'] });
  const r = await w.execute('trace.log_event', { step: 's', message: 'key AKIAIOSFODNN7EXAMPLE', metadata: { password: 'hunter2hunter2', n: 1, nested: ['Bearer abcdefghijklmnopqrstuvwxyz0123'] } });
  assert.equal(r.data.eventCount, 1);
  const dump = JSON.stringify(w.exportTraces());
  assert.ok(!dump.includes('AKIAIOSFODNN7EXAMPLE') && !dump.includes('hunter2') && !dump.includes('abcdefghijklmnop'));
  assert.ok(dump.includes('[REDACTED_AWS_ACCESS_KEY]'));
});

test('redact_secrets is linear on adversarial input', async () => {
  const w = WarTools.create({ preset: 'none', enable: ['security.redact_secrets'] });
  const t0 = Date.now();
  const r = await w.execute('security.redact_secrets', { text: 'password=' + 'a'.repeat(150_000) + '-----BEGIN PRIVATE KEY-----'.repeat(1500) });
  assert.equal(r.ok, true);
  assert.ok(Date.now() - t0 < 3000);
  const big = await w.execute('security.redact_secrets', { text: 'x'.repeat(200_001) });
  assert.equal(big.error.code, 'INVALID_INPUT');
});
