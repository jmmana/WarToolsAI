import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const traceHandlers: ToolHandlerMap = {
  'trace.log_event': ({ input, sessionId, traceSink }) => {
    const step = String(input.step ?? '');
    const message = String(input.message ?? '');
    if (!step || !message) throw new ToolExecutionError('INVALID_INPUT', 'step and message are required.');
    const level = (['info', 'warn', 'error'].includes(String(input.level)) ? input.level : 'info') as
      | 'info'
      | 'warn'
      | 'error';
    const timestamp = new Date().toISOString();
    const eventCount = traceSink.record(sessionId, {
      timestamp,
      level,
      step,
      message,
      metadata: input.metadata && typeof input.metadata === 'object' ? input.metadata : undefined,
    });
    return { recorded: true, timestamp, eventCount };
  },
};
