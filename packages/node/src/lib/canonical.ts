import { createHash } from 'node:crypto';

function invalid(message: string): Error {
  const err = new Error(message) as Error & { code: string };
  err.code = 'INVALID_INPUT';
  return err;
}

/** Canonical JSON (JCS-style): keys sorted by UTF-16 code units, ES number format, no non-ASCII escaping. */
export function canonicalize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw invalid('Non-finite number cannot be canonicalized.');
      return String(value === 0 ? 0 : value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return '[' + value.map((v) => canonicalize(v)).join(',') + ']';
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(obj[k])).join(',') + '}';
    }
    default:
      throw invalid('Unsupported value type for canonical JSON.');
  }
}

/** sha256(canon(args without sessionId/approvalId)) first 16 hex chars. */
export function argsHash(input: Record<string, unknown>): string {
  const copy: Record<string, unknown> = {};
  for (const k of Object.keys(input ?? {})) {
    if (k === 'sessionId' || k === 'approvalId') continue;
    copy[k] = input[k];
  }
  return createHash('sha256').update(canonicalize(copy), 'utf8').digest('hex').slice(0, 16);
}
