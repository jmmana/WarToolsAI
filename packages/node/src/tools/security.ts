import net from 'node:net';
import { isPrivateIp } from '../lib/net.js';
import { MAX_INPUT_CHARS, redactSecrets } from '../lib/patterns.js';
import { ToolExecutionError } from '../runtime/errors.js';
import { PLACEHOLDER_PREFIX } from '../runtime/vault.js';
import type { ToolHandlerMap } from './context.js';

export const securityHandlers: ToolHandlerMap = {
  'security.redact_secrets': ({ input, sessionId, vault }) => {
    if (typeof input.text !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'text is required and must be a string.');
    if (input.text.length > MAX_INPUT_CHARS) throw new ToolExecutionError('INVALID_INPUT', `text exceeds ${MAX_INPUT_CHARS} characters.`);
    if (input.vault != null && typeof input.vault !== 'boolean') throw new ToolExecutionError('INVALID_INPUT', 'vault must be a boolean.');
    if (input.vault === true) {
      // A literal <SECRET_n> in the input would be indistinguishable from a vault placeholder on restore.
      if (input.text.includes(PLACEHOLDER_PREFIX)) throw new ToolExecutionError('INVALID_INPUT', 'text already contains a <SECRET_n> placeholder.');
      const vaultId = vault.open(sessionId);
      const r = redactSecrets(input.text, (_type, value) => vault.add(sessionId, value));
      return { redactedText: r.text, count: r.findings.reduce((n, f) => n + f.count, 0), findings: r.findings, vaultId };
    }
    const r = redactSecrets(input.text);
    return { redactedText: r.text, count: r.findings.reduce((n, f) => n + f.count, 0), findings: r.findings };
  },
  'security.restore_secrets': ({ input, sessionId, vault }) => {
    if (typeof input.text !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'text is required and must be a string.');
    if (input.text.length > MAX_INPUT_CHARS) throw new ToolExecutionError('INVALID_INPUT', `text exceeds ${MAX_INPUT_CHARS} characters.`);
    if (input.vaultId != null && typeof input.vaultId !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'vaultId must be a string.');
    return { restoredText: vault.restore(sessionId, input.vaultId ?? undefined, input.text) };
  },
  'security.vault_clear': ({ sessionId, vault }) => ({ cleared: vault.clear(sessionId) }),
  'security.scan_prompt_injection': ({ input }) => {
    const text = String(input.text ?? '');
    const flags: string[] = [];
    if (/ignore (?:all |previous |prior )+instructions/i.test(text)) flags.push('instruction_override_phrase');
    if (/(?:reveal|print|dump|leak).{0,24}(?:system prompt|secret|api key)/i.test(text)) flags.push('secret_or_prompt_exfiltration');
    if (/(?:^|\n)\s*(?:system|developer|assistant)\s*:/i.test(text) || /<\|im_start\|>/i.test(text)) flags.push('role_impersonation_marker');
    if (/[\u200B-\u200F\u202A-\u202E\uFEFF]/.test(text)) flags.push('hidden_unicode_control_chars');
    const riskLevel = flags.length >= 2 ? 'high' : flags.length === 1 ? 'medium' : 'low';
    return { riskLevel, flags, sanitizedText: text.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '') };
  },
  'security.url_inspect': ({ input }) => {
    let parsed: URL;
    try {
      parsed = new URL(String(input.url ?? ''));
    } catch {
      return { valid: false, protocol: '', host: '', isPrivateNetwork: false, isPunycode: false, queryParams: {} };
    }
    const host = parsed.hostname.toLowerCase();
    const isLocal =
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      (net.isIP(host) !== 0 && isPrivateIp(host));
    const queryParams: Record<string, string> = {};
    parsed.searchParams.forEach((v, k) => {
      queryParams[k] = v;
    });
    return {
      valid: true,
      protocol: parsed.protocol.replace(/:$/, ''),
      host,
      isPrivateNetwork: isLocal,
      isPunycode: host.includes('xn--'),
      queryParams,
    };
  },
};
