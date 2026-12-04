import { ToolExecutionError } from '../runtime/errors.js';
import { round4, sentenceScores, splitSentences } from '../lib/textkit.js';
import type { ToolHandlerMap } from './context.js';

const MAX_CHARS = 200000;
const MAX_SENTENCES = 1000;

export const textSummarizeHandlers: ToolHandlerMap = {
  'text.summarize_extractive': (ctx) => {
    const input = ctx.input as Record<string, any>;
    const text = input.text;
    if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_CHARS) {
      throw new ToolExecutionError('INVALID_INPUT', `text must be a non-empty string (max ${MAX_CHARS} chars).`);
    }
    let maxSentences = 3;
    if (input.maxSentences !== undefined && input.maxSentences !== null) {
      if (!Number.isInteger(input.maxSentences) || input.maxSentences < 1) {
        throw new ToolExecutionError('INVALID_INPUT', 'maxSentences must be an integer >= 1.');
      }
      maxSentences = input.maxSentences;
    }
    let query: string | undefined;
    if (input.queryBias !== undefined && input.queryBias !== null) {
      if (typeof input.queryBias !== 'string') {
        throw new ToolExecutionError('INVALID_INPUT', 'queryBias must be a string.');
      }
      query = input.queryBias;
    }
    const sentences = splitSentences(text);
    if (sentences.length > MAX_SENTENCES) {
      throw new ToolExecutionError('INVALID_INPUT', `text has more than ${MAX_SENTENCES} sentences.`);
    }
    let selected: number[];
    if (maxSentences >= sentences.length) {
      selected = sentences.map((_, i) => i);
    } else {
      const scores = sentenceScores(sentences, query).map(round4);
      const order = sentences.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
      selected = order.slice(0, maxSentences).sort((a, b) => a - b);
    }
    const compressedText = selected.map((i) => sentences[i]).join(' ');
    const ratio = [...compressedText].length / [...text].length;
    return { compressedText, compressionRatio: round4(ratio), selectedIndices: selected };
  },
};
