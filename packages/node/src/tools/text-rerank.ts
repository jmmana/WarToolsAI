import { ToolExecutionError } from '../runtime/errors.js';
import { bm25Scores, round4, tokenize } from '../lib/textkit.js';
import type { ToolHandlerMap } from './context.js';

const MAX_CHUNKS = 1000;

export const textRerankHandlers: ToolHandlerMap = {
  'text.rerank_chunks': (ctx) => {
    const input = ctx.input as Record<string, any>;
    const query = input.query;
    if (typeof query !== 'string' || query.trim() === '') {
      throw new ToolExecutionError('INVALID_INPUT', 'query must be a non-empty string.');
    }
    const chunks = input.chunks;
    if (!Array.isArray(chunks) || chunks.length === 0 || chunks.length > MAX_CHUNKS) {
      throw new ToolExecutionError('INVALID_INPUT', `chunks must be a non-empty array (max ${MAX_CHUNKS}).`);
    }
    const texts: string[] = [];
    const ids: Array<string | undefined> = [];
    for (const c of chunks) {
      if (typeof c === 'string') {
        texts.push(c);
        ids.push(undefined);
      } else if (c && typeof c === 'object' && typeof (c as any).text === 'string') {
        texts.push((c as any).text);
        const id = (c as any).id;
        ids.push(typeof id === 'string' ? id : undefined);
      } else {
        throw new ToolExecutionError('INVALID_INPUT', 'Each chunk must be a string or an object with a string text.');
      }
    }
    let topK = texts.length;
    if (input.topK !== undefined) {
      if (!Number.isInteger(input.topK) || input.topK < 1) {
        throw new ToolExecutionError('INVALID_INPUT', 'topK must be an integer >= 1.');
      }
      topK = Math.min(input.topK, texts.length);
    }
    const scores = bm25Scores(tokenize(query), texts.map(tokenize));
    const order = texts.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
    const ranked = order.slice(0, topK).map((i) => {
      const item: Record<string, unknown> = { index: i };
      if (ids[i] !== undefined) item.id = ids[i];
      item.score = round4(scores[i]);
      item.text = texts[i];
      return item;
    });
    return { ranked, totalChunks: texts.length };
  },
};
