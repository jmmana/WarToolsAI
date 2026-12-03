export interface DiffResult {
  unifiedDiff: string;
  additions: number;
  deletions: number;
}

interface Line {
  text: string;
  noEol: boolean;
  key: string;
}

interface Op {
  t: ' ' | '-' | '+';
  line: Line;
}

const MAX_LINES = 2000;
const MAX_CELLS = 1_000_000;

export function splitLines(s: string): Line[] {
  if (s === '') return [];
  const parts = s.split('\n');
  let noEol = true;
  if (parts[parts.length - 1] === '') {
    parts.pop();
    noEol = false;
  }
  return parts.map((text, i) => {
    const ne = noEol && i === parts.length - 1;
    return { text, noEol: ne, key: ne ? `${text}\u0000` : text };
  });
}

function range(start: number, len: number): string {
  return len === 1 ? `${start}` : `${start},${len}`;
}

/** Standard unified diff. Returns null when the input is too large. */
export function buildUnifiedDiff(original: string, updated: string, contextLines = 3): DiffResult | null {
  const ctx = Math.max(0, Math.min(20, Math.floor(contextLines)));
  const a = splitLines(original);
  const b = splitLines(updated);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre].key === b[pre].key) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf].key === b[b.length - 1 - suf].key) suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  const n = am.length;
  const m = bm.length;
  if (n > MAX_LINES || m > MAX_LINES || n * m > MAX_CELLS) return null;
  const w = m + 1;
  const tbl = new Int32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      tbl[i * w + j] =
        am[i].key === bm[j].key ? tbl[(i + 1) * w + j + 1] + 1 : Math.max(tbl[(i + 1) * w + j], tbl[i * w + j + 1]);
    }
  }
  const ops: Op[] = [];
  for (let i = 0; i < pre; i++) ops.push({ t: ' ', line: a[i] });
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (am[i].key === bm[j].key) {
      ops.push({ t: ' ', line: am[i] });
      i++;
      j++;
    } else if (tbl[(i + 1) * w + j] >= tbl[i * w + j + 1]) {
      ops.push({ t: '-', line: am[i++] });
    } else {
      ops.push({ t: '+', line: bm[j++] });
    }
  }
  while (i < n) ops.push({ t: '-', line: am[i++] });
  while (j < m) ops.push({ t: '+', line: bm[j++] });
  for (let k = a.length - suf; k < a.length; k++) ops.push({ t: ' ', line: a[k] });

  const changes: number[] = [];
  let additions = 0;
  let deletions = 0;
  ops.forEach((o, idx) => {
    if (o.t !== ' ') changes.push(idx);
    if (o.t === '+') additions++;
    if (o.t === '-') deletions++;
  });
  if (changes.length === 0) return { unifiedDiff: '', additions: 0, deletions: 0 };

  let out = '--- original\n+++ updated\n';
  let k = 0;
  while (k < changes.length) {
    let end = k;
    while (end + 1 < changes.length && changes[end + 1] - changes[end] - 1 <= 2 * ctx) end++;
    const from = Math.max(0, changes[k] - ctx);
    const to = Math.min(ops.length - 1, changes[end] + ctx);
    let oldBefore = 0;
    let newBefore = 0;
    for (let x = 0; x < from; x++) {
      if (ops[x].t !== '+') oldBefore++;
      if (ops[x].t !== '-') newBefore++;
    }
    let oldLen = 0;
    let newLen = 0;
    let body = '';
    for (let x = from; x <= to; x++) {
      const o = ops[x];
      if (o.t !== '+') oldLen++;
      if (o.t !== '-') newLen++;
      body += `${o.t}${o.line.text}\n`;
      if (o.line.noEol) body += '\\ No newline at end of file\n';
    }
    const oldStart = oldLen === 0 ? oldBefore : oldBefore + 1;
    const newStart = newLen === 0 ? newBefore : newBefore + 1;
    out += `@@ -${range(oldStart, oldLen)} +${range(newStart, newLen)} @@\n${body}`;
    k = end + 1;
  }
  return { unifiedDiff: out, additions, deletions };
}
