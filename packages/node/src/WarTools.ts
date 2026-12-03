import { DEFAULT_WARTOOLS_CONFIG, getManifestTools, resolveSelectors } from './manifest.js';
import { ToolExecutionError } from './runtime/errors.js';
import { MemoryKvStore, MemoryTraceSink, type KvStore, type TraceSink } from './stores.js';
import type { ToolContext } from './tools/context.js';
import { TOOL_HANDLERS } from './tools/index.js';
import type {
  PresetName,
  SessionSnapshot,
  ToolDescriptor,
  TraceEvent,
  WarToolEnvelope,
  WarToolsConfig,
  WarToolsSecurityConfig,
} from './types.js';

export interface WarToolsOptions {
  preset?: PresetName;
  enable?: string[];
  security?: Partial<WarToolsSecurityConfig>;
  store?: KvStore;
  traceSink?: TraceSink;
}

export class WarTools {
  readonly config: WarToolsConfig;
  readonly catalog: ToolDescriptor[];
  readonly store: KvStore;
  readonly traceSink: TraceSink;
  private readonly activeTools: Set<string>;

  constructor(options: WarToolsOptions = {}) {
    this.catalog = getManifestTools();
    this.config = {
      defaultState: 'off',
      preset: options.preset ?? DEFAULT_WARTOOLS_CONFIG.preset,
      enable: options.enable ?? [],
      security: {
        ...DEFAULT_WARTOOLS_CONFIG.security,
        ...(options.security ?? {}),
      },
    };
    this.store = options.store ?? new MemoryKvStore();
    this.traceSink = options.traceSink ?? new MemoryTraceSink();
    this.activeTools = resolveSelectors(this.catalog, this.config.preset, this.config.enable);
  }

  static create(options: WarToolsOptions = {}): WarTools {
    return new WarTools(options);
  }

  getActiveToolNames(): string[] {
    return Array.from(this.activeTools);
  }

  isEnabled(toolName: string): boolean {
    return this.activeTools.has(toolName);
  }

  getToolDefinitions(): Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
  }> {
    return this.catalog
      .filter((t) => this.activeTools.has(t.name))
      .map((t) => ({
        name: t.name,
        description: t.summary,
        inputSchema: t.inputSchema,
        ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}),
      }));
  }

  getSessionSnapshot(sessionId = 'default'): SessionSnapshot {
    const kv = this.store.listAllSessionKv(sessionId).map((item) => ({
      namespace: item.namespace,
      key: item.key,
      value: item.entry.value,
      updatedAt: item.entry.updatedAt,
      expiresAt: item.entry.expiresAtMs ? new Date(item.entry.expiresAtMs).toISOString() : null,
    }));
    return {
      sessionId,
      kv,
      scratchpad: this.store.getScratchpad(sessionId),
      checkpoints: this.store.listCheckpoints(sessionId),
      traces: this.traceSink.export(sessionId),
    };
  }

  resetSession(sessionId = 'default'): void {
    this.store.clearSession(sessionId);
    this.traceSink.clear(sessionId);
  }

  exportTraces(sessionId = 'default'): TraceEvent[] {
    return this.traceSink.export(sessionId);
  }

  async execute<T = unknown>(toolName: string, input: Record<string, unknown> = {}): Promise<WarToolEnvelope<T>> {
    const start = performance.now();
    const descriptor = this.catalog.find((t) => t.name === toolName);
    if (!descriptor) {
      return {
        ok: false,
        tool: toolName,
        data: null,
        error: {
          code: 'TOOL_NOT_FOUND',
          message: `Tool "${toolName}" is not registered in the WarToolsAI catalog.`,
          recoverable: false,
        },
        meta: { durationMs: Math.round(performance.now() - start), truncated: false },
      };
    }

    if (!this.activeTools.has(toolName)) {
      return {
        ok: false,
        tool: toolName,
        data: null,
        error: {
          code: 'TOOL_DISABLED',
          message: `Tool "${toolName}" is disabled under the active Default-Off policy.`,
          recoverable: true,
        },
        meta: { durationMs: Math.round(performance.now() - start), truncated: false },
      };
    }

    try {
      const data = (await this.dispatch(toolName, input)) as T;
      const serialized = JSON.stringify(data);
      const maxChars = this.config.security.maxOutputChars ?? 16000;
      const truncated = serialized.length > maxChars;
      return {
        ok: true,
        tool: toolName,
        data,
        error: null,
        meta: {
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          truncated,
        },
      };
    } catch (err) {
      const toolErr =
        err instanceof ToolExecutionError
          ? err
          : new ToolExecutionError(
              'EXECUTION_ERROR',
              err instanceof Error ? err.message : 'Unexpected tool failure.',
              true,
            );
      return {
        ok: false,
        tool: toolName,
        data: null,
        error: {
          code: toolErr.code,
          message: toolErr.message,
          recoverable: toolErr.recoverable,
        },
        meta: { durationMs: Math.max(1, Math.round(performance.now() - start)), truncated: false },
      };
    }
  }

  private async dispatch(toolName: string, input: Record<string, any>): Promise<unknown> {
    const sessionId = typeof input.sessionId === 'string' && input.sessionId ? input.sessionId : 'default';
    const handler = TOOL_HANDLERS.get(toolName);
    if (!handler) {
      throw new ToolExecutionError('NOT_IMPLEMENTED', `Handler for "${toolName}" is not wired.`);
    }
    const ctx: ToolContext = {
      input,
      sessionId,
      security: this.config.security,
      store: this.store,
      traceSink: this.traceSink,
      catalog: this.catalog,
      activeTools: this.activeTools,
    };
    return handler(ctx);
  }
}
