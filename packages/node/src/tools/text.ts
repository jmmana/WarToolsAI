import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

function luhnValid(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export const textHandlers: ToolHandlerMap = {
  'text.chunk': ({ input }) => {
    const text = String(input.text ?? '');
    const maxChars = Math.max(20, Number(input.maxChars ?? 500));
    const overlap = Math.max(0, Math.min(Number(input.overlapChars ?? 0), Math.floor(maxChars / 2)));
    const strategy = String(input.strategy ?? 'paragraph');
    const units =
      strategy === 'markdown'
        ? text.split(/(?=^#{1,6}\s)/m).filter(Boolean)
        : strategy === 'sentence'
          ? text.split(/(?<=[.!?])\s+/).filter(Boolean)
          : text.split(/\n{2,}/).filter(Boolean);
    const chunks: Array<{ index: number; text: string; charCount: number }> = [];
    let buffer = '';
    for (const unit of units) {
      if (buffer.length + unit.length + 1 <= maxChars) {
        buffer = buffer ? `${buffer}\n${unit}` : unit;
      } else {
        if (buffer) chunks.push({ index: chunks.length, text: buffer, charCount: buffer.length });
        const tail = overlap > 0 && buffer ? buffer.slice(-overlap) : '';
        buffer = `${tail}${tail ? '\n' : ''}${unit}`.slice(0, maxChars);
      }
    }
    if (buffer) chunks.push({ index: chunks.length, text: buffer, charCount: buffer.length });
    return { chunks, totalChunks: chunks.length };
  },
  'text.regex_extract': ({ input }) => {
    const text = String(input.text ?? '').slice(0, 100000);
    const pattern = String(input.pattern ?? '');
    if (!pattern) throw new ToolExecutionError('INVALID_INPUT', 'pattern is required.');
    const flags = typeof input.flags === 'string' && input.flags ? input.flags : 'g';
    const normalizedFlags = flags.includes('g') ? flags : `${flags}g`;
    const maxMatches = Math.min(Number(input.maxMatches ?? 50), 200);
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, normalizedFlags);
    } catch {
      throw new ToolExecutionError('INVALID_REGEX', 'Invalid regular expression pattern.');
    }
    const matches: Array<{ fullMatch: string; groups: string[]; index: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null && matches.length < maxMatches) {
      matches.push({ fullMatch: m[0], groups: m.slice(1).map((g) => g ?? ''), index: m.index });
      if (m[0].length === 0) regex.lastIndex++;
    }
    return { matches, count: matches.length };
  },
  'text.count_tokens_approx': ({ input }) => {
    if (typeof input.text !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'text must be a string.');
    const text = input.text;
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split(/\r?\n/).length : 0;
    return { approxTokens: Math.max(words > 0 ? 1 : 0, Math.ceil(chars / 4)), words, lines, chars };
  },
  'text.diff': ({ input }) => {
    if (typeof input.original !== 'string' || typeof input.updated !== 'string') {
      throw new ToolExecutionError('INVALID_INPUT', 'original and updated must be strings.');
    }
    const a = String(input.original ?? '').split('\n');
    const b = String(input.updated ?? '').split('\n');
    const lines: string[] = ['--- original', '+++ updated'];
    let additions = 0;
    let deletions = 0;
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      if (a[i] === b[i]) {
        if (a[i] !== undefined) lines.push(` ${a[i]}`);
      } else {
        if (a[i] !== undefined) {
          lines.push(`-${a[i]}`);
          deletions++;
        }
        if (b[i] !== undefined) {
          lines.push(`+${b[i]}`);
          additions++;
        }
      }
    }
    return { unifiedDiff: lines.join('\n'), additions, deletions };
  },
  'text.redact_pii': ({ input }) => {
    if (typeof input.text !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'text must be a string.');
    let text = input.text;
    const allowedTypes = new Set<string>(
      Array.isArray(input.types) && input.types.length > 0 ? input.types : ['email', 'phone', 'card', 'ip', 'secret'],
    );
    const detected = new Set<string>();
    let findingsCount = 0;
    if (allowedTypes.has('email')) {
      text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => {
        detected.add('email');
        findingsCount++;
        return '[REDACTED_EMAIL]';
      });
    }
    if (allowedTypes.has('secret')) {
      text = text.replace(/\b(?:sk_(?:live|test)_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{16,})\b/g, () => {
        detected.add('secret');
        findingsCount++;
        return '[REDACTED_SECRET]';
      });
    }
    if (allowedTypes.has('card')) {
      text = text.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
        const digits = match.replace(/\D/g, '');
        if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
          detected.add('card');
          findingsCount++;
          return '[REDACTED_CARD]';
        }
        return match;
      });
    }
    if (allowedTypes.has('ip')) {
      text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (match) => {
        if (match.split('.').every((n) => Number(n) <= 255)) {
          detected.add('ip');
          findingsCount++;
          return '[REDACTED_IP]';
        }
        return match;
      });
    }
    if (allowedTypes.has('phone')) {
      text = text.replace(/(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, () => {
        detected.add('phone');
        findingsCount++;
        return '[REDACTED_PHONE]';
      });
    }
    return { redactedText: text, findingsCount, typesDetected: Array.from(detected) };
  },
  'text.template_render': ({ input }) => {
    const template = String(input.template ?? '');
    const vars = (input.variables && typeof input.variables === 'object' ? input.variables : {}) as Record<string, unknown>;
    const strict = Boolean(input.strict);
    const missingVariables: string[] = [];
    const rendered = template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key: string) => {
      if (key in vars && vars[key] !== undefined && vars[key] !== null) return String(vars[key]);
      missingVariables.push(key);
      return '';
    });
    if (strict && missingVariables.length > 0) {
      throw new ToolExecutionError('MISSING_TEMPLATE_VARIABLES', `Missing template variables: ${missingVariables.join(', ')}`);
    }
    return { rendered, missingVariables };
  },
};
