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

const ABBREVIATIONS = new Set([
  'dr', 'dra', 'sr', 'sra', 'srta', 'mr', 'mrs', 'ms', 'prof', 'ing', 'lic', 'vs', 'fig', 'eg', 'ie',
  'e.g', 'i.e', 'u.s', 'u.k', 'st', 'jr', 'inc', 'ltd', 'co', 'cap', 'pag', 'pp', 'aprox', 'dept',
]);
const TERMINATORS = '.!?\u2026';
const CLOSERS = ')]}"\'\u00bb\u201d\u2019';
const OPENERS = '([{"\'\u00ab\u201c\u2018';
const WS = ' \t\n\r\f\v\u00a0\u2028\u2029';

function isWs(c: string): boolean {
  return WS.includes(c);
}

/** Sentence segmenter: abbreviations, initials, decimals, URLs, emails, ellipsis, paragraph breaks. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  const push = (a: number, b: number) => {
    let s = a;
    let e = b;
    while (s < e && isWs(text[s])) s++;
    while (e > s && isWs(text[e - 1])) e--;
    if (e > s) out.push(text.slice(s, e));
  };
  const n = text.length;
  let start = 0;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (TERMINATORS.includes(c)) {
      let j = i;
      while (j < n && TERMINATORS.includes(text[j])) j++;
      let k = j;
      while (k < n && CLOSERS.includes(text[k])) k++;
      if (k >= n || isWs(text[k])) {
        let boundary = true;
        if (c === '.' && j === i + 1) {
          let t = i;
          while (t > 0 && !isWs(text[t - 1])) t--;
          let s = t;
          while (s < i && OPENERS.includes(text[s])) s++;
          const tok = foldCase(text.slice(s, i));
          if (ABBREVIATIONS.has(tok) || (tok.length === 1 && tok >= 'a' && tok <= 'z')) boundary = false;
        }
        if (boundary) {
          push(start, k);
          start = k;
        }
      }
      i = k;
    } else if (c === '\n') {
      let j = i + 1;
      let count = 1;
      while (j < n && isWs(text[j])) {
        if (text[j] === '\n') count++;
        j++;
      }
      if (count >= 2) {
        push(start, i);
        start = j;
      }
      i = j;
    } else {
      i++;
    }
  }
  push(start, n);
  return out;
}

type SparseVec = { terms: string[]; w: Map<string, number>; norm: number };

function makeVec(tokens: string[], idf: Map<string, number>): SparseVec {
  const tf = new Map<string, number>();
  const terms: string[] = [];
  for (const t of tokens) {
    if (!idf.has(t)) continue;
    if (!tf.has(t)) terms.push(t);
    tf.set(t, (tf.get(t) ?? 0) + 1);
  }
  const w = new Map<string, number>();
  let sq = 0;
  for (const t of terms) {
    const x = (tf.get(t) as number) * (idf.get(t) as number);
    w.set(t, x);
    sq += x * x;
  }
  return { terms, w, norm: Math.sqrt(sq) };
}

function cosine(a: SparseVec, b: SparseVec): number {
  if (a.norm === 0 || b.norm === 0) return 0;
  let dot = 0;
  for (const t of a.terms) {
    const y = b.w.get(t);
    if (y !== undefined) dot += (a.w.get(t) as number) * y;
  }
  return dot / (a.norm * b.norm);
}

/** TF-IDF cosine centrality per sentence (idf = ln((1+N)/(1+df)) + 1), optionally biased toward a query. */
export function sentenceScores(sentences: string[], query?: string): number[] {
  const docs = sentences.map(tokenize);
  const n = docs.length;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = new Map<string, number>();
  for (const [t, c] of df) idf.set(t, Math.log((1 + n) / (1 + c)) + 1);
  const vecs = docs.map((d) => makeVec(d, idf));
  const q = query === undefined ? null : makeVec(tokenize(query), idf);
  const useQ = q !== null && q.terms.length > 0;
  return vecs.map((v, i) => {
    let central = 0;
    for (let j = 0; j < n; j++) if (j !== i) central += cosine(v, vecs[j]);
    if (n > 1) central /= n - 1;
    return useQ ? 0.5 * central + 0.5 * cosine(v, q as SparseVec) : central;
  });
}
