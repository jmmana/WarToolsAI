import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const esm = await import(path.join(pkgDir, 'dist', 'esm', 'stores-sqlite.js'));
const cjs = createRequire(import.meta.url)(path.join(pkgDir, 'dist', 'cjs', 'stores-sqlite.cjs'));
const core = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));

let available = true;
try {
  new esm.SqliteKvStore(':memory:').close();
} catch (err) {
  available = false;
  assert.match(String(err.message), /node:sqlite/);
}
const skip = available ? false : 'node:sqlite not available (Node < 22.5)';
const rec = (value, exp = null) => ({ value, updatedAt: '2026-01-01T00:00:00Z', expiresAtMs: exp });
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-sqlite-')), 'sub', 'kv.db');

test('sqlite: roundtrip, namespaces, ordering, delete', { skip }, () => {
  const s = new esm.SqliteKvStore(tmp());
  s.set('s1', 'a', 'k', rec({ x: [1, 'é'] }));
  s.set('s1', 'b', 'k', rec('other'));
  assert.deepEqual(s.get('s1', 'a', 'k').value, { x: [1, 'é'] });
  assert.equal(s.get('s1', 'b', 'k').value, 'other');
  assert.equal(s.get('s2', 'a', 'k'), null);
  s.set('s1', 'a', 'k', rec('v2'));
  s.set('s1', 'a', 'j', rec(1));
  assert.deepEqual(s.list('s1', 'a'), ['k', 'j']);
  assert.deepEqual(s.list('s1', 'a', 'j'), ['j']);
  assert.equal(s.delete('s1', 'a', 'k'), true);
  assert.equal(s.delete('s1', 'a', 'k'), false);
  s.close();
});

test('sqlite: TTL expiry', { skip }, () => {
  const s = new esm.SqliteKvStore(tmp());
  s.set('s', 'n', 'old', rec('x', Date.now() - 1));
  s.set('s', 'n', 'new', rec('y', Date.now() + 60000));
  assert.equal(s.get('s', 'n', 'old'), null);
  s.set('s', 'n', 'old2', rec('x', Date.now() - 1));
  assert.deepEqual(s.list('s', 'n'), ['new']);
  assert.deepEqual(s.listAllSessionKv('s').map((e) => e.key), ['new']);
  s.close();
});

test('sqlite: persistence across reopen incl. scratchpad and checkpoints (ESM and CJS)', { skip }, () => {
  const file = tmp();
  const s = new esm.SqliteKvStore(file);
  s.set('s', 'n', 'k', rec('persisted'));
  s.saveScratchpad('s', { goal: 'g', steps: [], notes: [] });
  s.saveCheckpoint('s', { name: 'cp', timestamp: 't', kv: [], scratchpad: { goal: '', steps: [], notes: [] } });
  s.close();
  const s2 = new cjs.SqliteKvStore(file);
  assert.equal(s2.get('s', 'n', 'k').value, 'persisted');
  assert.equal(s2.getScratchpad('s').goal, 'g');
  assert.deepEqual(s2.listCheckpoints('s'), [{ name: 'cp', timestamp: 't' }]);
  assert.equal(s2.loadCheckpoint('s', 'cp').name, 'cp');
  assert.equal(s2.loadCheckpoint('s', 'zz'), null);
  s2.close();
});

test('sqlite: replaceSessionKv and clearSession', { skip }, () => {
  const s = new esm.SqliteKvStore(tmp());
  s.set('s', 'n', 'a', rec(1));
  s.replaceSessionKv('s', [{ namespace: 'm', key: 'b', entry: rec(2) }]);
  assert.deepEqual(s.listAllSessionKv('s').map((e) => `${e.namespace}/${e.key}`), ['m/b']);
  s.clearSession('s');
  assert.deepEqual(s.listAllSessionKv('s'), []);
  assert.deepEqual(s.getScratchpad('s'), { goal: '', steps: [], notes: [] });
  s.close();
});

test('sqlite: FTS prefilter follows writes (or null without FTS5)', { skip }, () => {
  const s = new esm.SqliteKvStore(tmp());
  if (!s.ftsAvailable) {
    assert.equal(s.ftsPrefilter('s', 'n', 'hello'), null);
    return;
  }
  s.set('s', 'n', 'a', rec('hello brave world'));
  s.set('s', 'n', 'b', rec({ t: 'goodbye' }));
  assert.deepEqual(s.ftsPrefilter('s', 'n', 'hello'), ['a']);
  s.set('s', 'n', 'a', rec('changed'));
  assert.deepEqual(s.ftsPrefilter('s', 'n', 'hello'), []);
  s.delete('s', 'n', 'b');
  assert.deepEqual(s.ftsPrefilter('s', 'n', 'goodbye'), []);
  s.close();
});

test('sqlite: newer schema is rejected', { skip }, () => {
  const file = tmp();
  const s = new esm.SqliteKvStore(file);
  s.db.prepare("UPDATE meta SET value='99' WHERE key='schema_version'").run();
  s.close();
  assert.throws(() => new esm.SqliteKvStore(file), /schema version/);
});

test('sqlite: works as WarTools store', { skip }, async () => {
  const file = tmp();
  const kit = () => core.WarTools.create({ preset: 'none', enable: ['kv.*'], store: new esm.SqliteKvStore(file) });
  assert.equal((await kit().execute('kv.set', { key: 'k', value: 'v', namespace: 'p' })).ok, true);
  const out = await kit().execute('kv.get', { key: 'k', namespace: 'p' });
  assert.equal(out.data.value, 'v');
});
