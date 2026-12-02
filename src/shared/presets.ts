import type { PresetName, ToolDescriptor, WarToolsConfig } from './types';

export interface PresetDefinition {
  name: PresetName;
  label: string;
  selectors: string[];
  description: string;
}

export const OFFICIAL_PRESETS: PresetDefinition[] = [
  {
    name: 'none',
    label: 'none',
    selectors: [],
    description: 'Default. Zero tools active until explicitly enabled.',
  },
  {
    name: 'minimal',
    label: 'minimal',
    selectors: ['time.now', 'kv.get', 'kv.set', 'scratchpad.add_note'],
    description: 'Lightweight assistant tools for clock, session KV, and quick notes.',
  },
  {
    name: 'agent-core',
    label: 'agent-core',
    selectors: ['time.*', 'scratchpad.*', 'kv.*'],
    description: 'Autonomous multi-step agents with clock, scratchpad plan, and KV state.',
  },
  {
    name: 'research',
    label: 'research',
    selectors: ['time.now', 'web.*', 'text.chunk', 'scratchpad.*'],
    description: 'Web retrieval, chunking, and structured note-taking.',
  },
  {
    name: 'data-ops',
    label: 'data-ops',
    selectors: ['json.*', 'csv.*', 'text.*', 'math.*'],
    description: 'Deterministic data transformation, JSON/CSV analysis, and exact arithmetic.',
  },
];

export const DEFAULT_CONFIG: WarToolsConfig = {
  defaultState: 'off',
  preset: 'none',
  enable: [],
  security: {
    fsRoot: './workspace',
    httpAllowDomains: ['example.com', 'httpbin.org', 'api.github.com'],
    maxOutputChars: 16000,
    timeoutMs: 10000,
  },
};

export function resolveSelectors(
  catalog: ToolDescriptor[],
  preset: PresetName,
  explicitEnable: string[],
): Set<string> {
  const presetObj = OFFICIAL_PRESETS.find((p) => p.name === preset);
  const selectors = new Set<string>([
    ...(presetObj ? presetObj.selectors : []),
    ...explicitEnable.map((s) => s.trim()).filter(Boolean),
  ]);

  const active = new Set<string>();
  for (const selector of selectors) {
    if (selector === '*') {
      for (const tool of catalog) active.add(tool.name);
      continue;
    }
    if (selector.endsWith('.*')) {
      const domain = selector.slice(0, -2);
      for (const tool of catalog) {
        if (tool.domain === domain) {
          active.add(tool.name);
        }
      }
      continue;
    }
    if (catalog.some((t) => t.name === selector)) {
      active.add(selector);
    }
  }
  return active;
}
