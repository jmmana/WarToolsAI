import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const kvHandlers: ToolHandlerMap = {
  'kv.set': ({ input, sessionId, store }) => {
    const key = String(input.key ?? '');
    if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
    const namespace = String(input.namespace ?? 'default');
    const ttl = typeof input.ttlSeconds === 'number' && input.ttlSeconds > 0 ? input.ttlSeconds : null;
    const expiresAtMs = ttl ? Date.now() + ttl * 1000 : null;
    store.set(sessionId, namespace, key, {
      value: input.value ?? null,
      updatedAt: new Date().toISOString(),
      expiresAtMs,
    });
    return {
      key,
      namespace,
      expiresAt: expiresAtMs ? new Date(expiresAtMs).toISOString() : null,
      stored: true,
    };
  },
  'kv.get': ({ input, sessionId, store }) => {
    const key = String(input.key ?? '');
    if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
    const namespace = String(input.namespace ?? 'default');
    const entry = store.get(sessionId, namespace, key);
    if (!entry) return { found: false, key, value: null, updatedAt: null };
    return { found: true, key, value: entry.value, updatedAt: entry.updatedAt };
  },
  'kv.delete': ({ input, sessionId, store }) => {
    const key = String(input.key ?? '');
    if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
    const namespace = String(input.namespace ?? 'default');
    return { deleted: store.delete(sessionId, namespace, key), key };
  },
  'kv.list': ({ input, sessionId, store }) => {
    if (
      (input.limit != null && typeof input.limit !== 'number') ||
      (input.namespace != null && typeof input.namespace !== 'string') ||
      (input.prefix != null && typeof input.prefix !== 'string')
    ) {
      throw new ToolExecutionError('INVALID_INPUT', 'namespace and prefix must be strings and limit a number.');
    }
    const namespace = String(input.namespace ?? 'default');
    const prefix = String(input.prefix ?? '');
    const limit = Math.max(1, Math.min(Number(input.limit ?? 100), 500));
    const keys = store.list(sessionId, namespace, prefix).slice(0, limit);
    return { keys, count: keys.length };
  },
  'kv.incr': ({ input, sessionId, store }) => {
    const key = String(input.key ?? '');
    if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
    const delta = typeof input.delta === 'number' ? input.delta : 1;
    const namespace = String(input.namespace ?? 'default');
    const existing = store.get(sessionId, namespace, key);
    const currentNum = existing && typeof existing.value === 'number' ? existing.value : 0;
    const nextNum = currentNum + delta;
    store.set(sessionId, namespace, key, {
      value: nextNum,
      updatedAt: new Date().toISOString(),
      expiresAtMs: existing?.expiresAtMs ?? null,
    });
    return { key, value: nextNum };
  },
  'kv.search': ({ input, sessionId, store }) => {
    if (
      typeof input.query !== 'string' ||
      !input.query.trim() ||
      (input.namespace != null && typeof input.namespace !== 'string') ||
      (input.limit != null && typeof input.limit !== 'number')
    ) {
      throw new ToolExecutionError('INVALID_INPUT', 'query is required (non-empty string); namespace must be a string and limit a number.');
    }
    const namespace = String(input.namespace ?? 'default');
    const limit = Math.max(1, Math.min(Math.trunc(Number(input.limit ?? 10)), 50));
    const terms = [...new Set(input.query.toLowerCase().split(/\s+/).filter(Boolean))];
    const found: Array<{ key: string; score: number; snippet: string }> = [];
    for (const key of store.list(sessionId, namespace, '')) {
      const entry = store.get(sessionId, namespace, key);
      if (!entry) continue;
      const text = typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value ?? null);
      const lowKey = key.toLowerCase();
      const lowText = text.toLowerCase();
      let score = 0;
      let first = -1;
      let all = true;
      for (const term of terms) {
        const inKey = lowKey.includes(term);
        const at = lowText.indexOf(term);
        if (!inKey && at < 0) { all = false; break; }
        score += (inKey ? 2 : 0) + (at >= 0 ? 1 : 0);
        if (at >= 0 && (first < 0 || at < first)) first = at;
      }
      if (!all) continue;
      const start = Math.max(0, first < 0 ? 0 : first - 30);
      const end = Math.min(text.length, start + 80);
      found.push({ key, score, snippet: (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '') });
    }
    found.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const matches = found.slice(0, limit);
    return { matches, count: matches.length };
  },
};
