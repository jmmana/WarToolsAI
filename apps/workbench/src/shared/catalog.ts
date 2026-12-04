import manifest from '../../../../spec/registry-manifest.json';
import type { ToolDescriptor } from './types';

export const TOOL_CATALOG: ToolDescriptor[] = manifest.tools as ToolDescriptor[];

export const TOOL_DOMAINS = Array.from(new Set(TOOL_CATALOG.map((t) => t.domain)));
