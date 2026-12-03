import { applyPatch, parsePatch, PatchError } from '../lib/patchapply.js';
import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const textPatchHandlers: ToolHandlerMap = {
  'text.apply_patch': (ctx) => {
    const input = ctx.input as Record<string, unknown>;
    const original = input.original;
    const patch = input.patch;
    if (typeof original !== 'string') throw new ToolExecutionError('INVALID_INPUT', '"original" must be a string.', true);
    if (typeof patch !== 'string') throw new ToolExecutionError('INVALID_INPUT', '"patch" must be a string.', true);
    try {
      const hunks = parsePatch(patch);
      const r = applyPatch(original, hunks);
      return { patched: r.patched, hunksApplied: hunks.length, additions: r.additions, deletions: r.deletions };
    } catch (err) {
      if (err instanceof PatchError) {
        throw new ToolExecutionError(err.kind === 'conflict' ? 'PATCH_CONFLICT' : 'INVALID_INPUT', err.message, true);
      }
      throw err;
    }
  },
};
