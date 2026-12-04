import { useCallback, useEffect, useMemo, useState } from 'react';
import { CatalogView } from './components/CatalogView';
import { ConfigExportView } from './components/ConfigExportView';
import { DocsView } from './components/DocsView';
import { PlaygroundView } from './components/PlaygroundView';
import { TOOL_CATALOG } from './shared/catalog';
import { DEFAULT_CONFIG, PRESET_DEFINITIONS, resolveActiveTools } from './shared/presets';
import type { PresetName, SessionSnapshot, WarToolsConfig } from './shared/types';

type WorkbenchTab = 'catalog' | 'playground' | 'config' | 'docs';

export default function App() {
  const [tab, setTab] = useState<WorkbenchTab>('catalog');
  const [config, setConfig] = useState<WarToolsConfig>(DEFAULT_CONFIG);
  const [selectedTool, setSelectedTool] = useState<string>('time.now');
  const [sessionSnapshot, setSessionSnapshot] = useState<SessionSnapshot | null>(null);

  const activeTools = useMemo(
    () => resolveActiveTools(TOOL_CATALOG, config.preset, config.enable),
    [config.preset, config.enable],
  );

  const tokenStats = useMemo(() => {
    const total = TOOL_CATALOG.reduce((s, t) => s + t.approxSchemaTokens, 0);
    const active = TOOL_CATALOG.filter((t) => activeTools.has(t.name)).reduce((s, t) => s + t.approxSchemaTokens, 0);
    const savings = total > 0 ? Math.round(((total - active) / total) * 100) : 100;
    return { total, active, savings };
  }, [activeTools]);

  const refreshSession = useCallback(async () => {
    const res = await fetch('/api/session?sessionId=default');
    if (res.ok) {
      setSessionSnapshot((await res.json()) as SessionSnapshot);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  async function handleResetSession() {
    await fetch('/api/session/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'default' }),
    });
    await refreshSession();
  }

  function handlePresetChange(preset: PresetName) {
    setConfig((prev) => ({ ...prev, preset }));
  }

  function handleToggleTool(toolName: string) {
    setConfig((prev) => {
      const exists = prev.enable.includes(toolName);
      return {
        ...prev,
        enable: exists ? prev.enable.filter((t) => t !== toolName) : [...prev.enable, toolName],
      };
    });
  }

  function handleSelectForPlayground(toolName: string) {
    setSelectedTool(toolName);
    setTab('playground');
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a href="#top" className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            WarToolsAI
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'catalog', label: 'Catalog' },
                { id: 'playground', label: 'Playground' },
                { id: 'config', label: 'Policy' },
                { id: 'docs', label: 'Docs' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  tab === item.id ? 'text-amber-400' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleResetSession}
              className="whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 transition-colors"
            >
              Reset Session
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <div className="flex flex-col gap-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Modular Default-Off Tool Runtime & Contract Workbench
            </h1>
            <p className="text-sm text-slate-400">
              50 deterministic agent tools across 17 domains backed by a single canonical manifest and cross-runtime contracts for Node, Python, and .NET.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-6 border-t border-slate-800 pt-4 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
            <div>
              <div className="text-xs text-slate-400">Enabled Tools</div>
              <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                {activeTools.size} / {TOOL_CATALOG.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Schema Tokens</div>
              <div className="mt-1 font-mono text-xl font-semibold text-amber-400 tabular-nums">
                ~{tokenStats.active}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Token Savings</div>
              <div className="mt-1 font-mono text-xl font-semibold text-emerald-400 tabular-nums">
                {tokenStats.savings}%
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-4">
          <span className="text-xs font-medium text-slate-400 mr-2">Active Preset:</span>
          {PRESET_DEFINITIONS.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => handlePresetChange(p.name)}
              className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                config.preset === p.name
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {tab === 'catalog' && (
          <CatalogView
            catalog={TOOL_CATALOG}
            activeTools={activeTools}
            explicitEnable={config.enable}
            onToggleTool={handleToggleTool}
            onSelectForPlayground={handleSelectForPlayground}
          />
        )}

        {tab === 'playground' && (
          <PlaygroundView
            catalog={TOOL_CATALOG}
            selectedToolName={selectedTool}
            onSelectTool={setSelectedTool}
            activeTools={activeTools}
            config={config}
            sessionSnapshot={sessionSnapshot}
            onRefreshSession={refreshSession}
          />
        )}

        {tab === 'config' && (
          <ConfigExportView
            config={config}
            onUpdateSecurity={(patch) =>
              setConfig((prev) => ({
                ...prev,
                security: { ...prev.security, ...patch },
              }))
            }
          />
        )}

        {tab === 'docs' && <DocsView />}
      </main>
    </div>
  );
}
