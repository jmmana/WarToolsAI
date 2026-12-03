import { htmlToMarkdown, stripHtmlTags } from '../lib/html.js';
import { safeFetchText } from '../lib/net.js';
import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const webHandlers: ToolHandlerMap = {
  'web.fetch_markdown': async ({ input, security }) => {
    const maxChars = Math.min(Number(input.maxChars ?? security.maxOutputChars ?? 16000), 32000);
    const includeLinks = input.includeLinks !== false;
    const res = await safeFetchText(String(input.url ?? ''), security);
    const { title, markdown } = htmlToMarkdown(res.body, includeLinks);
    const truncated = markdown.length > maxChars;
    const out = truncated ? markdown.slice(0, maxChars) : markdown;
    return { url: res.finalUrl, title, markdown: out, truncated, charCount: out.length };
  },
  'web.fetch_json': async ({ input, security }) => {
    const res = await safeFetchText(String(input.url ?? ''), security, input.headers, input.timeoutMs);
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.body);
    } catch {
      throw new ToolExecutionError('INVALID_JSON_RESPONSE', 'Remote endpoint did not return valid JSON.');
    }
    return { statusCode: res.statusCode, data: parsed, contentType: res.contentType };
  },
  'web.extract_links': async ({ input, security }) => {
    const sameDomainOnly = Boolean(input.sameDomainOnly);
    const filterPattern = typeof input.filterPattern === 'string' ? input.filterPattern : '';
    const res = await safeFetchText(String(input.url ?? ''), security);
    const baseHost = new URL(res.finalUrl).hostname;
    const regex = /<a[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const links: Array<{ text: string; href: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(res.body)) !== null && links.length < 100) {
      try {
        const resolved = new URL(m[1], res.finalUrl);
        if (sameDomainOnly && resolved.hostname !== baseHost) continue;
        const text = stripHtmlTags(m[2]);
        const href = resolved.toString();
        if (filterPattern && !href.includes(filterPattern) && !text.includes(filterPattern)) continue;
        links.push({ text: text || href, href });
      } catch {
        // skip invalid url
      }
    }
    return { baseUrl: res.finalUrl, links, count: links.length };
  },
  'web.extract_metadata': async ({ input, security }) => {
    const res = await safeFetchText(String(input.url ?? ''), security);
    const html = res.body;
    const getMeta = (attr: string) => {
      const m = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${attr}["'][^>]+content=["']([^"']*)["']`, 'i'));
      return m ? m[1] : null;
    };
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const langMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
    return {
      title: titleMatch ? stripHtmlTags(titleMatch[1]) : '',
      description: getMeta('description') ?? getMeta('og:description') ?? '',
      author: getMeta('author'),
      publishedAt: getMeta('article:published_time'),
      language: langMatch ? langMatch[1] : null,
    };
  },
};
