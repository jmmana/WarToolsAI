import manifest from '../../../../spec/registry-manifest.json';
import type { PresetDefinition, PresetName, ToolDescriptor, WarToolsConfig } from './types';

export const PRESET_DEFINITIONS: PresetDefinition[] = manifest.presets as PresetDefinition[];

export const DEFAULT_CONFIG: WarToolsConfig = {
  defaultState: 'off',
  preset: 'none',
  enable: [],
  security: {
    fsRoot: './workspace',
    httpAllowDomains: ['api.github.com', 'example.com'],
    httpBlockDomains: [],
    allowPrivateTestLoopback: false,
    maxOutputChars: 16000,
    timeoutMs: 10000,
  },
};

export function resolveActiveTools(
  catalog: ToolDescriptor[],
  preset: PresetName,
  explicitEnable: string[],
): Set<string> {
  const presetObj = PRESET_DEFINITIONS.find((p) => p.name === preset);
  const selectors = new Set<string>(explicitEnable.map((s) => s.trim()).filter(Boolean));

  // Presets are frozen explicit tool-name lists: exact names only, never glob-expanded.
  const active = new Set<string>();
  for (const name of presetObj ? presetObj.selectors : []) {
    if (catalog.some((t) => t.name === name)) active.add(name);
  }
  for (const selector of selectors) {
    if (selector === '*') {
      for (const tool of catalog) active.add(tool.name);
      continue;
    }
    if (selector.endsWith('.*')) {
      const domain = selector.slice(0, -2);
      for (const tool of catalog) {
        if (tool.domain === domain) active.add(tool.name);
      }
      continue;
    }
    if (catalog.some((t) => t.name === selector)) {
      active.add(selector);
    }
  }
  return active;
}
