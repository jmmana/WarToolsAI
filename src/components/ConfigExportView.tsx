import React, { useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { WARTOOLS_CATALOG } from '../shared/catalog';
import type { WarToolsConfig } from '../shared/types';

interface ConfigExportViewProps {
  config: WarToolsConfig;
  activeTools: Set<string>;
  onUpdateSecurity: (patch: Partial<WarToolsConfig['security']>) => void;
}

export const ConfigExportView: React.FC<ConfigExportViewProps> = ({
  config,
  activeTools,
  onUpdateSecurity,
}) => {
  const [sdkTab, setSdkTab] = useState<'json' | 'ts' | 'python' | 'dotnet' | 'schemas'>('json');
  const [copied, setCopied] = useState(false);

  const effectiveEnableList = useMemo(() => {
    if (config.enable.length > 0) return config.enable;
    return Array.from(activeTools);
  }, [config.enable, activeTools]);

  const configJson = useMemo(() => {
    return JSON.stringify(
      {
        defaultState: 'off',
        ...(config.preset !== 'none' && config.enable.length === 0 ? { preset: config.preset } : {}),
        enable: effectiveEnableList,
        security: config.security,
      },
      null,
      2,
    );
  }, [config, effectiveEnableList]);

  const tsSnippet = useMemo(() => {
    const enableArg = JSON.stringify(effectiveEnableList);
    const firstTool = Array.from(activeTools)[0] ?? 'time.now';
    return `import { WarTools } from "@warlockcode/wartools-ai";

const tools = WarTools.create({
  preset: "${config.preset}",
  enable: ${enableArg},
  security: {
    fsRoot: "${config.security.fsRoot}",
    httpAllowDomains: ${JSON.stringify(config.security.httpAllowDomains)},
    maxOutputChars: ${config.security.maxOutputChars},
    timeoutMs: ${config.security.timeoutMs}
  }
});

const definitions = tools.getToolDefinitions();
const result = await tools.execute("${firstTool}", {});`;
  }, [config, effectiveEnableList, activeTools]);

  const pythonSnippet = useMemo(() => {
    const enableArg = JSON.stringify(effectiveEnableList);
    const firstTool = Array.from(activeTools)[0] ?? 'time.now';
    return `from warlockcode_wartools_ai import WarTools

tools = WarTools.create(
    preset="${config.preset}",
    enable=${enableArg},
    fs_root="${config.security.fsRoot}",
    http_allow_domains=${JSON.stringify(config.security.httpAllowDomains)},
    max_output_chars=${config.security.maxOutputChars},
    timeout_ms=${config.security.timeoutMs},
)

definitions = tools.get_tool_definitions()
result = await tools.execute("${firstTool}", {})`;
  }, [config, effectiveEnableList, activeTools]);

  const dotnetSnippet = useMemo(() => {
    const enableList = effectiveEnableList.map((t) => `"${t}"`).join(', ');
    const firstTool = Array.from(activeTools)[0] ?? 'time.now';
    return `using WarlockCode.WarToolsAI;

var tools = WarTools.Create(options => {
    options.Preset = "${config.preset}";
    options.Enable = new[] { ${enableList} };
    options.Security.FsRoot = "${config.security.fsRoot}";
    options.Security.MaxOutputChars = ${config.security.maxOutputChars};
    options.Security.TimeoutMs = ${config.security.timeoutMs};
});

var definitions = tools.GetToolDefinitions();
var result = await tools.ExecuteAsync("${firstTool}", new { });`;
  }, [config, effectiveEnableList, activeTools]);

  const exportedDefinitions = useMemo(() => {
    const defs = WARTOOLS_CATALOG.filter((t) => activeTools.has(t.name)).map((t) => ({
      name: t.name,
      description: t.summary,
      inputSchema: t.inputSchema,
    }));
    return JSON.stringify(defs, null, 2);
  }, [activeTools]);

  const displayedCode =
    sdkTab === 'json'
      ? configJson
      : sdkTab === 'ts'
        ? tsSnippet
        : sdkTab === 'python'
          ? pythonSnippet
          : sdkTab === 'dotnet'
            ? dotnetSnippet
            : exportedDefinitions;

  const handleCopy = () => {
    navigator.clipboard.writeText(displayedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Security Policy & Environment Editor */}
      <section className="space-y-5 rounded-xl border border-[#27344d] bg-[#131a2b] p-5 lg:col-span-5">
        <div>
          <h2 className="text-lg font-semibold text-[#f5f7fb]">Security & Runtime Limits</h2>
          <p className="mt-1 text-xs text-[#a6b6cb]">
            Configure sandbox boundaries and domain allowlists enforced by the runtime.
          </p>
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <label htmlFor="fs-root" className="block font-medium text-[#cbd5e1]">
              Filesystem Sandbox Root (fsRoot)
            </label>
            <input
              id="fs-root"
              type="text"
              value={config.security.fsRoot}
              onChange={(e) => onUpdateSecurity({ fsRoot: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-[#27344d] bg-[#0d1220] px-3 py-2 font-mono text-xs text-[#f5f7fb] focus:border-[#70e9ca] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="http-allow" className="block font-medium text-[#cbd5e1]">
              HTTP Allowlist Domains (comma-separated)
            </label>
            <input
              id="http-allow"
              type="text"
              value={config.security.httpAllowDomains.join(', ')}
              onChange={(e) =>
                onUpdateSecurity({
                  httpAllowDomains: e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="mt-1.5 w-full rounded-lg border border-[#27344d] bg-[#0d1220] px-3 py-2 font-mono text-xs text-[#f5f7fb] focus:border-[#70e9ca] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="max-chars" className="block font-medium text-[#cbd5e1]">
                maxOutputChars
              </label>
              <input
                id="max-chars"
                type="number"
                min={500}
                max={64000}
                value={config.security.maxOutputChars}
                onChange={(e) => onUpdateSecurity({ maxOutputChars: Number(e.target.value) || 16000 })}
                className="mt-1.5 w-full rounded-lg border border-[#27344d] bg-[#0d1220] px-3 py-2 font-mono text-xs text-[#f5f7fb] focus:border-[#70e9ca] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="timeout-ms" className="block font-medium text-[#cbd5e1]">
                timeoutMs
              </label>
              <input
                id="timeout-ms"
                type="number"
                min={500}
                max={30000}
                value={config.security.timeoutMs}
                onChange={(e) => onUpdateSecurity({ timeoutMs: Number(e.target.value) || 10000 })}
                className="mt-1.5 w-full rounded-lg border border-[#27344d] bg-[#0d1220] px-3 py-2 font-mono text-xs text-[#f5f7fb] focus:border-[#70e9ca] focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-[#27344d] pt-4">
            <div className="font-medium text-[#cbd5e1]">CLI & Environment Equivalents</div>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-[#27344d] bg-[#0b101b] p-3 font-mono text-[11px] leading-relaxed text-[#a6b6cb]">
              <code>{`npx @warlockcode/wartools-ai ${
                config.preset !== 'none' && config.enable.length === 0
                  ? `--preset ${config.preset}`
                  : `--enable "${effectiveEnableList.join(',')}"`
              }
WARTOOLS_ENABLE="${effectiveEnableList.join(',')}"
WARTOOLS_FS_ROOT="${config.security.fsRoot}"
WARTOOLS_HTTP_ALLOWLIST="${config.security.httpAllowDomains.join(',')}"`}</code>
            </pre>
          </div>
        </div>
      </section>

      {/* Exported Config / SDK Snippets / Active Tool Definitions */}
      <section className="flex flex-col rounded-xl border border-[#27344d] bg-[#131a2b] lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27344d] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#27344d] bg-[#0d1220] p-1">
            {(
              [
                { id: 'json', label: 'wartools.config.json' },
                { id: 'ts', label: 'TypeScript SDK' },
                { id: 'python', label: 'Python SDK' },
                { id: 'dotnet', label: '.NET SDK' },
                { id: 'schemas', label: `Definitions (${activeTools.size})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSdkTab(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sdkTab === tab.id
                    ? 'bg-[#192236] text-[#70e9ca]'
                    : 'text-[#a6b6cb] hover:text-[#f5f7fb]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#27344d] bg-[#0d1220] px-3 py-1.5 text-xs text-[#cbd5e1] hover:border-[#70e9ca]/60 whitespace-nowrap shrink-0"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="flex-1 p-4">
          <pre className="max-h-[520px] overflow-auto rounded-lg border border-[#27344d] bg-[#0b101b] p-4 font-mono text-[12px] leading-relaxed text-[#dbe4f0]">
            <code>{displayedCode}</code>
          </pre>
        </div>
      </section>
    </div>
  );
};
