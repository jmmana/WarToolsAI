import { useState } from 'react';
import type { WarToolsConfig } from '../shared/types';

interface ConfigExportViewProps {
  config: WarToolsConfig;
  onUpdateSecurity: (patch: Partial<WarToolsConfig['security']>) => void;
}

export function ConfigExportView({ config, onUpdateSecurity }: ConfigExportViewProps) {
  const [domainsDraft, setDomainsDraft] = useState(config.security.httpAllowDomains.join(', '));
  const [copied, setCopied] = useState(false);

  const exportedJson = JSON.stringify(config, null, 2);

  const nodeSnippet = `import { WarTools } from '@warlockcode/wartools-ai';

const kit = WarTools.create(${exportedJson});`;

  const pythonSnippet = `from warlockcode_wartools_ai import WarTools, SecurityConfig

kit = WarTools.create(
    preset="${config.preset}",
    enable=${JSON.stringify(config.enable)},
    security=SecurityConfig(
        fs_root="${config.security.fsRoot}",
        http_allow_domains=${JSON.stringify(config.security.httpAllowDomains)},
        max_output_chars=${config.security.maxOutputChars},
        timeout_ms=${config.security.timeoutMs},
    ),
)`;

  async function handleCopy() {
    await navigator.clipboard.writeText(exportedJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-5 space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
        <h3 className="text-sm font-semibold text-slate-100">Security Boundaries</h3>

        <div>
          <label htmlFor="fs-root" className="block text-xs font-medium text-slate-400 mb-1">
            Sandbox fsRoot
          </label>
          <input
            id="fs-root"
            type="text"
            value={config.security.fsRoot}
            onChange={(e) => onUpdateSecurity({ fsRoot: e.target.value })}
            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="http-allow" className="block text-xs font-medium text-slate-400 mb-1">
            HTTP Allowlist Domains (comma-separated)
          </label>
          <input
            id="http-allow"
            type="text"
            value={domainsDraft}
            onChange={(e) => {
              setDomainsDraft(e.target.value);
              onUpdateSecurity({
                httpAllowDomains: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
            }}
            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="max-chars" className="block text-xs font-medium text-slate-400 mb-1">
              Max Output Chars
            </label>
            <input
              id="max-chars"
              type="number"
              value={config.security.maxOutputChars}
              onChange={(e) => onUpdateSecurity({ maxOutputChars: Number(e.target.value) || 16000 })}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="timeout-ms" className="block text-xs font-medium text-slate-400 mb-1">
              HTTP Timeout (ms)
            </label>
            <input
              id="timeout-ms"
              type="number"
              value={config.security.timeoutMs}
              onChange={(e) => onUpdateSecurity({ timeoutMs: Number(e.target.value) || 10000 })}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Exportable Policy & SDK Snippets</h3>
          <button
            type="button"
            onClick={handleCopy}
            className="whitespace-nowrap shrink-0 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            {copied ? 'Copied JSON' : 'Copy JSON'}
          </button>
        </div>

        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200">
          {nodeSnippet}
        </pre>
        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200">
          {pythonSnippet}
        </pre>
      </div>
    </section>
  );
}
