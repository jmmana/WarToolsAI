/**
 * UnicodeKit / NumKit: code point helpers, case folding, char classes, round4, stable sort, jaccard.
 *
 * Category lookup: JavaScript has no API for Unicode general categories, so `charClass` and the `Mn`
 * filter in `foldCase` use single-character `\p{..}` property tests (flag `u`). These are only how Node
 * looks up a category; they do no pattern matching over text. Python uses `unicodedata.category` and .NET
 * uses `CharUnicodeInfo.GetUnicodeCategory`, and all three map categories the same way.
 *
 * Unicode version: results depend on each runtime's Unicode tables (V8/ICU, Python `unicodedata`,
 * .NET). Code points assigned recently can be classified differently, so shared vectors
 * (spec/unit/unicode-kit.json) must use only long-assigned code points.
 */

export type CharClass = 'letter' | 'mark' | 'digit' | 'space' | 'punct' | 'symbol' | 'other';

export function codePoints(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        out.push((c - 0xd800) * 0x400 + (d - 0xdc00) + 0x10000);
        i++;
        continue;
      }
    }
    out.push(c);
  }
  return out;
}

export function fromCodePoints(cps: readonly number[]): string {
  let out = '';
  for (const cp of cps) out += cp >= 0x10000 && cp <= 0x10ffff ? String.fromCodePoint(cp) : String.fromCharCode(cp);
  return out;
}

export function cpLength(s: string): number {
  return codePoints(s).length;
}

/** Slice by code points; start/end are clamped to [0, length]. */
export function cpSlice(s: string, start = 0, end?: number): string {
  const cps = codePoints(s);
  const n = cps.length;
  const a = Math.max(0, Math.min(start, n));
  const b = end === undefined || end === null ? n : Math.max(0, Math.min(end, n));
  return a < b ? fromCodePoints(cps.slice(a, b)) : '';
}

/** UTF-16 index -> code point index. */
export function nativeToCp(s: string, nativeIndex: number): number {
  const idx = Math.max(0, Math.min(nativeIndex, s.length));
  return codePoints(s.slice(0, idx)).length;
}

/** Code point index -> UTF-16 index. */
export function cpToNative(s: string, cpIndex: number): number {
  const cps = codePoints(s);
  const n = Math.max(0, Math.min(cpIndex, cps.length));
  let units = 0;
  for (let i = 0; i < n; i++) units += cps[i] > 0xffff ? 2 : 1;
  return units;
}

/** Lexicographic comparison by code point (not UTF-16 code unit). Returns -1, 0 or 1. */
export function compareCodePoints(a: string, b: string): number {
  const x = codePoints(a);
  const y = codePoints(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

const MARK_NONSPACING = new RegExp(String.raw`\p{Mn}`, 'gu');

/** NFKC -> lower -> NFD -> drop Mn -> final sigma to sigma. */
export function foldCase(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(MARK_NONSPACING, '')
    .replace(/\u03c2/g, '\u03c3');
}

const CLASS_TESTS: Array<[CharClass, RegExp]> = [
  ['letter', new RegExp(String.raw`^\p{L}$`, 'u')],
  ['mark', new RegExp(String.raw`^\p{M}$`, 'u')],
  ['digit', new RegExp(String.raw`^\p{Nd}$`, 'u')],
  ['space', new RegExp(String.raw`^\p{Z}$`, 'u')],
  ['punct', new RegExp(String.raw`^\p{P}$`, 'u')],
  ['symbol', new RegExp(String.raw`^\p{S}$`, 'u')],
];

/** Character class by Unicode general category (ASCII whitespace controls count as space). */
export function charClass(cp: number): CharClass {
  if ((cp >= 9 && cp <= 13) || cp === 0x85) return 'space';
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) return 'other';
  const ch = String.fromCodePoint(cp);
  for (const [name, re] of CLASS_TESTS) {
    if (re.test(ch)) return name;
  }
  return 'other';
}

/** floor(x*1e4+0.5)/1e4, never -0. Throws on non-finite input. */
export function round4(x: number): number {
  if (!Number.isFinite(x)) throw new RangeError('round4 requires a finite number');
  const r = Math.floor(x * 1e4 + 0.5) / 1e4;
  return r === 0 ? 0 : r;
}

/** Stable sort with explicit index tie-break. Returns a new array. */
export function stableSort<T>(items: readonly T[], cmp: (a: T, b: T) => number): T[] {
  return items
    .map((v, i) => ({ v, i }))
    .sort((x, y) => cmp(x.v, y.v) || x.i - y.i)
    .map((x) => x.v);
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  const union = sa.size + sb.size - inter;
  return union === 0 ? 0 : round4(inter / union);
}
