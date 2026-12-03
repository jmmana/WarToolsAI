import type { KvStore, TraceSink } from '../stores.js';
import type { ToolDescriptor, WarToolsSecurityConfig } from '../types.js';

export interface ToolContext {
  input: Record<string, any>;
  sessionId: string;
  security: WarToolsSecurityConfig;
  store: KvStore;
  traceSink: TraceSink;
  catalog: readonly ToolDescriptor[];
  activeTools: ReadonlySet<string>;
}

export type ToolHandler = (ctx: ToolContext) => unknown | Promise<unknown>;
export type ToolHandlerMap = Record<string, ToolHandler>;
