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

const esm = await import(path.join(pkgDir, 'dist', 'esm', 'lib', 'unicode.js'));
const cjs = require(path.join(pkgDir, 'dist', 'cjs', 'lib', 'unicode.cjs'));
const vectors = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'unit', 'unicode-kit.json'), 'utf-8'));

function run(kit, c) {
  const args = c.input.map((x) => (x === null ? undefined : x));
  switch (c.fn) {
    case 'stableSort':
      return kit.stableSort(args[0], (a, b) => a.k - b.k).map((x) => x.id);
    case 'jaccard':
      return kit.jaccard(new Set(args[0]), new Set(args[1]));
    default:
      return kit[c.fn](...args);
  }
}

for (const [label, kit] of [['esm', esm], ['cjs', cjs]]) {
  test(`UnicodeKit shared vectors (${label})`, () => {
    for (const c of vectors.cases) {
      assert.deepStrictEqual(run(kit, c), c.expected, `${c.fn} ${JSON.stringify(c.input)}`);
    }
  });
}

test('UnicodeKit native/code point offsets (UTF-16)', () => {
  const s = 'a\ud83d\ude00b';
  assert.equal(esm.nativeToCp(s, 3), 2);
  assert.equal(esm.cpToNative(s, 2), 3);
  assert.deepStrictEqual(esm.codePoints(s), [97, 0x1f600, 98]);
});

test('round4 rejects non-finite input', () => {
  assert.throws(() => esm.round4(Number.NaN));
  assert.throws(() => esm.round4(Infinity));
});

test('generated shared data equals spec/data/example.json', async () => {
  const gen = await import(path.join(pkgDir, 'dist', 'esm', 'generated', 'shared-data.js'));
  const expected = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'data', 'example.json'), 'utf-8'));
  assert.deepStrictEqual(gen.EXAMPLE, expected);
});
