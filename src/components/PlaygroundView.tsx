import { Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SessionSnapshot, ToolDescriptor, WarToolEnvelope, WarToolsConfig } from '../shared/types';

interface PlaygroundViewProps {
  catalog: ToolDescriptor[];
  selectedToolName: string;
  onSelectTool: (name: string) => void;
  activeTools: Set<string>;
  config: WarToolsConfig;
  sessionSnapshot: SessionSnapshot | null;
  onRefreshSession: () => Promise<void>;
}

export function PlaygroundView({
  catalog,
  selectedToolName,
  onSelectTool,
  activeTools,
  config,
  sessionSnapshot,
  onRefreshSession,
}: PlaygroundViewProps) {
  const selectedTool = catalog.find((t) => t.name === selectedToolName) ?? catalog[0];
  const [inputJson, setInputJson] = useState(() => JSON.stringify(selectedTool.sampleInput, null, 2));
  const [running, setRunning] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [envelope, setEnvelope] = useState<WarToolEnvelope | null>(null);

  useEffect(() => {
    setInputJson(JSON.stringify(selectedTool.sampleInput, null, 2));
    setParseError(null);
  }, [selectedTool.name, selectedTool.sampleInput]);

  async function handleRun() {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(inputJson || '{}');
      setParseError(null);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Invalid JSON payload');
      return;
    }

    setRunning(true);
    try {
      const res = await fetch('/api/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: selectedTool.name,
          input: parsed,
          config,
          sessionId: 'default',
        }),
      });
      const data = (await res.json()) as WarToolEnvelope;
      setEnvelope(data);
      await onRefreshSession();
    } finally {
      setRunning(false);
    }
  }

  const isEnabled = activeTools.has(selectedTool.name);

  return (
    <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-7 space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1">
            <label htmlFor="tool-selector" className="block text-xs font-medium text-slate-400 mb-1.5">
              Target Tool
            </label>
            <select
              id="tool-selector"
              value={selectedTool.name}
              onChange={(e) => onSelectTool(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
            >
              {catalog.map((t) => (
                <option key={t.name} value={t.name}>
                  #{String(t.issueNumber).padStart(2, '0')} · {t.name} ({activeTools.has(t.name) ? 'Enabled' : 'Disabled'})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="mt-5 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 transition-colors"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running...' : 'Execute Tool'}
          </button>
        </div>

        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
          <span>Issue #{selectedTool.issueNumber}</span>
          <span aria-hidden="true">·</span>
          <span>Domain: {selectedTool.domain}</span>
          <span aria-hidden="true">·</span>
          <span className={isEnabled ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
            {isEnabled ? 'Active in policy' : 'Disabled (will return TOOL_DISABLED)'}
          </span>
        </div>

        <div>
          <label htmlFor="tool-input" className="block text-xs font-medium text-slate-400 mb-1.5">
            JSON Arguments
          </label>
          <textarea
            id="tool-input"
            rows={8}
            value={inputJson}
            onChange={(e) => setInputJson(e.target.value)}
            spellCheck={false}
            className="w-full rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-amber-500 focus:outline-none"
          />
          {parseError && <p className="mt-1.5 text-xs text-red-400">{parseError}</p>}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-slate-400">
            <span>Response Envelope</span>
            {envelope && (
              <span className="font-mono tabular-nums">
                {envelope.ok ? 'OK' : envelope.error?.code} · {envelope.meta.durationMs}ms · truncated={String(envelope.meta.truncated)}
              </span>
            )}
          </div>
          <pre className="min-h-[160px] overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
            {envelope ? JSON.stringify(envelope, null, 2) : 'Execute a tool to inspect the WarToolEnvelope output.'}
          </pre>
        </div>
      </div>

      <div className="lg:col-span-5 space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
        <h3 className="text-sm font-semibold text-slate-100">Session State & Traces</h3>
        <div className="space-y-4 text-xs">
          <div>
            <div className="font-medium text-slate-400 mb-1">KV Entries ({sessionSnapshot?.kv.length ?? 0})</div>
            <pre className="max-h-36 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-slate-300">
              {JSON.stringify(sessionSnapshot?.kv ?? [], null, 2)}
            </pre>
          </div>
          <div>
            <div className="font-medium text-slate-400 mb-1">Scratchpad</div>
            <pre className="max-h-36 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-slate-300">
              {JSON.stringify(sessionSnapshot?.scratchpad ?? { goal: '', steps: [], notes: [] }, null, 2)}
            </pre>
          </div>
          <div>
            <div className="font-medium text-slate-400 mb-1">
              Checkpoints ({sessionSnapshot?.checkpoints.length ?? 0}) · Traces ({sessionSnapshot?.traces.length ?? 0})
            </div>
            <pre className="max-h-36 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-slate-300">
              {JSON.stringify(
                {
                  checkpoints: sessionSnapshot?.checkpoints ?? [],
                  traces: sessionSnapshot?.traces ?? [],
                },
                null,
                2,
              )}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
