import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

const MAX_WINDOW = 200;

interface Call {
  key: string;
  ok: boolean;
  outputLen: number | null;
}

interface Verdict {
  pattern: string;
  pct: number;
}

const ACTIONS: Record<string, string> = {
  blind_retry_error: 'Stop retrying the same failing call; change the arguments or use a different tool, then replan.',
  repeat_same_call: 'The same call keeps returning; use its output or try a different approach.',
  cycle: 'Break the cycle: replan the steps and avoid repeating this sequence of calls.',
  param_oscillation: 'Stop oscillating between parameter values; decide from the previous results or ask for input.',
  stagnation: 'Calls produce no new output; replan or ask for clarification.',
  none: 'No loop detected; continue.',
};

function invalid(message: string): ToolExecutionError {
  return new ToolExecutionError('INVALID_INPUT', message);
}

function parseWindow(raw: unknown): Call[] {
  if (!Array.isArray(raw)) throw invalid('traceWindow must be an array of { tool, argsHash, ok, outputLen? }.');
  if (raw.length > MAX_WINDOW) throw invalid(`traceWindow must have at most ${MAX_WINDOW} entries.`);
  return raw.map((item, i) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) throw invalid(`traceWindow[${i}] must be an object.`);
    const o = item as Record<string, unknown>;
    if (typeof o.tool !== 'string' || o.tool === '') throw invalid(`traceWindow[${i}].tool must be a non-empty string.`);
    if (typeof o.argsHash !== 'string' || o.argsHash === '') throw invalid(`traceWindow[${i}].argsHash must be a non-empty string.`);
    if (typeof o.ok !== 'boolean') throw invalid(`traceWindow[${i}].ok must be a boolean.`);
    let outputLen: number | null = null;
    if (o.outputLen !== undefined && o.outputLen !== null) {
      if (typeof o.outputLen !== 'number' || !Number.isInteger(o.outputLen) || o.outputLen < 0) {
        throw invalid(`traceWindow[${i}].outputLen must be a non-negative integer.`);
      }
      outputLen = o.outputLen;
    }
    return { key: o.tool + '\u0000' + o.argsHash, ok: o.ok, outputLen };
  });
}

function detect(calls: Call[]): Verdict {
  const n = calls.length;
  const cands: Verdict[] = [];
  // Trailing run of identical calls.
  let run = 0;
  while (run < n && calls[n - 1 - run].key === calls[n - 1].key) run++;
  if (n > 0 && !calls[n - 1].ok) {
    let fails = 0;
    while (fails < run && !calls[n - 1 - fails].ok) fails++;
    if (fails >= 2) cands.push({ pattern: 'blind_retry_error', pct: Math.min(100, 40 + 20 * (fails - 1)) });
  }
  if (run >= 3) cands.push({ pattern: 'repeat_same_call', pct: Math.min(95, 30 + 20 * (run - 2)) });
  // Cycle: smallest period p >= 2 repeating at the tail at least twice.
  for (let p = 2; p * 2 <= n; p++) {
    let t = p;
    while (t < n && calls[n - 1 - t].key === calls[n - 1 - t + p].key) t++;
    const k = Math.floor(t / p);
    if (k < 2) continue;
    const first = calls[n - p].key;
    let constant = true;
    for (let i = n - p; i < n; i++) if (calls[i].key !== first) constant = false;
    if (constant) continue;
    cands.push({ pattern: 'cycle', pct: Math.min(100, 20 + 20 * k) });
    break;
  }
  // Same tool with oscillating arguments.
  const toolOf = (c: Call): string => c.key.slice(0, c.key.indexOf('\u0000'));
  let len = 0;
  while (len < n && toolOf(calls[n - 1 - len]) === toolOf(calls[n - 1])) len++;
  if (len >= 4) {
    const distinct = new Set<string>();
    for (let i = n - len; i < n; i++) distinct.add(calls[i].key);
    if (distinct.size >= 2 && distinct.size * 2 <= len) cands.push({ pattern: 'param_oscillation', pct: Math.min(90, 30 + 10 * len) });
  }
  // Stagnation: successful calls with identical output size.
  let s = 0;
  while (s < n) {
    const c = calls[n - 1 - s];
    if (!c.ok || c.outputLen === null || c.outputLen !== calls[n - 1].outputLen) break;
    s++;
  }
  if (s >= 5) cands.push({ pattern: 'stagnation', pct: Math.min(80, 20 + 10 * s) });
  let best: Verdict = { pattern: 'none', pct: 0 };
  for (const c of cands) if (c.pct > best.pct) best = c;
  return best;
}

export const agentHandlers: ToolHandlerMap = {
  'agent.detect_loop': (ctx) => {
    const calls = parseWindow((ctx.input as Record<string, unknown>).traceWindow);
    const v = detect(calls);
    return { loopProbability: v.pct / 100, pattern: v.pattern, recommendedAction: ACTIONS[v.pattern] };
  },
};
