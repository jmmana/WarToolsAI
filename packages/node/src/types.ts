export type ToolPriority = 'P0' | 'P1' | 'P2' | 'P3' | 'P4';
export type PresetName = 'none' | 'minimal' | 'agent-core' | 'research' | 'data-ops';

export interface ToolDescriptor {
  issueNumber: number;
  name: string;
  domain: string;
  priority: ToolPriority;
  dependencies: string;
  summary: string;
  inputSignature: string;
  outputSignature: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  sampleInput: Record<string, unknown>;
  approxSchemaTokens: number;
  executionScope: 'local' | 'server';
  requiresApproval?: boolean;
  sideEffects?: boolean;
}

export interface PresetDefinition {
  name: PresetName;
  label: string;
  selectors: string[];
  description: string;
}

export interface WarToolsSecurityConfig {
  fsRoot: string;
  httpAllowDomains: string[];
  httpBlockDomains?: string[];
  allowPrivateTestLoopback?: boolean;
  maxOutputChars: number;
  timeoutMs: number;
}

export interface WarToolsConfig {
  defaultState: 'off';
  preset: PresetName;
  enable: string[];
  security: WarToolsSecurityConfig;
}

export interface WarToolError {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface WarToolEnvelope<T = unknown> {
  ok: boolean;
  tool: string;
  data: T | null;
  error: WarToolError | null;
  meta: {
    durationMs: number;
    truncated: boolean;
    approvalId?: string;
    approvalExpiresAt?: string;
    callsUsed?: number;
    callsRemaining?: number;
    cacheHit?: boolean;
    attempts?: number;
  };
}

export interface ScratchpadStep {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';
  resultSummary?: string;
}

export interface ScratchpadNote {
  noteId: string;
  tag: string;
  content: string;
  createdAt: string;
}

export interface ScratchpadState {
  goal: string;
  steps: ScratchpadStep[];
  notes: ScratchpadNote[];
}

export interface TraceEvent {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  step: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface KvRecord {
  value: unknown;
  updatedAt: string;
  expiresAtMs: number | null;
}

export interface CheckpointRecord {
  name: string;
  timestamp: string;
  kv: Array<{ namespace: string; key: string; entry: KvRecord }>;
  scratchpad: ScratchpadState;
}

export interface SessionSnapshot {
  sessionId: string;
  kv: Array<{
    namespace: string;
    key: string;
    value: unknown;
    updatedAt: string;
    expiresAt: string | null;
  }>;
  scratchpad: ScratchpadState;
  checkpoints: Array<{
    name: string;
    timestamp: string;
  }>;
  traces: TraceEvent[];
}
