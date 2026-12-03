import crypto from 'node:crypto';
import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const cryptoHandlers: ToolHandlerMap = {
  'crypto.hash': ({ input }) => {
    const algo = String(input.algorithm ?? 'sha256').toLowerCase();
    if (!['sha256', 'sha384', 'sha512'].includes(algo)) {
      throw new ToolExecutionError('INVALID_INPUT', 'algorithm must be sha256, sha384, or sha512.');
    }
    const enc = input.encoding === 'base64' ? 'base64' : 'utf8';
    const digestBuf = crypto.createHash(algo).update(Buffer.from(String(input.content ?? ''), enc)).digest();
    return { algorithm: algo, hex: digestBuf.toString('hex'), base64: digestBuf.toString('base64') };
  },
  'crypto.uuid': ({ input }) => {
    const version = input.version ?? 'v4';
    if (version !== 'v4' && version !== 'v7' && version !== 'ulid') {
      throw new ToolExecutionError('INVALID_INPUT', 'version must be v4, v7, or ulid.');
    }
    const count = Math.max(1, Math.min(Number(input.count ?? 1), 50));
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      if (version === 'v7') {
        const ts = BigInt(Date.now());
        const bytes = crypto.randomBytes(16);
        bytes[0] = Number((ts >> 40n) & 0xffn);
        bytes[1] = Number((ts >> 32n) & 0xffn);
        bytes[2] = Number((ts >> 24n) & 0xffn);
        bytes[3] = Number((ts >> 16n) & 0xffn);
        bytes[4] = Number((ts >> 8n) & 0xffn);
        bytes[5] = Number(ts & 0xffn);
        bytes[6] = (bytes[6] & 0x0f) | 0x70;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const h = bytes.toString('hex');
        ids.push(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
      } else if (version === 'ulid') {
        const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
        let t = Date.now();
        let timePart = '';
        for (let j = 0; j < 10; j++) {
          timePart = alphabet[t % 32] + timePart;
          t = Math.floor(t / 32);
        }
        const rand = crypto.randomBytes(16);
        let randPart = '';
        for (let j = 0; j < 16; j++) randPart += alphabet[rand[j] % 32];
        ids.push(timePart + randPart);
      } else {
        ids.push(crypto.randomUUID());
      }
    }
    return { ids };
  },
};
