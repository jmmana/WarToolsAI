import { ToolExecutionError } from '../runtime/errors.js';
import { clusterLines } from '../lib/logtemplate.js';
import type { ToolHandlerMap } from './context.js';

const MAX_LINES = 10000;
const MAX_CLUSTERS = 500;

export const logsHandlers: ToolHandlerMap = {
  'logs.cluster_templates': (ctx) => {
    const input = ctx.input as Record<string, any>;
    const lines = input.lines;
    if (!Array.isArray(lines) || lines.some((l) => typeof l !== 'string')) {
      throw new ToolExecutionError('INVALID_INPUT', 'lines must be an array of strings.');
    }
    if (lines.length > MAX_LINES) {
      throw new ToolExecutionError('INVALID_INPUT', `lines must have at most ${MAX_LINES} entries.`);
    }
    let maxClusters = 50;
    if (input.maxClusters !== undefined && input.maxClusters !== null) {
      if (!Number.isInteger(input.maxClusters) || input.maxClusters < 1 || input.maxClusters > MAX_CLUSTERS) {
        throw new ToolExecutionError('INVALID_INPUT', `maxClusters must be an integer between 1 and ${MAX_CLUSTERS}.`);
      }
      maxClusters = input.maxClusters;
    }
    const all = clusterLines(lines);
    return { clusters: all.slice(0, maxClusters), totalClusters: all.length };
  },
};
