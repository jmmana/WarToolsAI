import { useMemo, useState } from 'react';
import { WARTOOLS_CATALOG } from './shared/catalog';
import { DEFAULT_CONFIG, resolveSelectors } from './shared/presets';
import type { PresetName, WarToolsConfig } from './shared/types';
import { CatalogView } from './components/CatalogView';
import { PlaygroundView } from './components/PlaygroundView';
import { ConfigExportView } from './components/ConfigExportView';
import { DocsView } from './components/DocsView';

type ActiveSection = 'catalog' | 'playground' | 'config' | 'docs';

export default function App() {
  const [section, setSection] = useState<ActiveSection>('catalog');
  const [config, setConfig] = useState<WarToolsConfig>(DEFAULT_CONFIG);
  const [selectedToolName, setSelectedToolName] = useState<string>('time.now');

  const activeTools = useMemo(
    () => resolveSelectors(WARTOOLS_CATALOG, config.preset, config.enable),
    [config.preset, config.enable],
  );

  const handleSelectPreset = (preset: PresetName) => {
    setConfig((prev) => ({
      ...prev,
      preset,
      enable: [],
    }));
  };

  const handleToggleTool = (toolName: string) => {
    setConfig((prev) => {
      const currentSet = resolveSelectors(WARTOOLS_CATALOG, prev.preset, prev.enable);
      if (currentSet.has(toolName)) {
        currentSet.delete(toolName);
      } else {
        currentSet.add(toolName);
      }
      return {
        ...prev,
        preset: 'none',
        enable: Array.from(currentSet),
      };
    });
  };

  const handleToggleDomain = (domain: string, enableAll: boolean) => {
    setConfig((prev) => {
      const currentSet = resolveSelectors(WARTOOLS_CATALOG, prev.preset, prev.enable);
      for (const t of WARTOOLS_CATALOG) {
        if (t.domain === domain) {
          if (enableAll) currentSet.add(t.name);
          else currentSet.delete(t.name);
        }
      }
      return {
        ...prev,
        preset: 'none',
        enable: Array.from(currentSet),
      };
    });
  };

  const handleOpenInPlayground = (toolName: string) => {
    setSelectedToolName(toolName);
    setSection('playground');
  };

  const handleResetDefaultOff = () => {
    setConfig((prev) => ({
      ...prev,
      preset: 'none',
      enable: [],
    }));
  };

  const handleUpdateSecurity = (patch: Partial<WarToolsConfig['security']>) => {
    setConfig((prev) => ({
      ...prev,
      security: {
        ...prev.security,
        ...patch,
      },
    }));
  };

  const navItems: Array<{ id: ActiveSection; label: string }> = [
    { id: 'catalog', label: 'Catalog' },
    { id: 'playground', label: 'Playground' },
    { id: 'config', label: 'Configuration' },
    { id: 'docs', label: 'Documentation' },
  ];

  return (
    <div className="min-h-screen bg-[#0d1220] text-[#f5f7fb]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="border-b border-[#27344d] bg-[#0d1220]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#catalog"
            onClick={(e) => {
              e.preventDefault();
              setSection('catalog');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#f5f7fb] whitespace-nowrap shrink-0"
          >
            WarToolsAI
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium text-[#a6b6cb]" aria-label="Primary">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-b-2 border-[#70e9ca] text-[#f5f7fb]'
                      : 'text-[#a6b6cb] hover:text-[#f5f7fb]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            {activeTools.size > 0 ? (
              <button
                type="button"
                onClick={handleResetDefaultOff}
                className="rounded-lg border border-[#334463] bg-[#131a2b] px-4 py-2 text-xs font-medium text-[#f5f7fb] transition-colors hover:border-[#70e9ca]/60 whitespace-nowrap shrink-0"
              >
                Reset Default-Off
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSelectPreset('agent-core')}
                className="rounded-lg bg-[#70e9ca] px-4 py-2 text-xs font-semibold text-[#0d1220] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Enable Agent Core
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {section === 'catalog' && (
          <CatalogView
            config={config}
            activeTools={activeTools}
            onSelectPreset={handleSelectPreset}
            onToggleTool={handleToggleTool}
            onToggleDomain={handleToggleDomain}
            onOpenInPlayground={handleOpenInPlayground}
          />
        )}
        {section === 'playground' && (
          <PlaygroundView
            config={config}
            activeTools={activeTools}
            selectedToolName={selectedToolName}
            onSelectTool={setSelectedToolName}
            onToggleTool={handleToggleTool}
          />
        )}
        {section === 'config' && (
          <ConfigExportView
            config={config}
            activeTools={activeTools}
            onUpdateSecurity={handleUpdateSecurity}
          />
        )}
        {section === 'docs' && <DocsView />}
      </main>

      <footer className="mt-12 border-t border-[#27344d]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-[#7486a0]">
          <span>WarToolsAI by WarlockCode · MIT License</span>
          <span>50-tool specification · Default-Off explicit activation</span>
        </div>
      </footer>
    </div>
  );
}
