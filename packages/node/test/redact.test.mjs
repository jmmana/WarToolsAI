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

test('trace truncation never keeps a partial secret at the 200k cut', async () => {
  const w = WarTools.create({ preset: 'none', enable: ['trace.*'] });
  const token = 'ghp_' + 'Z9'.repeat(20);
  const cutToken = 'x'.repeat(200_000 - 10) + ' ' + token; // the cut falls inside the token
  const cutKey = 'w '.repeat(99_980) + '-----BEGIN PRIVATE KEY-----\n' + 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n'.repeat(50) + '-----END PRIVATE KEY-----';
  await w.execute('trace.log_event', { step: 's', message: cutToken });
  await w.execute('trace.log_event', { step: 's', message: cutKey });
  const [a, b] = w.exportTraces();
  assert.ok(a.message.endsWith('[TRUNCATED]') && !a.message.includes('Z9Z9') && !a.message.includes('ghp_'));
  assert.ok(b.message.endsWith('[REDACTED_PRIVATE_KEY][TRUNCATED]') && !b.message.includes('MIIE'));
});

test('trace sink scrubs keys, nested sensitive fields and non-plain objects', async () => {
  const { RedactingTraceSink, MemoryTraceSink } = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));
  const sink = new RedactingTraceSink(new MemoryTraceSink());
  class Cfg {
    constructor() {
      this.dsn = 'postgres://u:p4ssw0rd@h/db';
    }
  }
  sink.record('s', {
    timestamp: 't',
    level: 'info',
    step: 's',
    message: 'm',
    metadata: { credentials: { aws: { key: 'abc12345' } }, AKIAIOSFODNN7EXAMPLE: 1, cfg: new Cfg(), usage: { prompt_tokens: 12 } },
  });
  const dump = JSON.stringify(sink.export('s'));
  for (const leak of ['abc12345', 'AKIAIOSFODNN7EXAMPLE', 'p4ssw0rd']) assert.ok(!dump.includes(leak), leak);
  assert.ok(dump.includes('"prompt_tokens":12'));
});

test('vendor tokens are masked whole (no tail past a length bound)', async () => {
  const w = WarTools.create({ preset: 'none', enable: ['security.redact_secrets'] });
  const google = 'AI' + 'za' + 'Sy' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q';
  const stripe = 'sk' + '_live_' + 'a1B2c3D4e5F6g7H8i9J0k1L2';
  const slack = 'xo' + 'xb-' + '1234567890-abcdefABCDEF';
  const jwt = 'eyJ' + 'a'.repeat(3000) + '.eyJ' + 'b'.repeat(2500) + '.' + 'c'.repeat(40);
  const r = await w.execute('security.redact_secrets', { text: [google, stripe, slack, jwt].join(' ') });
  assert.equal(r.data.redactedText, '[REDACTED_GOOGLE_API_KEY] [REDACTED_API_KEY] [REDACTED_SLACK_TOKEN] [REDACTED_JWT]');
});

test('redact_secrets stays linear on overlapping-start inputs', async () => {
  const w = WarTools.create({ preset: 'none', enable: ['security.redact_secrets'] });
  for (const text of ['eyJ-'.repeat(49_000), '-----BEGIN PRIVATE KEY-----'.repeat(7_000), 'tokentokentoken=' + 'a'.repeat(190_000), '://a:' + ':@'.repeat(90_000)]) {
    const t0 = Date.now();
    const r = await w.execute('security.redact_secrets', { text });
    assert.equal(r.ok, true);
    assert.ok(Date.now() - t0 < 3000);
  }
});

test('SecretVault: TTL expiry, count-only serialization, capacity, trace masking', async () => {
  const { SecretVault, WarTools } = await import('../dist/esm/index.js');
  let t = 0;
  const v = new SecretVault({ ttlMs: 1000, maxEntries: 2, now: () => t });
  v.open('s');
  assert.equal(v.add('s', 'Sup3rS3cret!x'), '<SECRET_1>');
  assert.equal(JSON.stringify(v), '"[SecretVault 1 entries]"');
  assert.ok(!String(v).includes('Sup3rS3cret'));
  v.add('s', 'second-value');
  assert.throws(() => v.add('s', 'third-value'), /full/);
  t = 1000;
  assert.equal(String(v), '[SecretVault 0 entries]');
  assert.throws(() => v.restore('s', undefined, '<SECRET_1>'), (e) => !String(e.message).includes('Sup3rS3cret'));

  const w = WarTools.create({ preset: 'none', enable: ['security.redact_secrets', 'trace.log_event'] });
  await w.execute('security.redact_secrets', { sessionId: 'q', text: 'password=Sup3rS3cret!x', vault: true });
  await w.execute('trace.log_event', { sessionId: 'q', step: 'x', message: 'pw Sup3rS3cret!x', metadata: { n: 'Sup3rS3cret!x' } });
  assert.ok(!JSON.stringify(w.exportTraces('q')).includes('Sup3rS3cret'));
  assert.ok(!JSON.stringify(w.getSessionSnapshot('q')).includes('Sup3rS3cret'));
});

test('SecretVault: session cap evicts the vault closest to expiry and sweeps expired ones', async () => {
  const { SecretVault } = await import('../dist/esm/index.js');
  let t = 0;
  const v = new SecretVault({ ttlMs: 1000, maxSessions: 2, now: () => t });
  v.open('a');
  v.add('a', 'value-a');
  t = 10;
  v.open('b');
  v.add('b', 'value-b');
  v.open('c');
  assert.equal(v.size('a'), 0);
  assert.equal(v.size('b'), 1);
  t = 1010;
  v.open('d');
  assert.equal(String(v), '[SecretVault 0 entries]');
  assert.throws(() => v.restore('b', undefined, '<SECRET_1>'), /Unknown or expired vault/);
});
