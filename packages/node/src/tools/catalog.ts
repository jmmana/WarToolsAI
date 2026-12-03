import type { ToolHandlerMap } from './context.js';

export const catalogHandlers: ToolHandlerMap = {
  'catalog.search': ({ input, catalog, activeTools }) => {
    const query = String(input.query ?? '').toLowerCase();
    const domain = typeof input.domain === 'string' && input.domain ? input.domain.toLowerCase() : null;
    const includeDisabled = input.includeDisabled !== false;
    const results = catalog
      .filter((t) => {
        const enabled = activeTools.has(t.name);
        if (!includeDisabled && !enabled) return false;
        if (domain && t.domain !== domain) return false;
        return !query || t.name.toLowerCase().includes(query) || t.summary.toLowerCase().includes(query) || t.domain.toLowerCase().includes(query);
      })
      .map((t) => ({ name: t.name, domain: t.domain, enabled: activeTools.has(t.name), summary: t.summary }));
    return { results };
  },
};
