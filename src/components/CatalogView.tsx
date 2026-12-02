import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TOOL_DOMAINS } from '../shared/catalog';
import type { ToolDescriptor } from '../shared/types';

interface CatalogViewProps {
  catalog: ToolDescriptor[];
  activeTools: Set<string>;
  explicitEnable: string[];
  onToggleTool: (toolName: string) => void;
  onSelectForPlayground: (toolName: string) => void;
}

export function CatalogView({
  catalog,
  activeTools,
  explicitEnable,
  onToggleTool,
  onSelectForPlayground,
}: CatalogViewProps) {
  const [query, setQuery] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((tool) => {
      const enabled = activeTools.has(tool.name);
      if (selectedDomain !== 'all' && tool.domain !== selectedDomain) return false;
      if (statusFilter === 'enabled' && !enabled) return false;
      if (statusFilter === 'disabled' && enabled) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.summary.toLowerCase().includes(q) ||
        tool.domain.toLowerCase().includes(q) ||
        String(tool.issueNumber).includes(q)
      );
    });
  }, [catalog, activeTools, query, selectedDomain, statusFilter]);

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by tool name, domain, or issue number..."
            className="w-full rounded-lg border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by domain"
            value={selectedDomain}
            onChange={(e) => setSelectedDomain(e.target.value)}
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 focus:border-amber-500 focus:outline-none"
          >
            <option value="all">All 17 domains</option>
            {TOOL_DOMAINS.map((dom) => (
              <option key={dom} value={dom}>
                {dom}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
            {(['all', 'enabled', 'disabled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  statusFilter === st ? 'bg-slate-800 text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {st === 'all' ? 'All' : st === 'enabled' ? 'Enabled' : 'Disabled'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <p className="text-sm text-slate-400">No tools matched the current filter criteria.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedDomain('all');
              setStatusFilter('all');
            }}
            className="mt-3 rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                <th className="py-3 px-4">Issue</th>
                <th className="py-3 px-4">Tool & Summary</th>
                <th className="py-3 px-4">Domain / Priority</th>
                <th className="py-3 px-4 text-right">Schema Tokens</th>
                <th className="py-3 px-4 text-right">Policy State</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-sm">
              {filtered.map((tool) => {
                const enabled = activeTools.has(tool.name);
                const explicit = explicitEnable.includes(tool.name);
                return (
                  <tr key={tool.name} className="hover:bg-slate-900/90 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-400 tabular-nums">
                      #{String(tool.issueNumber).padStart(2, '0')}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono text-sm font-semibold text-slate-100">{tool.name}</div>
                      <div className="mt-0.5 text-xs text-slate-400">{tool.summary}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      <span>{tool.domain}</span>
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono">{tool.priority}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-300 tabular-nums">
                      ~{tool.approxSchemaTokens}
                    </td>
                    <td className="py-3 px-4 text-right text-xs whitespace-nowrap">
                      <span className={enabled ? 'font-medium text-emerald-400' : 'text-slate-500'}>
                        {enabled ? (explicit ? 'Enabled (explicit)' : 'Enabled (preset)') : 'Disabled (Default-Off)'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onToggleTool(tool.name)}
                          className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                            explicit
                              ? 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                              : 'border border-slate-700 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {explicit ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectForPlayground(tool.name)}
                          className="whitespace-nowrap shrink-0 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 transition-colors"
                        >
                          Test
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
