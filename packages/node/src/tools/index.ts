import type { ToolHandler, ToolHandlerMap } from './context.js';
import { timeHandlers } from './time.js';
import { kvHandlers } from './kv.js';
import { scratchpadHandlers } from './scratchpad.js';
import { webHandlers } from './web.js';
import { jsonHandlers } from './json.js';
import { textHandlers } from './text.js';
import { textPatchHandlers } from './text-patch.js';
import { textRerankHandlers } from './text-rerank.js';
import { textLanguageHandlers } from './text-language.js';
import { textSummarizeHandlers } from './text-summarize.js';
import { logsHandlers } from './logs.js';
import { agentHandlers } from './agent.js';
import { docDetectHandlers } from './doc-detect.js';
import { mathHandlers } from './math.js';
import { timeBusinessHandlers } from './time-business.js';
import { timeCronHandlers } from './time-cron.js';
import { csvHandlers } from './csv.js';
import { fsHandlers } from './fs.js';
import { cryptoHandlers } from './crypto.js';
import { encodingHandlers } from './encoding.js';
import { securityHandlers } from './security.js';
import { validateHandlers } from './validate.js';
import { stateHandlers } from './state.js';
import { catalogHandlers } from './catalog.js';
import { docHandlers } from './doc.js';
import { traceHandlers } from './trace.js';

const DOMAIN_MAPS: ToolHandlerMap[] = [
  timeHandlers,
  timeBusinessHandlers,
  timeCronHandlers,
  kvHandlers,
  scratchpadHandlers,
  webHandlers,
  jsonHandlers,
  textHandlers,
  textPatchHandlers,
  textRerankHandlers,
  textLanguageHandlers,
  textSummarizeHandlers,
  logsHandlers,
  agentHandlers,
  mathHandlers,
  csvHandlers,
  fsHandlers,
  cryptoHandlers,
  encodingHandlers,
  securityHandlers,
  validateHandlers,
  stateHandlers,
  catalogHandlers,
  docHandlers,
  docDetectHandlers,
  traceHandlers,
];

function buildRegistry(): ReadonlyMap<string, ToolHandler> {
  const registry = new Map<string, ToolHandler>();
  for (const map of DOMAIN_MAPS) {
    for (const [name, handler] of Object.entries(map)) {
      if (registry.has(name)) throw new Error(`Duplicate tool handler: ${name}`);
      registry.set(name, handler);
    }
  }
  return registry;
}

export const TOOL_HANDLERS: ReadonlyMap<string, ToolHandler> = buildRegistry();
