import fs from 'node:fs';
import path from 'node:path';
import { getModuleDir } from './dir.js';
import type { PresetDefinition, PresetName, ToolDescriptor, WarToolsConfig } from './types.js';

interface RegistryManifest {
  schemaVersion: string;
  defaultState: 'off';
  totalTools: number;
  presets: PresetDefinition[];
  tools: ToolDescriptor[];
}

let cachedManifest: RegistryManifest | null = null;

export function loadManifest(): RegistryManifest {
  if (cachedManifest) return cachedManifest;
  const modDir = getModuleDir();
  const candidates = [
    path.resolve(modDir, 'registry-manifest.json'),
    path.resolve(modDir, '../../../spec/registry-manifest.json'),
    path.resolve(process.cwd(), 'spec/registry-manifest.json'),
    path.resolve(process.cwd(), '../../spec/registry-manifest.json'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      cachedManifest = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as RegistryManifest;
      return cachedManifest;
    }
  }
  throw new Error('Could not locate spec/registry-manifest.json');
}

export function getManifestTools(): ToolDescriptor[] {
  return loadManifest().tools;
}

export function getManifestPresets(): PresetDefinition[] {
  return loadManifest().presets;
}

export function resolveSelectors(
  catalog: ToolDescriptor[],
  preset: PresetName,
  explicitEnable: string[],
): Set<string> {
  const presets = getManifestPresets();
  const presetObj = presets.find((p) => p.name === preset);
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

export const DEFAULT_WARTOOLS_CONFIG: WarToolsConfig = {
  defaultState: 'off',
  preset: 'none',
  enable: [],
  security: {
    fsRoot: './workspace',
    httpAllowDomains: [],
    httpBlockDomains: [],
    allowPrivateTestLoopback: false,
    maxOutputChars: 16000,
    timeoutMs: 10000,
  },
};
