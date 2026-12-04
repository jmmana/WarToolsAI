import dns from 'node:dns/promises';
import net from 'node:net';
import { ToolExecutionError } from '../runtime/errors.js';
import type { WarToolsSecurityConfig } from '../types.js';

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    return (
      norm === '::1' ||
      norm === '::' ||
      norm.startsWith('fc') ||
      norm.startsWith('fd') ||
      norm.startsWith('fe80:') ||
      norm.startsWith('::ffff:127.') ||
      norm.startsWith('::ffff:10.') ||
      norm.startsWith('::ffff:192.168.')
    );
  }
  return false;
}

export function domainMatches(hostname: string, list: string[]): boolean {
  const host = hostname.toLowerCase();
  return list.some((pattern) => {
    const clean = pattern.trim().toLowerCase();
    if (!clean) return false;
    if (clean === '*') return true;
    return host === clean || host.endsWith(`.${clean}`);
  });
}

export async function safeFetchText(
  rawUrl: string,
  security: WarToolsSecurityConfig,
  headers?: Record<string, string>,
  overrideTimeoutMs?: number,
): Promise<{ statusCode: number; contentType: string; body: string; finalUrl: string }> {
  let currentUrl: URL;
  try {
    currentUrl = new URL(rawUrl);
  } catch {
    throw new ToolExecutionError('INVALID_INPUT', 'Provided URL is not valid.');
  }

  const timeoutMs = Math.min(overrideTimeoutMs ?? security.timeoutMs ?? 10000, 15000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let redirectCount = 0; redirectCount < 4; redirectCount++) {
      if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
        throw new ToolExecutionError('UNSUPPORTED_PROTOCOL', 'Only http and https URLs are permitted.');
      }

      const host = currentUrl.hostname.toLowerCase();
      if (security.httpBlockDomains && domainMatches(host, security.httpBlockDomains)) {
        throw new ToolExecutionError('DOMAIN_NOT_ALLOWED', `Domain "${host}" is explicitly blocklisted.`);
      }
      if (!domainMatches(host, security.httpAllowDomains)) {
        throw new ToolExecutionError('DOMAIN_NOT_ALLOWED', `Domain "${host}" is not in security.httpAllowDomains.`);
      }

      const allowTestLoopback = Boolean(security.allowPrivateTestLoopback);
      if (net.isIP(host)) {
        if (isPrivateIp(host) && !(allowTestLoopback && (host === '127.0.0.1' || host === '::1'))) {
          throw new ToolExecutionError('PRIVATE_NETWORK_BLOCKED', 'Private or loopback IP targets are blocked.');
        }
      } else {
        const records = await dns.lookup(host, { all: true }).catch(() => []);
        if (records.length === 0) {
          throw new ToolExecutionError('DNS_RESOLUTION_FAILED', `Could not resolve hostname "${host}".`);
        }
        if (records.some((r) => isPrivateIp(r.address))) {
          throw new ToolExecutionError('PRIVATE_NETWORK_BLOCKED', 'Target resolved to a private or loopback IP.');
        }
      }

      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': 'WarToolsAI/0.1',
          ...(headers ?? {}),
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new ToolExecutionError('REDIRECT_ERROR', 'Redirect response missing Location header.');
        }
        currentUrl = new URL(location, currentUrl);
        continue;
      }

      if (response.status === 429) {
        throw new ToolExecutionError('RATE_LIMITED', 'Remote server answered 429 Too Many Requests.', true, true);
      }
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        throw new ToolExecutionError('UPSTREAM_UNAVAILABLE', `Remote server answered ${response.status}.`, true, true);
      }
      const contentType = response.headers.get('content-type') ?? 'text/plain';
      const maxBytes = Math.max(security.maxOutputChars * 4, 64000);
      const buffer = await response.arrayBuffer();
      const text = new TextDecoder('utf-8', { fatal: false }).decode(
        buffer.byteLength > maxBytes ? buffer.slice(0, maxBytes) : buffer,
      );

      return { statusCode: response.status, contentType, body: text, finalUrl: currentUrl.toString() };
    }
    throw new ToolExecutionError('TOO_MANY_REDIRECTS', 'Exceeded maximum allowed redirects.');
  } catch (err) {
    if (err instanceof ToolExecutionError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ToolExecutionError('TIMEOUT', `HTTP request exceeded ${timeoutMs}ms timeout.`, true, true);
    }
    throw new ToolExecutionError('HTTP_REQUEST_FAILED', err instanceof Error ? err.message : 'Network request failed.', true, true);
  } finally {
    clearTimeout(timer);
  }
}
