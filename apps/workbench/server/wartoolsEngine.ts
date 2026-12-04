import path from 'node:path';
import { MemoryKvStore, MemoryPolicyStateStore, MemoryTraceSink, WarTools } from '../../../packages/node/src/index.ts';
import type { SessionSnapshot, WarToolEnvelope, WarToolsConfig } from '../src/shared/types.ts';

const sharedStore = new MemoryKvStore();
const sharedTraceSink = new MemoryTraceSink();
// A runtime is created per call, so approval state must live in a shared store with a fixed scope.
const sharedPolicyStore = new MemoryPolicyStateStore();
const WORKBENCH_POLICY_SCOPE = 'workbench';

function approvalRuntime(): WarTools {
  return WarTools.create({
    preset: 'none',
    enable: [],
    runtime: { policyStore: sharedPolicyStore, policyScope: WORKBENCH_POLICY_SCOPE },
  });
}

export function approveToolCall(approvalId: string): boolean {
  return approvalRuntime().approve(approvalId);
}

export function denyToolCall(approvalId: string): boolean {
  return approvalRuntime().deny(approvalId);
}

/**
 * Host-only approval operation for the workbench UI/API. It is not in the catalog, never appears in tools/list
 * or any MCP surface, and must not be forwarded from model-chosen tool calls (the workbench is human-operated).
 * Usage: executeWarTool('workbench/approval', { approvalId, decision: 'approve' | 'deny' }, config).
 */
export const WORKBENCH_APPROVAL_OP = 'workbench/approval';

function resolveWorkbenchApproval(input: Record<string, any>): WarToolEnvelope {
  const meta = { durationMs: 1, truncated: false };
  const approvalId = typeof input?.approvalId === 'string' ? input.approvalId : '';
  const decision = input?.decision;
  if (!approvalId || (decision !== 'approve' && decision !== 'deny')) {
    return {
      ok: false,
      tool: WORKBENCH_APPROVAL_OP,
      data: null,
      error: { code: 'INVALID_INPUT', message: 'approvalId and decision ("approve" | "deny") are required.', recoverable: true },
      meta,
    };
  }
  const applied = decision === 'approve' ? approveToolCall(approvalId) : denyToolCall(approvalId);
  if (!applied) {
    return {
      ok: false,
      tool: WORKBENCH_APPROVAL_OP,
      data: null,
      error: { code: 'APPROVAL_INVALID', message: 'Approval id is unknown, expired or already decided.', recoverable: false },
      meta,
    };
  }
  return { ok: true, tool: WORKBENCH_APPROVAL_OP, data: { approvalId, decision, applied: true }, error: null, meta };
}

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
    runtime: {
      approval: { mode: 'required' },
      policyStore: sharedPolicyStore,
      policyScope: WORKBENCH_POLICY_SCOPE,
    },
  });
}

export async function executeWarTool(
  toolName: string,
  input: Record<string, any>,
  config: WarToolsConfig,
  sessionId = 'default',
): Promise<WarToolEnvelope> {
  if (toolName === WORKBENCH_APPROVAL_OP) return resolveWorkbenchApproval(input ?? {});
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
