export interface PatchLine {
  t: ' ' | '-' | '+';
  text: string;
  noEol: boolean;
}

export interface PatchHunk {
  oldStart: number;
  oldCount: number;
  lines: PatchLine[];
}

export class PatchError extends Error {
  constructor(readonly kind: 'invalid' | 'conflict', message: string) {
    super(message);
  }
}

const HDR = /^@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@/;

function splitLinesKeep(s: string): string[] {
  const out: string[] = [];
  let st = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\n') {
      out.push(s.slice(st, i + 1));
      st = i + 1;
    }
  }
  if (st < s.length) out.push(s.slice(st));
  return out;
}

function body(l: string): string {
  let e = l.length;
  if (e > 0 && l[e - 1] === '\n') e--;
  if (e > 0 && l[e - 1] === '\r') e--;
  return l.slice(0, e);
}

export function parsePatch(patch: string): PatchHunk[] {
  const pl = splitLinesKeep(patch).map(body);
  const hunks: PatchHunk[] = [];
  let i = 0;
  while (i < pl.length) {
    const m = HDR.exec(pl[i]);
    if (!m) {
      if (pl[i].startsWith('@@')) throw new PatchError('invalid', `Malformed hunk header: ${pl[i]}`);
      i++;
      continue;
    }
    const oldCount = m[2] === undefined ? 1 : Number(m[2]);
    const newCount = m[4] === undefined ? 1 : Number(m[4]);
    const h: PatchHunk = { oldStart: Number(m[1]), oldCount, lines: [] };
    i++;
    let o = 0;
    let n = 0;
    while ((o < oldCount || n < newCount) && i < pl.length) {
      const l = pl[i];
      if (l.startsWith('\\')) {
        if (h.lines.length > 0) h.lines[h.lines.length - 1].noEol = true;
        i++;
        continue;
      }
      if (l === '') {
        h.lines.push({ t: ' ', text: '', noEol: false });
        o++;
        n++;
      } else if (l[0] === ' ') {
        h.lines.push({ t: ' ', text: l.slice(1), noEol: false });
        o++;
        n++;
      } else if (l[0] === '-') {
        h.lines.push({ t: '-', text: l.slice(1), noEol: false });
        o++;
      } else if (l[0] === '+') {
        h.lines.push({ t: '+', text: l.slice(1), noEol: false });
        n++;
      } else {
        throw new PatchError('invalid', `Unexpected line in hunk: ${l}`);
      }
      i++;
    }
    if (o !== oldCount || n !== newCount) throw new PatchError('invalid', 'Hunk line counts do not match its header.');
    while (i < pl.length && pl[i].startsWith('\\')) {
      if (h.lines.length > 0) h.lines[h.lines.length - 1].noEol = true;
      i++;
    }
    hunks.push(h);
  }
  if (hunks.length === 0) throw new PatchError('invalid', 'Patch contains no hunks.');
  return hunks;
}

export function applyPatch(original: string, hunks: PatchHunk[]): { patched: string; additions: number; deletions: number } {
  const orig = splitLinesKeep(original);
  const n = orig.length;
  const out: string[] = [];
  let cursor = 0;
  let additions = 0;
  let deletions = 0;
  hunks.forEach((h, hi) => {
    const oldT = h.lines.filter((l) => l.t !== '+').map((l) => l.text);
    const expected = h.oldCount === 0 ? h.oldStart : h.oldStart - 1;
    const max = n - oldT.length;
    const matches = (p: number): boolean => {
      for (let k = 0; k < oldT.length; k++) if (body(orig[p + k]) !== oldT[k]) return false;
      return true;
    };
    let found = -1;
    for (let d = 0; d <= n + 1 && found < 0; d++) {
      const cands = d === 0 ? [expected] : [expected + d, expected - d];
      for (const p of cands) {
        if (p < cursor || p > max) continue;
        if (matches(p)) {
          found = p;
          break;
        }
      }
    }
    if (found < 0) throw new PatchError('conflict', `Hunk ${hi + 1} does not match the original text.`);
    for (; cursor < found; cursor++) out.push(orig[cursor]);
    const ref = orig[found] ?? orig[found - 1] ?? '';
    const eol = ref.endsWith('\r\n') ? '\r\n' : '\n';
    let idx = found;
    for (const l of h.lines) {
      if (l.t === ' ') out.push(orig[idx++]);
      else if (l.t === '-') {
        idx++;
        deletions++;
      } else {
        out.push(l.text + (l.noEol ? '' : eol));
        additions++;
      }
    }
    cursor = idx;
  });
  for (; cursor < n; cursor++) out.push(orig[cursor]);
  for (let i = 0; i < out.length - 1; i++) if (!out[i].endsWith('\n')) out[i] += '\n';
  return { patched: out.join(''), additions, deletions };
}
