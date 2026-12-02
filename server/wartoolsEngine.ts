import path from 'node:path';
import { MemoryKvStore, MemoryTraceSink, WarTools } from '../packages/node/src/index.ts';
import type { SessionSnapshot, WarToolEnvelope, WarToolsConfig } from '../src/shared/types.ts';

const sharedStore = new MemoryKvStore();
const sharedTraceSink = new MemoryTraceSink();

function createWorkbenchRuntime(config: WarToolsConfig): WarTools {
  const fsRoot = path.resolve(process.cwd(), config.security?.fsRoot || './workspace');
  return WarTools.create({
    preset: config.preset,
    enable: config.enable,
    security: {
      ...config.security,
      fsRoot,
    },
    store: sharedStore,
    traceSink: sharedTraceSink,
  });
}

export async function executeWarTool(
  toolName: string,
  input: Record<string, any>,
  config: WarToolsConfig,
  sessionId = 'default',
): Promise<WarToolEnvelope> {
  const runtime = createWorkbenchRuntime(config);
  const mergedInput =
    input && typeof input === 'object' && !('sessionId' in input) ? { ...input, sessionId } : input;
  return runtime.execute(toolName, mergedInput);
}

export function getSessionSnapshot(sessionId = 'default'): SessionSnapshot {
  const runtime = WarTools.create({
    preset: 'none',
    enable: [],
    store: sharedStore,
    traceSink: sharedTraceSink,
  });
  return runtime.getSessionSnapshot(sessionId);
}

export function resetSessionState(sessionId = 'default'): void {
  const runtime = WarTools.create({
    preset: 'none',
    enable: [],
    store: sharedStore,
    traceSink: sharedTraceSink,
  });
  runtime.resetSession(sessionId);
}
