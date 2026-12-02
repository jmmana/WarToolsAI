import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Play, RotateCcw } from 'lucide-react';
import { TOOL_DOMAINS, WARTOOLS_CATALOG } from '../shared/catalog';
import type { SessionSnapshot, WarToolEnvelope, WarToolsConfig } from '../shared/types';

interface PlaygroundViewProps {
  config: WarToolsConfig;
  activeTools: Set<string>;
  selectedToolName: string;
  onSelectTool: (name: string) => void;
  onToggleTool: (name: string) => void;
}

export const PlaygroundView: React.FC<PlaygroundViewProps> = ({
  config,
  activeTools,
  selectedToolName,
  onSelectTool,
  onToggleTool,
}) => {
  const selectedTool = useMemo(
    () => WARTOOLS_CATALOG.find((t) => t.name === selectedToolName) ?? WARTOOLS_CATALOG[0],
    [selectedToolName],
  );

  const [inputText, setInputText] = useState(() => JSON.stringify(selectedTool.sampleInput, null, 2));
  const [parseError, setParseError] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);
  const [envelope, setEnvelope] = useState<WarToolEnvelope | null>(null);
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [stateTab, setStateTab] = useState<'kv' | 'scratchpad' | 'checkpoints' | 'traces'>('kv');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setInputText(JSON.stringify(selectedTool.sampleInput, null, 2));
    setParseError(null);
  }, [selectedTool]);

  const fetchSession = async () => {
    try {
      const res = await fetch('/api/session');
      if (res.ok) {
        setSession(await res.json());
      }
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    fetchSession();
  }, []);

  const handleExecute = async () => {
    let parsedInput: Record<string, unknown>;
    try {
      parsedInput = inputText.trim() ? JSON.parse(inputText) : {};
      setParseError(null);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Invalid JSON input');
      return;
    }

    setExecuting(true);
    try {
      const res = await fetch('/api/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: selectedTool.name,
          input: parsedInput,
          config,
        }),
      });
      const result: WarToolEnvelope = await res.json();
      setEnvelope(result);
      await fetchSession();
    } catch {
      setEnvelope({
        ok: false,
        tool: selectedTool.name,
        data: null,
        error: {
          code: 'CLIENT_FETCH_ERROR',
          message: 'Failed to reach WarToolsAI execution endpoint.',
          recoverable: true,
        },
        meta: { durationMs: 0, truncated: false },
      });
    } finally {
      setExecuting(false);
    }
  };

  const handleResetSession = async () => {
    const res = await fetch('/api/session/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (res.ok) {
      setSession(await res.json());
    }
  };

  const handleCopyEnvelope = () => {
    if (!envelope) return;
    navigator.clipboard.writeText(JSON.stringify(envelope, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const isEnabled = activeTools.has(selectedTool.name);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Sidebar: 50-Tool Domain List */}
      <aside className="rounded-xl border border-[#27344d] bg-[#131a2b] lg:col-span-3">
        <div className="border-b border-[#27344d] px-4 py-3">
          <div className="text-xs font-semibold text-[#f5f7fb]">Tool Selector</div>
          <div className="mt-0.5 text-xs text-[#7486a0]">
            {activeTools.size} active · {WARTOOLS_CATALOG.length - activeTools.size} disabled
          </div>
        </div>
        <div className="max-h-[680px] overflow-y-auto p-2">
          {TOOL_DOMAINS.map((domain) => {
            const tools = WARTOOLS_CATALOG.filter((t) => t.domain === domain);
            return (
              <div key={domain} className="mb-3">
                <div className="px-2 py-1 font-mono text-[11px] font-semibold text-[#7486a0]">
                  {domain}.*
                </div>
                <div className="space-y-0.5">
                  {tools.map((tool) => {
                    const active = activeTools.has(tool.name);
                    const selected = tool.name === selectedTool.name;
                    return (
                      <button
                        key={tool.name}
                        type="button"
                        onClick={() => onSelectTool(tool.name)}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                          selected
                            ? 'bg-[#192236] text-[#70e9ca]'
                            : 'text-[#cbd5e1] hover:bg-[#192236]/50 hover:text-[#f5f7fb]'
                        }`}
                      >
                        <span className="truncate">{tool.name}</span>
                        <span className={`ml-2 shrink-0 text-[11px] ${active ? 'text-[#70e9ca]' : 'text-[#52617a]'}`}>
                          {active ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Execution Workbench */}
      <div className="space-y-6 lg:col-span-9">
        {/* Selected Tool Contract & Controls */}
        <section className="rounded-xl border border-[#27344d] bg-[#131a2b] p-5">
          <div className="flex flex-col gap-4 border-b border-[#27344d] pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#a6b6cb]">
                <span>Issue #{String(selectedTool.issueNumber).padStart(2, '0')}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedTool.priority}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedTool.dependencies}</span>
                <span aria-hidden="true">·</span>
                <span className={isEnabled ? 'text-[#70e9ca]' : 'text-[#f87171]'}>
                  {isEnabled ? 'Enabled in registry' : 'Disabled (Default-Off)'}
                </span>
              </div>
              <h2 className="mt-1.5 font-mono text-xl font-semibold text-[#f5f7fb]">{selectedTool.name}</h2>
              <p className="mt-1 text-sm text-[#a6b6cb]">{selectedTool.summary}</p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onToggleTool(selectedTool.name)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isEnabled
                    ? 'border-[#37a78d]/60 bg-[#37a78d]/15 text-[#70e9ca]'
                    : 'border-[#70e9ca]/50 bg-[#192236] text-[#f5f7fb] hover:border-[#70e9ca]'
                }`}
              >
                {isEnabled ? 'Disable Tool' : 'Enable Tool'}
              </button>
              <button
                type="button"
                onClick={handleExecute}
                disabled={executing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#70e9ca] px-4 py-2 text-xs font-semibold text-[#0d1220] transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                {executing ? 'Running...' : 'Execute Tool'}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 text-xs lg:grid-cols-2">
            <div>
              <div className="mb-1 text-[#7486a0]">Input Contract</div>
              <div className="rounded-lg border border-[#27344d] bg-[#0b101b] p-3 font-mono text-[12px] text-[#dbe4f0] overflow-x-auto">
                {selectedTool.inputSignature}
              </div>
            </div>
            <div>
              <div className="mb-1 text-[#7486a0]">Output Contract</div>
              <div className="rounded-lg border border-[#27344d] bg-[#0b101b] p-3 font-mono text-[12px] text-[#dbe4f0] overflow-x-auto">
                {selectedTool.outputSignature}
              </div>
            </div>
          </div>
        </section>

        {/* Input JSON + Response Envelope */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="flex flex-col rounded-xl border border-[#27344d] bg-[#131a2b]">
            <div className="flex items-center justify-between border-b border-[#27344d] px-4 py-3">
              <span className="text-xs font-semibold text-[#f5f7fb]">Input Arguments (JSON)</span>
              <button
                type="button"
                onClick={() => {
                  setInputText(JSON.stringify(selectedTool.sampleInput, null, 2));
                  setParseError(null);
                }}
                className="text-xs text-[#70e9ca] hover:underline whitespace-nowrap shrink-0"
              >
                Load Sample
              </button>
            </div>
            <div className="flex-1 p-4">
              <textarea
                aria-label="Tool input JSON"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                rows={12}
                spellCheck={false}
                className="w-full rounded-lg border border-[#27344d] bg-[#0b101b] p-3 font-mono text-[13px] leading-relaxed text-[#f5f7fb] focus:border-[#70e9ca] focus:outline-none"
              />
              {parseError && (
                <p className="mt-2 font-mono text-xs text-[#f87171]">JSON syntax error: {parseError}</p>
              )}
            </div>
          </div>

          <div className="flex flex-col rounded-xl border border-[#27344d] bg-[#131a2b]">
            <div className="flex items-center justify-between border-b border-[#27344d] px-4 py-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-[#f5f7fb]">Response Envelope</span>
                {envelope && (
                  <>
                    <span className="text-[#52617a]" aria-hidden="true">·</span>
                    <span className={envelope.ok ? 'text-[#70e9ca]' : 'text-[#f87171]'}>
                      {envelope.ok ? 'ok: true' : `ok: false (${envelope.error?.code})`}
                    </span>
                    <span className="text-[#52617a]" aria-hidden="true">·</span>
                    <span className="font-mono text-[#a6b6cb] tabular-nums">{envelope.meta.durationMs}ms</span>
                  </>
                )}
              </div>
              {envelope && (
                <button
                  type="button"
                  onClick={handleCopyEnvelope}
                  className="inline-flex items-center gap-1 text-xs text-[#a6b6cb] hover:text-[#f5f7fb] whitespace-nowrap shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>
            <div className="flex-1 p-4">
              {envelope ? (
                <pre className="max-h-[292px] overflow-auto rounded-lg border border-[#27344d] bg-[#0b101b] p-3 font-mono text-[12px] leading-relaxed text-[#dbe4f0]">
                  <code>{JSON.stringify(envelope, null, 2)}</code>
                </pre>
              ) : (
                <div className="flex h-[268px] flex-col items-center justify-center rounded-lg border border-dashed border-[#27344d] bg-[#0b101b]/50 px-6 text-center">
                  <p className="text-sm font-medium text-[#cbd5e1]">Ready to invoke {selectedTool.name}</p>
                  <p className="mt-1 text-xs text-[#7486a0]">
                    {isEnabled
                      ? 'Click Execute Tool to run the handler and inspect the standard envelope.'
                      : 'Executing while disabled verifies the controlled TOOL_DISABLED error envelope.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Session State Inspector */}
        <section className="rounded-xl border border-[#27344d] bg-[#131a2b]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27344d] px-4 py-3">
            <div className="flex items-center gap-1 rounded-lg border border-[#27344d] bg-[#0d1220] p-1">
              {(
                [
                  { id: 'kv', label: `KV Store (${session?.kv.length ?? 0})` },
                  { id: 'scratchpad', label: `Scratchpad (${session?.scratchpad.steps.length ?? 0})` },
                  { id: 'checkpoints', label: `Checkpoints (${session?.checkpoints.length ?? 0})` },
                  { id: 'traces', label: `Trace Log (${session?.traces.length ?? 0})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStateTab(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    stateTab === tab.id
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
              onClick={handleResetSession}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#27344d] bg-[#0d1220] px-3 py-1.5 text-xs text-[#a6b6cb] transition-colors hover:border-[#52617a] hover:text-[#f5f7fb] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear Session State
            </button>
          </div>

          <div className="p-4">
            {stateTab === 'kv' && (
              session && session.kv.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead>
                      <tr className="border-b border-[#27344d] text-[#7486a0]">
                        <th className="pb-2 pr-4">Namespace</th>
                        <th className="pb-2 pr-4">Key</th>
                        <th className="pb-2 pr-4">Value</th>
                        <th className="pb-2">Expires</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#27344d] text-[#dbe4f0]">
                      {session.kv.map((item) => (
                        <tr key={`${item.namespace}:${item.key}`}>
                          <td className="py-2 pr-4 text-[#a6b6cb]">{item.namespace}</td>
                          <td className="py-2 pr-4 text-[#70e9ca]">{item.key}</td>
                          <td className="py-2 pr-4">{JSON.stringify(item.value)}</td>
                          <td className="py-2 text-[#7486a0]">{item.expiresAt ?? 'none'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-[#7486a0]">
                  No keys stored in session KV yet. Enable <code className="font-mono text-[#a6b6cb]">kv.set</code> or{' '}
                  <code className="font-mono text-[#a6b6cb]">kv.incr</code> to populate session storage.
                </p>
              )
            )}

            {stateTab === 'scratchpad' && (
              session && (session.scratchpad.goal || session.scratchpad.notes.length > 0) ? (
                <div className="space-y-4 text-xs">
                  {session.scratchpad.goal && (
                    <div>
                      <div className="text-[#7486a0]">Active Goal</div>
                      <div className="mt-1 text-sm font-medium text-[#f5f7fb]">{session.scratchpad.goal}</div>
                      <ul className="mt-2 space-y-1.5">
                        {session.scratchpad.steps.map((s) => (
                          <li key={s.id} className="flex items-center justify-between rounded border border-[#27344d] bg-[#0b101b] px-3 py-2">
                            <span className="text-[#dbe4f0]">
                              <span className="font-mono text-[#7486a0] mr-2">{s.id}</span>
                              {s.title}
                            </span>
                            <span className="font-mono text-[#70e9ca]">{s.status}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {session.scratchpad.notes.length > 0 && (
                    <div>
                      <div className="text-[#7486a0]">Notes</div>
                      <ul className="mt-2 space-y-1.5">
                        {session.scratchpad.notes.map((n) => (
                          <li key={n.noteId} className="rounded border border-[#27344d] bg-[#0b101b] px-3 py-2 text-[#dbe4f0]">
                            <span className="font-mono text-[#70e9ca] mr-2">[{n.tag}]</span>
                            {n.content}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#7486a0]">
                  Scratchpad is empty. Run <code className="font-mono text-[#a6b6cb]">scratchpad.set_plan</code> or{' '}
                  <code className="font-mono text-[#a6b6cb]">scratchpad.add_note</code>.
                </p>
              )
            )}

            {stateTab === 'checkpoints' && (
              session && session.checkpoints.length > 0 ? (
                <ul className="space-y-1.5 font-mono text-xs">
                  {session.checkpoints.map((cp) => (
                    <li key={cp.name} className="flex items-center justify-between rounded border border-[#27344d] bg-[#0b101b] px-3 py-2">
                      <span className="text-[#70e9ca]">{cp.name}</span>
                      <span className="text-[#7486a0]">{cp.timestamp}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#7486a0]">
                  No checkpoints saved. Use <code className="font-mono text-[#a6b6cb]">state.checkpoint</code> to snapshot KV and scratchpad state.
                </p>
              )
            )}

            {stateTab === 'traces' && (
              session && session.traces.length > 0 ? (
                <ul className="space-y-1.5 font-mono text-xs">
                  {session.traces.map((tr, idx) => (
                    <li key={idx} className="rounded border border-[#27344d] bg-[#0b101b] px-3 py-2 text-[#dbe4f0]">
                      <span className="text-[#7486a0]">{tr.timestamp}</span>
                      <span className="mx-2 text-[#70e9ca]">[{tr.level}]</span>
                      <span className="font-semibold">{tr.step}:</span> {tr.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#7486a0]">
                  No trace events recorded. Run <code className="font-mono text-[#a6b6cb]">trace.log_event</code> to log structured milestones.
                </p>
              )
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
