import { DEFAULT_WARTOOLS_CONFIG, getManifestTools, resolveSelectors } from './manifest.js';
import { ToolExecutionError } from './runtime/errors.js';
import { APPROVAL_HINT, ApprovalGate, BudgetGuard, withApprovalIdSchema, type RuntimeOptions } from './runtime/pipeline.js';
import { IdempotencyCache, RetryPolicy, isTransient } from './runtime/retry.js';
import { SecretVault, touchesVault } from './runtime/vault.js';
import { RedactingTraceSink } from './runtime/redacting-trace-sink.js';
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
  runtime?: RuntimeOptions;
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
  private readonly vault = new SecretVault();
  private readonly activeTools: Set<string>;
  private readonly gate: ApprovalGate;
  private readonly budget: BudgetGuard;
  private readonly retry: RetryPolicy;
  private readonly cache: IdempotencyCache;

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
    this.traceSink = new RedactingTraceSink(options.traceSink ?? new MemoryTraceSink(), this.vault);
    this.activeTools = resolveSelectors(this.catalog, this.config.preset, this.config.enable);
    this.gate = new ApprovalGate(options.runtime);
    this.budget = new BudgetGuard(options.runtime);
    this.retry = new RetryPolicy(options.runtime);
    this.cache = new IdempotencyCache(options.runtime);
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
      .map((t) => {
        const gated = t.requiresApproval === true && this.gate.enabled;
        return {
          name: t.name,
          description: gated ? t.summary + APPROVAL_HINT : t.summary,
          inputSchema: gated ? withApprovalIdSchema(t.inputSchema) : t.inputSchema,
          ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}),
        };
      });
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
    this.vault.clear(sessionId);
  }

  exportTraces(sessionId = 'default'): TraceEvent[] {
    return this.traceSink.export(sessionId);
  }

  /** Current budget usage (only meaningful when runtime.budget is configured). */
  budgetUsage(): { callsUsed: number; callsRemaining?: number; costUsed: number } {
    return this.budget.usage();
  }

  /** Host-side approval of a pending approvalId. Never exposed as an LLM tool. */
  approve(approvalId: string): boolean {
    return typeof approvalId === 'string' && this.gate.approve(approvalId);
  }

  deny(approvalId: string): boolean {
    return typeof approvalId === 'string' && this.gate.deny(approvalId);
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

    let attempts: number | undefined;
    let cacheOn = false;
    const policyMeta = (): { cacheHit?: boolean; attempts?: number } => ({
      ...(cacheOn ? { cacheHit: false } : {}),
      ...(attempts !== undefined ? { attempts } : {}),
    });
    try {
      const gateSession = typeof input.sessionId === 'string' && input.sessionId ? input.sessionId : 'default';
      const gate = await this.gate.check(toolName, input, gateSession, descriptor.requiresApproval === true);
      if (!gate.ok) {
        return {
          ok: false,
          tool: toolName,
          data: null,
          error: gate.error,
          meta: { durationMs: Math.max(1, Math.round(performance.now() - start)), truncated: false, ...(gate.meta ?? {}) },
        };
      }
      // Vault calls are never cached: a hit would return plaintext after vault_clear/TTL or skip filling the vault.
      cacheOn = this.cache.applies(descriptor) && !touchesVault(toolName, gate.input);
      if (cacheOn) {
        const hit = this.cache.lookup(toolName, gateSession, gate.input);
        if (hit) {
          const u = this.budget.active ? this.budget.usage() : undefined;
          const hs = JSON.stringify(hit.data);
          return {
            ok: true,
            tool: toolName,
            data: hit.data as T,
            error: null,
            meta: {
              durationMs: Math.max(1, Math.round(performance.now() - start)),
              truncated: hs.length > (this.config.security.maxOutputChars ?? 16000),
              ...(u ? { callsUsed: u.callsUsed, ...(u.callsRemaining !== undefined ? { callsRemaining: u.callsRemaining } : {}) } : {}),
              cacheHit: true,
            },
          };
        }
      }
      let budgetMeta: { callsUsed: number; callsRemaining?: number } | undefined;
      if (this.budget.active) {
        const r = this.budget.reserve(toolName, gate.input);
        if (!r.ok) {
          return {
            ok: false,
            tool: toolName,
            data: null,
            error: r.error,
            meta: { durationMs: Math.max(1, Math.round(performance.now() - start)), truncated: false, ...r.meta },
          };
        }
      }
      let data: T;
      try {
        if (this.retry.applies(descriptor)) {
          attempts = 0;
          for (;;) {
            attempts++;
            try {
              data = (await this.dispatch(toolName, gate.input)) as T;
              break;
            } catch (e) {
              if (!isTransient(e) || attempts >= this.retry.maxAttempts) throw e;
              await this.retry.sleep(this.retry.delayMs(attempts));
            }
          }
        } else {
          data = (await this.dispatch(toolName, gate.input)) as T;
        }
      } finally {
        if (this.budget.active) {
          this.budget.commit();
          const u = this.budget.usage();
          budgetMeta = { callsUsed: u.callsUsed, ...(u.callsRemaining !== undefined ? { callsRemaining: u.callsRemaining } : {}) };
        }
      }
      const serialized = JSON.stringify(data);
      const maxChars = this.config.security.maxOutputChars ?? 16000;
      const truncated = serialized.length > maxChars;
      if (cacheOn) this.cache.save(toolName, gateSession, gate.input, data);
      return {
        ok: true,
        tool: toolName,
        data,
        error: null,
        meta: {
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          truncated,
          ...(budgetMeta ?? {}),
          ...policyMeta(),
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
        meta: { durationMs: Math.max(1, Math.round(performance.now() - start)), truncated: false, ...policyMeta() },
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
      vault: this.vault,
      catalog: this.catalog,
      activeTools: this.activeTools,
    };
    return handler(ctx);
  }
}
