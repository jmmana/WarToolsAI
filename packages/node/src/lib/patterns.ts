// PatternEngine (A6, part 1): secret detection + masking. Output only ever contains masks.
// Parity contract (Node/Python/.NET use the same regex sources): ASCII-only explicit classes (no \b, \s, \w, \d),
// lookbehind guards so a token run can only start a match at its first character, and unbounded runs only
// where the runs of two different start positions cannot overlap. Every scan is linear; input is capped at
// MAX_INPUT_CHARS.
export const MAX_INPUT_CHARS = 200_000;

interface SecretPattern {
  type: string;
  re: RegExp;
  /** true: only the trailing capture group (the value) is masked. */
  valueOnly?: boolean;
  validate?: (value: string) => boolean;
}

// Order = priority for equal starts. Overlapping detections are merged into one mask (never partially kept).
const PATTERNS: SecretPattern[] = [
  {
    type: 'PRIVATE_KEY',
    re: /-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----[^-]*(?:-{1,4}[^-]+)*-----END [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----/g,
  },
  // Unterminated block (truncated log line, cut trace): mask the header and the PEM-looking body.
  {
    type: 'PRIVATE_KEY',
    re: /-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----[A-Za-z0-9+/=:, \t\r\n\\]*(?:-{1,4}[A-Za-z0-9+/=:, \t\r\n\\]+)*/g,
  },
  { type: 'AWS_ACCESS_KEY', re: /(?<![A-Za-z0-9_])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9_])/g },
  { type: 'GITHUB_TOKEN', re: /(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/g },
  { type: 'SLACK_TOKEN', re: /(?<![A-Za-z0-9_-])xox[abeprs]-[A-Za-z0-9-]{10,}/g },
  { type: 'GOOGLE_API_KEY', re: /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{35,}/g },
  { type: 'API_KEY', re: /(?<![A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{20,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,})/g },
  { type: 'JWT', re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g },
  { type: 'BEARER_TOKEN', re: /(?<![A-Za-z0-9_])[Bb]earer[ \t]{1,10}([A-Za-z0-9._~+/-]{20,}=*)/g, valueOnly: true },
  {
    type: 'BASIC_AUTH',
    re: /(?<![A-Za-z0-9_])[Aa]uthorization["']?[ \t]{0,5}[:=][ \t]{0,5}["']?[Bb]asic[ \t]{1,10}([A-Za-z0-9+/]{4,}={0,2})/g,
    valueOnly: true,
  },
  // scheme://user:password@host - the password is everything up to the last '@' of the authority.
  { type: 'URL_PASSWORD', re: /:\/\/[^ \t\r\n:/?#"'<>]*:(?![<${*[%])([^ \t\r\n/?#"'<>]+)(?=@)/g, valueOnly: true },
  {
    type: 'CREDENTIAL_ASSIGNMENT',
    // Key may end a longer identifier (DB_PASSWORD, client_secret, "apiKey", SECRET_KEY_BASE) and be quoted (JSON).
    // Placeholders/references ($X, ${X}, <x>, ***, [REDACTED_..], %X%) are skipped inside the regex.
    re: /(?:passw(?:or)?d|passphrase|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|token|credentials?)(?:[_.-]?(?:key|value|base|hash|id|v?[0-9]{1,3})){0,2}["']?[ \t]{0,5}[:=][ \t]{0,5}(?:"(?![<${*[%])([^"\r\n]{6,})|'(?![<${*[%])([^'\r\n]{6,})|(?![<${*[%])([^ \t\r\n"']{8,}))/gi,
    valueOnly: true,
    // Plain words are not credentials: require a digit, symbol or space.
    validate: (v) => /[^A-Za-z]/.test(v),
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

export function redactSecrets(input: string, mask?: (type: string, value: string) => string): RedactionResult {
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
        const value = m.slice(1).find((g) => g !== undefined) ?? '';
        if (p.validate && !p.validate(value)) {
          // Rejected: rescan from the next start so a rejected value never hides a later secret.
          p.re.lastIndex = m.index + 1;
          continue;
        }
        s = e - value.length;
      }
      spans.push({ s, e, type: p.type, prio });
    }
  });
  spans.sort((a, b) => a.s - b.s || b.e - a.e || a.prio - b.prio);
  let out = '';
  let pos = 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < spans.length; ) {
    const first = spans[i];
    let end = first.e;
    for (i++; i < spans.length && spans[i].s < end; i++) end = Math.max(end, spans[i].e);
    out += input.slice(pos, first.s) + (mask ? mask(first.type, input.slice(first.s, end)) : `[REDACTED_${first.type}]`);
    pos = end;
    counts.set(first.type, (counts.get(first.type) ?? 0) + 1);
  }
  out += input.slice(pos);
  const findings = [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([type, count]) => ({ type, count }));
  return { text: out, findings };
}

function isAsciiSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13);
}

/** Redacts a string of any length. Past MAX_INPUT_CHARS it truncates, never keeping a token cut in half. */
export function redactTruncating(s: string): string {
  if (s.length <= MAX_INPUT_CHARS) return redactSecrets(s).text;
  let cut = MAX_INPUT_CHARS;
  // A secret split by the cut no longer matches its pattern: drop the partial run instead of leaking it.
  if (!isAsciiSpace(s.charCodeAt(cut))) while (cut > 0 && !isAsciiSpace(s.charCodeAt(cut - 1))) cut--;
  return redactSecrets(s.slice(0, cut)).text + '[TRUNCATED]';
}
