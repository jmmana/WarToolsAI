import { redactTruncating } from '../lib/patterns.js';
import type { TraceSink } from '../stores.js';
import type { TraceEvent } from '../types.js';

const SENSITIVE_KEY = /pass|pwd|secret|token|api[_-]?key|authorization|private[_-]?key|credential|cookie/i;
const MAX_DEPTH = 6;
const REDACTED_FIELD = '[REDACTED_FIELD]';

// Every string under a sensitive key (at any depth) is masked; everything else goes through the PatternEngine.
function scrub(value: unknown, depth: number, sensitive: boolean): unknown {
  if (typeof value === 'string') return sensitive ? REDACTED_FIELD : redactTruncating(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[REDACTED_DEPTH]';
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1, sensitive));
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    // Class instances, Date, Map...: normalize through JSON so nothing reaches the sink unscrubbed.
    let plain: unknown;
    try {
      plain = JSON.parse(JSON.stringify(value));
    } catch {
      return '[REDACTED_UNSERIALIZABLE]';
    }
    return scrub(plain, depth, sensitive);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    Object.defineProperty(out, redactTruncating(k), {
      value: scrub(v, depth + 1, sensitive || SENSITIVE_KEY.test(k)),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

/** TraceSink decorator: redacts secrets from step, message and metadata before recording. Never alters event counts. */
export class RedactingTraceSink implements TraceSink {
  constructor(private readonly inner: TraceSink) {}

  record(sessionId: string, event: TraceEvent): number {
    const safe: TraceEvent = {
      ...event,
      step: scrub(event.step, 0, false) as string,
      message: scrub(event.message, 0, false) as string,
      metadata: event.metadata === undefined ? undefined : (scrub(event.metadata, 0, false) as Record<string, unknown>),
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
