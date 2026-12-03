import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

function evaluateMathAst(expression: string): number {
  let pos = 0;
  const src = expression.trim();
  if (!src) throw new ToolExecutionError('EXPRESSION_ERROR', 'Expression cannot be empty.');
  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };
  const peek = () => {
    skipWs();
    return src[pos];
  };

  const parseExpression = (): number => parseAddSub();
  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (true) {
      const ch = peek();
      if (ch === '+') {
        pos++;
        left += parseMulDiv();
      } else if (ch === '-') {
        pos++;
        left -= parseMulDiv();
      } else break;
    }
    return left;
  };
  const parseMulDiv = (): number => {
    let left = parsePower();
    while (true) {
      const ch = peek();
      if (ch === '*') {
        pos++;
        left *= parsePower();
      } else if (ch === '/') {
        pos++;
        const d = parsePower();
        if (d === 0) throw new ToolExecutionError('DIVISION_BY_ZERO', 'Division by zero.');
        left /= d;
      } else if (ch === '%') {
        pos++;
        const d = parsePower();
        if (d === 0) throw new ToolExecutionError('DIVISION_BY_ZERO', 'Modulo by zero.');
        left %= d;
      } else break;
    }
    return left;
  };
  const parsePower = (): number => {
    const base = parseUnary();
    if (peek() === '^') {
      pos++;
      return Math.pow(base, parsePower());
    }
    return base;
  };
  const parseUnary = (): number => {
    const ch = peek();
    if (ch === '-') {
      pos++;
      return -parseUnary();
    }
    if (ch === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };
  const parsePrimary = (): number => {
    const ch = peek();
    if (ch === '(') {
      pos++;
      const val = parseExpression();
      if (peek() !== ')') throw new ToolExecutionError('EXPRESSION_ERROR', 'Missing closing parenthesis.');
      pos++;
      return val;
    }
    if (/[0-9.]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[0-9.]/.test(src[pos])) pos++;
      const num = Number(src.slice(start, pos));
      if (Number.isNaN(num)) throw new ToolExecutionError('EXPRESSION_ERROR', 'Invalid number literal.');
      return num;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[a-zA-Z0-9_]/.test(src[pos])) pos++;
      const ident = src.slice(start, pos).toLowerCase();
      if (ident === 'pi') return Math.PI;
      if (ident === 'e') return Math.E;
      if (peek() !== '(') throw new ToolExecutionError('EXPRESSION_ERROR', `Unknown identifier "${ident}".`);
      pos++;
      const args: number[] = [];
      if (peek() !== ')') {
        while (true) {
          args.push(parseExpression());
          if (peek() === ',') pos++;
          else break;
        }
      }
      if (peek() !== ')') throw new ToolExecutionError('EXPRESSION_ERROR', `Expected ")" after ${ident}.`);
      pos++;
      switch (ident) {
        case 'round': {
          const f = Math.pow(10, args[1] ?? 0);
          return Math.round(args[0] * f) / f;
        }
        case 'ceil':
          return Math.ceil(args[0]);
        case 'floor':
          return Math.floor(args[0]);
        case 'sqrt':
          if (args[0] < 0) throw new ToolExecutionError('EXPRESSION_ERROR', 'sqrt input must be non-negative.');
          return Math.sqrt(args[0]);
        case 'abs':
          return Math.abs(args[0]);
        case 'min':
          return Math.min(...args);
        case 'max':
          return Math.max(...args);
        default:
          throw new ToolExecutionError('EXPRESSION_ERROR', `Unsupported function "${ident}".`);
      }
    }
    throw new ToolExecutionError('EXPRESSION_ERROR', `Unexpected character "${ch ?? 'EOF'}".`);
  };

  const result = parseExpression();
  skipWs();
  if (pos < src.length) throw new ToolExecutionError('EXPRESSION_ERROR', `Unexpected token "${src.slice(pos)}".`);
  return result;
}

export const mathHandlers: ToolHandlerMap = {
  'math.eval': ({ input }) => {
    const value = evaluateMathAst(String(input.expression ?? ''));
    const precision = typeof input.precision === 'number' ? Math.max(0, Math.min(input.precision, 12)) : null;
    return {
      result: precision !== null ? value.toFixed(precision) : String(value),
      numeric: precision !== null ? Number(value.toFixed(precision)) : value,
    };
  },
  'math.stats': ({ input }) => {
    const values = Array.isArray(input.values) ? input.values.map(Number).filter((n) => !Number.isNaN(n)) : [];
    if (values.length === 0) throw new ToolExecutionError('INVALID_INPUT', 'values must be a non-empty number array.');
    const sorted = [...values].sort((a, b) => a - b);
    const count = sorted.length;
    const sum = sorted.reduce((a, b) => a + b, 0);
    const mean = sum / count;
    const mid = Math.floor(count / 2);
    const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / count;
    const p95Idx = Math.min(count - 1, Math.ceil(0.95 * count) - 1);
    return {
      count,
      sum: Number(sum.toFixed(6)),
      mean: Number(mean.toFixed(6)),
      median,
      min: sorted[0],
      max: sorted[count - 1],
      stdDev: Number(Math.sqrt(variance).toFixed(6)),
      p95: sorted[p95Idx],
    };
  },
  'math.convert_unit': ({ input }) => {
    const value = Number(input.value);
    const fromUnit = String(input.fromUnit ?? '');
    const toUnit = String(input.toUnit ?? '');
    if (Number.isNaN(value) || !fromUnit || !toUnit) {
      throw new ToolExecutionError('INVALID_INPUT', 'value, fromUnit, and toUnit are required.');
    }
    const tempUnits = new Set(['C', 'F', 'K']);
    if (tempUnits.has(fromUnit.toUpperCase()) && tempUnits.has(toUnit.toUpperCase())) {
      const f = fromUnit.toUpperCase();
      const t = toUnit.toUpperCase();
      const c = f === 'C' ? value : f === 'F' ? ((value - 32) * 5) / 9 : value - 273.15;
      const out = t === 'C' ? c : t === 'F' ? (c * 9) / 5 + 32 : c + 273.15;
      return { value: Number(out.toFixed(6)), unit: toUnit };
    }
    const tables: Array<Record<string, number>> = [
      { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, in: 0.0254 },
      { kg: 1, g: 0.001, mg: 1e-6, lb: 0.45359237, oz: 0.028349523125 },
      { s: 1, ms: 0.001, min: 60, h: 3600, d: 86400 },
      { B: 1, KB: 1000, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 },
    ];
    const group = tables.find((tbl) => fromUnit in tbl && toUnit in tbl);
    if (!group) throw new ToolExecutionError('UNSUPPORTED_UNIT', `Cannot convert "${fromUnit}" to "${toUnit}".`);
    return { value: Number(((value * group[fromUnit]) / group[toUnit]).toFixed(6)), unit: toUnit };
  },
};
