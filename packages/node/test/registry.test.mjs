import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(testDir, '..');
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

test('Default-Off still yields zero tools and TOOL_DISABLED', async () => {
  const kit = esmPkg.WarTools.create();
  assert.equal(kit.getActiveToolNames().length, 0);
  const res = await kit.execute('time.now', {});
  assert.equal(res.ok, false);
  assert.equal(res.error?.code, 'TOOL_DISABLED');
});
