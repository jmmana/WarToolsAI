import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(testDir, '..');
const root = path.resolve(pkgDir, '..', '..');
const require = createRequire(import.meta.url);

const esmPkg = await import(path.join(pkgDir, 'dist', 'esm', 'index.js'));
const registry = await import(path.join(pkgDir, 'dist', 'esm', 'tools', 'index.js'));

test('handler registry matches manifest tool names exactly', () => {
  const manifestNames = esmPkg.getManifestTools().map((t) => t.name).sort();
  const handlerNames = Array.from(registry.TOOL_HANDLERS.keys()).sort();
  assert.deepEqual(handlerNames, manifestNames);
});

test('CJS build loads tools/ and lib/ subfolders', () => {
  const reg = require(path.join(pkgDir, 'dist', 'cjs', 'tools', 'index.cjs'));
  assert.ok(reg.TOOL_HANDLERS instanceof Map);
  const net = require(path.join(pkgDir, 'dist', 'cjs', 'lib', 'net.cjs'));
  assert.equal(typeof net.isPrivateIp, 'function');
});

test('presets are frozen explicit lists', async () => {
  const m = await import(path.join(pkgDir, 'dist', 'esm', 'manifest.js'));
  const cat = m.getManifestTools();
  const counts = { none: 0, minimal: 9, 'agent-core': 16, research: 13, 'data-ops': 16 };
  for (const [name, n] of Object.entries(counts)) {
    assert.equal(m.resolveSelectors(cat, name, []).size, n, name);
  }
  const extra = [...cat, { name: 'time.extra', domain: 'time' }];
  assert.equal(m.resolveSelectors(extra, 'minimal', []).size, 9);
  assert.equal(m.resolveSelectors(cat, 'minimal', ['text.*']).size, 16);
  assert.equal(m.resolveSelectors(cat, 'none', ['*']).size, 51);
});

test('frozen presets equal the pre-freeze glob expansion', async () => {
  const m = await import(path.join(pkgDir, 'dist', 'esm', 'manifest.js'));
  const legacy = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'unit', 'preset-legacy.json'), 'utf-8'));
  const baseline = m.getManifestTools().filter((t) => !legacy.postBaselineTools.includes(t.name));
  for (const p of m.getManifestPresets()) {
    const sel = legacy.presets[p.name];
    assert.ok(Array.isArray(sel), `legacy selectors for ${p.name}`);
    const expanded = [...m.resolveSelectors(baseline, 'none', sel)].sort();
    assert.deepEqual([...p.selectors].sort(), expanded, p.name);
  }
});

test('Default-Off still yields zero tools and TOOL_DISABLED', async () => {
  const kit = esmPkg.WarTools.create();
  assert.equal(kit.getActiveToolNames().length, 0);
  const res = await kit.execute('time.now', {});
  assert.equal(res.ok, false);
  assert.equal(res.error?.code, 'TOOL_DISABLED');
});
