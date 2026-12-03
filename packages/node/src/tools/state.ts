import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const stateHandlers: ToolHandlerMap = {
  'state.checkpoint': ({ input, sessionId, store }) => {
    const action = String(input.action ?? 'list');
    const checkpointName = String(input.checkpointName ?? 'default');
    const nowIso = new Date().toISOString();
    if (action === 'save') {
      store.saveCheckpoint(sessionId, {
        name: checkpointName,
        timestamp: nowIso,
        kv: store.listAllSessionKv(sessionId),
        scratchpad: store.getScratchpad(sessionId),
      });
    } else if (action === 'restore') {
      const cp = store.loadCheckpoint(sessionId, checkpointName);
      if (!cp) throw new ToolExecutionError('CHECKPOINT_NOT_FOUND', `Checkpoint "${checkpointName}" does not exist.`);
      store.replaceSessionKv(sessionId, cp.kv);
      store.saveScratchpad(sessionId, cp.scratchpad);
    }
    return {
      checkpointName,
      timestamp: nowIso,
      availableCheckpoints: store.listCheckpoints(sessionId).map((c) => c.name),
    };
  },
};
