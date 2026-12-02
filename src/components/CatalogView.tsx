import React, { useMemo, useState } from 'react';
import { Play, Search } from 'lucide-react';
import { TOOL_DOMAINS, WARTOOLS_CATALOG } from '../shared/catalog';
import { OFFICIAL_PRESETS } from '../shared/presets';
import type { PresetName, ToolDescriptor, ToolPriority, WarToolsConfig } from '../shared/types';

interface CatalogViewProps {
  config: WarToolsConfig;
  activeTools: Set<string>;
  onSelectPreset: (preset: PresetName) => void;
  onToggleTool: (toolName: string) => void;
  onToggleDomain: (domain: string, enableAll: boolean) => void;
  onOpenInPlayground: (toolName: string) => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  config,
  activeTools,
  onSelectPreset,
  onToggleTool,
  onToggleDomain,
  onOpenInPlayground,
}) => {
  const [query, setQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | ToolPriority>('ALL');
  const [domainFilter, setDomainFilter] = useState<string>('ALL');
  const [stateFilter, setStateFilter] = useState<'ALL' | 'ENABLED' | 'DISABLED'>('ALL');

  const totalSchemaTokens = useMemo(
    () => WARTOOLS_CATALOG.reduce((sum, t) => sum + t.approxSchemaTokens, 0),
    [],
  );

  const activeSchemaTokens = useMemo(
    () => WARTOOLS_CATALOG.filter((t) => activeTools.has(t.name)).reduce((sum, t) => sum + t.approxSchemaTokens, 0),
    [activeTools],
  );

  const activeDomainsCount = useMemo(() => {
    const domains = new Set<string>();
    for (const t of WARTOOLS_CATALOG) {
      if (activeTools.has(t.name)) domains.add(t.domain);
    }
    return domains.size;
  }, [activeTools]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return WARTOOLS_CATALOG.filter((tool) => {
      if (priorityFilter !== 'ALL' && tool.priority !== priorityFilter) return false;
      if (domainFilter !== 'ALL' && tool.domain !== domainFilter) return false;
      const isEnabled = activeTools.has(tool.name);
      if (stateFilter === 'ENABLED' && !isEnabled) return false;
      if (stateFilter === 'DISABLED' && isEnabled) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.summary.toLowerCase().includes(q) ||
        tool.domain.toLowerCase().includes(q) ||
        `#${tool.issueNumber}`.includes(q)
      );
    });
  }, [query, priorityFilter, domainFilter, stateFilter, activeTools]);

  const renderDomainQuickAction = () => {
    if (domainFilter === 'ALL') return null;
    const domainTools = WARTOOLS_CATALOG.filter((t) => t.domain === domainFilter);
    const allEnabled = domainTools.every((t) => activeTools.has(t.name));
    return (
      <button
        type="button"
        onClick={() => onToggleDomain(domainFilter, !allEnabled)}
        className="rounded-md border border-[#334463] bg-[#192236] px-3 py-1.5 text-xs font-medium text-[#70e9ca] transition-colors hover:border-[#70e9ca]/60 whitespace-nowrap shrink-0"
      >
        {allEnabled ? `Disable ${domainFilter}.*` : `Enable ${domainFilter}.*`}
      </button>
    );
  };

  return (
    <div className="space-y-8">
      {/* Hero section grounded in repository banner */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-xl border border-[#27344d] bg-[#131a2b] p-6 lg:col-span-7">
          <div>
            <p className="text-xs font-medium text-[#70e9ca]">Default-Off Agent Toolkit</p>
            <h1 className="mt-2 max-w-2xl text-2xl font-bold tracking-tight text-[#f5f7fb] sm:text-3xl [text-wrap:balance]">
              Modular tools for AI agents, with explicit opt-in.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#a6b6cb]">
              The registry starts with zero active tools. Enable exact tool names, domain selectors like{' '}
              <code className="font-mono text-[#f5f7fb]">time.*</code>, or an opt-in preset to expose only what
              your agent requires across SDK and MCP transports.
            </p>
          </div>

          <div className="mt-6">
            <div className="text-xs font-medium text-[#a6b6cb] mb-2">Opt-in Preset Policy</div>
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#27344d] bg-[#0d1220] p-1">
              {OFFICIAL_PRESETS.map((preset) => {
                const selected = config.preset === preset.name && config.enable.length === 0;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => onSelectPreset(preset.name)}
                    title={preset.description}
                    className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selected
                        ? 'bg-[#70e9ca] text-[#0d1220]'
                        : 'text-[#a6b6cb] hover:bg-[#192236] hover:text-[#f5f7fb]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[#27344d] bg-[#131a2b] p-5 lg:col-span-5">
          <div className="overflow-hidden rounded-lg border border-[#27344d]">
            <img
              src="/repo-assets/wartoolsai-banner.svg"
              alt="WarToolsAI by WarlockCode"
              className="h-auto w-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#a6b6cb]">
            <span>Targets: NuGet · PyPI · npm</span>
            <span>Transports: Direct SDK · MCP stdio / HTTP SSE</span>
          </div>
        </div>
      </section>

      {/* Claim-to-Proof KPI Strip */}
      <section className="grid grid-cols-2 divide-y divide-[#27344d] rounded-xl border border-[#27344d] bg-[#131a2b] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <div className="text-xs text-[#a6b6cb]">Active Tools</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#f5f7fb] tabular-nums">
            {activeTools.size} <span className="text-sm font-normal text-[#7486a0]">/ {WARTOOLS_CATALOG.length}</span>
          </div>
          <div className="mt-1 text-xs text-[#7486a0]">Default state: {config.defaultState}</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#a6b6cb]">Active Domains</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#f5f7fb] tabular-nums">
            {activeDomainsCount} <span className="text-sm font-normal text-[#7486a0]">/ {TOOL_DOMAINS.length}</span>
          </div>
          <div className="mt-1 text-xs text-[#7486a0]">Lazy-loaded by domain</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#a6b6cb]">Exposed Schema Budget</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#70e9ca] tabular-nums">
            ~{activeSchemaTokens} <span className="text-sm font-normal text-[#7486a0]">tokens</span>
          </div>
          <div className="mt-1 text-xs text-[#7486a0]">Saved {totalSchemaTokens - activeSchemaTokens} tokens</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#a6b6cb]">Execution Limits</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#f5f7fb] tabular-nums">
            {config.security.timeoutMs} <span className="text-sm font-normal text-[#7486a0]">ms</span>
          </div>
          <div className="mt-1 text-xs text-[#7486a0]">Max {config.security.maxOutputChars.toLocaleString()} chars</div>
        </div>
      </section>

      {/* Catalog Filter & 50-Tool Registry Table */}
      <section className="rounded-xl border border-[#27344d] bg-[#131a2b]">
        <div className="flex flex-col gap-4 border-b border-[#27344d] p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7486a0]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter 50-tool catalog by name, domain, or summary..."
              className="w-full rounded-lg border border-[#27344d] bg-[#0d1220] py-2 pl-9 pr-3 text-sm text-[#f5f7fb] placeholder-[#7486a0] focus:border-[#70e9ca] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-[#27344d] bg-[#0d1220] p-1">
              {(['ALL', 'P0', 'P1', 'P2', 'P3', 'P4'] as const).map((prio) => (
                <button
                  key={prio}
                  type="button"
                  onClick={() => setPriorityFilter(prio)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    priorityFilter === prio
                      ? 'bg-[#192236] text-[#70e9ca]'
                      : 'text-[#a6b6cb] hover:text-[#f5f7fb]'
                  }`}
                >
                  {prio === 'ALL' ? 'All Priorities' : prio}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by domain"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              className="rounded-lg border border-[#27344d] bg-[#0d1220] px-3 py-1.5 text-xs text-[#f5f7fb] focus:border-[#70e9ca] focus:outline-none"
            >
              <option value="ALL">All Domains ({TOOL_DOMAINS.length})</option>
              {TOOL_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {d}.*
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg border border-[#27344d] bg-[#0d1220] p-1">
              {(['ALL', 'ENABLED', 'DISABLED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStateFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    stateFilter === st
                      ? 'bg-[#192236] text-[#70e9ca]'
                      : 'text-[#a6b6cb] hover:text-[#f5f7fb]'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st === 'ENABLED' ? 'Enabled' : 'Disabled'}
                </button>
              ))}
            </div>

            {renderDomainQuickAction()}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#27344d] bg-[#0d1220]/60 text-xs font-medium text-[#a6b6cb]">
                <th className="py-3 pl-5 pr-3">Issue</th>
                <th className="px-3 py-3">Tool Name</th>
                <th className="px-3 py-3">Metadata</th>
                <th className="px-3 py-3">Summary</th>
                <th className="px-3 py-3 text-right">State</th>
                <th className="py-3 pl-3 pr-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27344d]">
              {filteredTools.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#a6b6cb]">
                    No tools match the current filters. Try clearing your search or switching back to All Priorities.
                  </td>
                </tr>
              ) : (
                filteredTools.map((tool: ToolDescriptor) => {
                  const enabled = activeTools.has(tool.name);
                  return (
                    <tr key={tool.name} className="transition-colors hover:bg-[#192236]/40">
                      <td className="py-3 pl-5 pr-3 font-mono text-xs text-[#7486a0] tabular-nums">
                        #{String(tool.issueNumber).padStart(2, '0')}
                      </td>
                      <td className="px-3 py-3 font-mono text-[13px] font-medium text-[#f5f7fb] whitespace-nowrap">
                        {tool.name}
                      </td>
                      <td className="px-3 py-3 text-xs text-[#a6b6cb] whitespace-nowrap">
                        <span>{tool.priority}</span>
                        <span className="mx-1.5 text-[#52617a]" aria-hidden="true">·</span>
                        <span>{tool.domain}</span>
                        <span className="mx-1.5 text-[#52617a]" aria-hidden="true">·</span>
                        <span className="text-[#7486a0]">{tool.dependencies}</span>
                      </td>
                      <td className="max-w-md px-3 py-3 text-xs leading-relaxed text-[#cbd5e1]">
                        {tool.summary}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onToggleTool(tool.name)}
                          aria-pressed={enabled}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            enabled
                              ? 'border-[#37a78d]/60 bg-[#37a78d]/15 text-[#70e9ca]'
                              : 'border-[#27344d] bg-[#0d1220] text-[#7486a0] hover:border-[#52617a] hover:text-[#cbd5e1]'
                          }`}
                        >
                          {enabled ? 'Enabled' : 'Off'}
                        </button>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenInPlayground(tool.name)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#27344d] bg-[#192236] px-2.5 py-1 text-xs font-medium text-[#f5f7fb] transition-colors hover:border-[#70e9ca]/60 hover:text-[#70e9ca] whitespace-nowrap shrink-0"
                        >
                          <Play className="h-3 w-3" />
                          Test
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
