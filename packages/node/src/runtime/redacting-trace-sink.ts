import { MAX_INPUT_CHARS, redactSecrets } from '../lib/patterns.js';
import type { TraceSink } from '../stores.js';
import type { TraceEvent } from '../types.js';

const SENSITIVE_KEY = /pass(?:word|wd)?|secret|token|api[_-]?key|authorization|private[_-]?key|credential/i;
const MAX_DEPTH = 6;

function scrubString(s: string): string {
  if (s.length <= MAX_INPUT_CHARS) return redactSecrets(s).text;
  return redactSecrets(s.slice(0, MAX_INPUT_CHARS)).text + '[TRUNCATED]';
}

function scrub(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (depth >= MAX_DEPTH) return value !== null && typeof value === 'object' ? '[REDACTED_DEPTH]' : value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) && typeof v === 'string' ? '[REDACTED_FIELD]' : scrub(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** TraceSink decorator: redacts secrets from step, message and metadata before recording. Never alters event counts. */
export class RedactingTraceSink implements TraceSink {
  constructor(private readonly inner: TraceSink) {}

  record(sessionId: string, event: TraceEvent): number {
    const safe: TraceEvent = {
      ...event,
      step: scrubString(event.step),
      message: scrubString(event.message),
      metadata: event.metadata === undefined ? undefined : (scrub(event.metadata, 0) as Record<string, unknown>),
    };
    return this.inner.record(sessionId, safe);
  }

  export(sessionId: string): TraceEvent[] {
    return this.inner.export(sessionId);
  }

  clear(sessionId: string): void {
    this.inner.clear(sessionId);
  }
}
