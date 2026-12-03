import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const encodingHandlers: ToolHandlerMap = {
  'encoding.base64': ({ input }) => {
    const raw = String(input.input ?? '');
    const action = String(input.action ?? 'encode');
    const urlSafe = Boolean(input.urlSafe);
    if (action === 'encode') return { output: Buffer.from(raw, 'utf8').toString(urlSafe ? 'base64url' : 'base64') };
    if (action === 'decode') return { output: Buffer.from(raw, urlSafe ? 'base64url' : 'base64').toString('utf8') };
    throw new ToolExecutionError('INVALID_INPUT', 'action must be encode or decode.');
  },
  'encoding.jwt_inspect': ({ input }) => {
    const parts = String(input.token ?? '').split('.');
    if (parts.length < 2) throw new ToolExecutionError('INVALID_JWT', 'Token must contain header and payload.');
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      const exp = typeof payload.exp === 'number' ? payload.exp * 1000 : null;
      return { header, payload, isExpired: exp !== null ? Date.now() >= exp : false, expiresAt: exp !== null ? new Date(exp).toISOString() : null };
    } catch {
      throw new ToolExecutionError('INVALID_JWT', 'Could not decode JWT header or payload.');
    }
  },
};
