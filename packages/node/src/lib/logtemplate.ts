// Deterministic log template clustering (Drain-lite). Mirrored in Python and .NET.
const P = '(^|[^A-Za-z0-9_])';
const L = '(?=$|[^A-Za-z0-9_])';
const H = '[0-9a-fA-F]';
const DT = '[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}:[0-9]{2}([.,][0-9]+)?(Z|[+-][0-9]{2}:?[0-9]{2})?';
const MASK_SOURCES: string[] = [
  `(${DT}|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}:[0-9]{2}:[0-9]{2}([.,][0-9]+)?)`,
  `${H}{8}-${H}{4}-${H}{4}-${H}{4}-${H}{12}`,
  '[0-9]{1,3}([.][0-9]{1,3}){3}',
  '0[xX][0-9a-fA-F]+',
  `${H}{8,}`,
  '[0-9]+([.][0-9]+)?',
];
const MASKS: RegExp[] = MASK_SOURCES.map((m) => new RegExp(P + m + L, 'g'));

export const VAR = '<VAR>';
export const SIMILARITY_PERCENT = 60;
export const RARE_PERCENT = 10;

export function maskLine(line: string): string {
  let s = line.trim();
  for (const re of MASKS) s = s.replace(re, '$1' + VAR);
  return s;
}

export interface LogCluster { template: string; count: number; firstIndex: number; isRare: boolean }

export function clusterLines(lines: string[]): LogCluster[] {
  const tpls: { tokens: string[]; count: number; firstIndex: number }[] = [];
  let total = 0;
  lines.forEach((line, idx) => {
    if (line.trim() === '') return;
    total++;
    const tokens = maskLine(line).split(/[ \t\r\n]+/);
    let best = -1;
    let bestMatches = -1;
    for (let c = 0; c < tpls.length; c++) {
      const t = tpls[c].tokens;
      if (t.length !== tokens.length) continue;
      let m = 0;
      for (let i = 0; i < t.length; i++) if (t[i] === VAR || t[i] === tokens[i]) m++;
      if (m > bestMatches) { bestMatches = m; best = c; }
    }
    if (best >= 0 && bestMatches * 100 >= tokens.length * SIMILARITY_PERCENT) {
      const t = tpls[best].tokens;
      for (let i = 0; i < t.length; i++) if (t[i] !== tokens[i]) t[i] = VAR;
      tpls[best].count++;
    } else {
      tpls.push({ tokens, count: 1, firstIndex: idx });
    }
  });
  const multi = tpls.length > 1;
  return tpls
    .map((t) => ({ template: t.tokens.join(' '), count: t.count, firstIndex: t.firstIndex, isRare: multi && t.count * 100 <= total * RARE_PERCENT }))
    .sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex);
}
