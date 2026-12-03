const LETTER_OR_NUMBER = new RegExp('[\\p{L}\\p{N}]', 'u');
const MARK = new RegExp('\\p{Mn}', 'gu');

export function round4(x: number): number {
  return Math.floor(x * 1e4 + 0.5) / 1e4;
}

export function foldCase(s: string): string {
  return s.normalize('NFKC').toLowerCase().normalize('NFD').replace(MARK, '').replace(/\u03c2/g, '\u03c3');
}

export function tokenize(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ch of foldCase(s)) {
    if (LETTER_OR_NUMBER.test(ch)) cur += ch;
    else if (cur) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Okapi BM25 raw scores (k1=1.2, b=0.75, IDF = ln(1 + (N - n + 0.5) / (n + 0.5))). */
export function bm25Scores(queryTokens: string[], docs: string[][], k1 = 1.2, b = 0.75): number[] {
  const n = docs.length;
  let total = 0;
  for (const d of docs) total += d.length;
  const avgdl = total > 0 ? total / n : 1;
  const terms: string[] = [];
  for (const t of queryTokens) if (!terms.includes(t)) terms.push(t);
  const df = new Map<string, number>();
  const tfs = docs.map((d) => {
    const m = new Map<string, number>();
    for (const t of d) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  });
  for (const term of terms) {
    let c = 0;
    for (const m of tfs) if (m.has(term)) c++;
    df.set(term, c);
  }
  return docs.map((d, i) => {
    let score = 0;
    for (const term of terms) {
      const tf = tfs[i].get(term) ?? 0;
      if (tf === 0) continue;
      const nn = df.get(term) ?? 0;
      const idf = Math.log(1 + (n - nn + 0.5) / (nn + 0.5));
      score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.length) / avgdl));
    }
    return score;
  });
}
