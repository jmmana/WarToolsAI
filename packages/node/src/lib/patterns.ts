// PatternEngine (A6, part 1): secret detection + masking. Output only ever contains masks.
// Every regex is linear: bounded quantifiers, no nested repetition, input capped at MAX_INPUT_CHARS.
export const MAX_INPUT_CHARS = 200_000;

interface SecretPattern {
  type: string;
  re: RegExp;
  /** true: only the trailing capture group (the value) is masked. */
  valueOnly?: boolean;
  validate?: (value: string) => boolean;
}

const PLACEHOLDER_START = /^[<${*[%]/;

// Order = priority for equal starts. Overlaps: earliest start wins, then longest.
const PATTERNS: SecretPattern[] = [
  { type: 'PRIVATE_KEY', re: /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?-----END [A-Z ]{0,30}PRIVATE KEY-----/g },
  { type: 'AWS_ACCESS_KEY', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { type: 'GITHUB_TOKEN', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})/g },
  { type: 'SLACK_TOKEN', re: /\bxox[abprs]-[A-Za-z0-9-]{10,200}/g },
  { type: 'API_KEY', re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,200}/g },
  { type: 'JWT', re: /\beyJ[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{5,2000}/g },
  { type: 'BEARER_TOKEN', re: /\bBearer[ \t]+[A-Za-z0-9._~+/-]{20,500}=*/g, valueOnly: true },
  {
    type: 'CREDENTIAL_ASSIGNMENT',
    re: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|token)\b[ \t]{0,5}[:=][ \t]{0,5}["']?([^\s"']{8,200})/gi,
    valueOnly: true,
    // Skip placeholders/references and plain words (needs a digit or symbol).
    validate: (v) => !PLACEHOLDER_START.test(v) && /[0-9]|[^A-Za-z0-9]/.test(v),
  },
];

export interface RedactionResult {
  text: string;
  findings: Array<{ type: string; count: number }>;
}

interface Span {
  s: number;
  e: number;
  type: string;
  prio: number;
}

export function redactSecrets(input: string): RedactionResult {
  if (input.length > MAX_INPUT_CHARS) throw new RangeError('input too large');
  const spans: Span[] = [];
  PATTERNS.forEach((p, prio) => {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(input)) !== null) {
      if (m[0].length === 0) {
        p.re.lastIndex++;
        continue;
      }
      let s = m.index;
      const e = m.index + m[0].length;
      if (p.valueOnly) {
        const value = p.type === 'BEARER_TOKEN' ? m[0].replace(/^Bearer[ \t]+/, '') : (m[1] ?? '');
        if (p.validate && !p.validate(value)) continue;
        s = e - value.length;
      }
      spans.push({ s, e, type: p.type, prio });
    }
  });
  spans.sort((a, b) => a.s - b.s || b.e - a.e || a.prio - b.prio);
  let out = '';
  let pos = 0;
  const counts = new Map<string, number>();
  for (const sp of spans) {
    if (sp.s < pos) continue;
    out += input.slice(pos, sp.s) + `[REDACTED_${sp.type}]`;
    pos = sp.e;
    counts.set(sp.type, (counts.get(sp.type) ?? 0) + 1);
  }
  out += input.slice(pos);
  const findings = [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([type, count]) => ({ type, count }));
  return { text: out, findings };
}
