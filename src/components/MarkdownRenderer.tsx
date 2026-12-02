import React from 'react';

interface MarkdownRendererProps {
  content: string;
  onNavigateDoc?: (docId: string) => void;
}

function renderInline(text: string, onNavigateDoc?: (docId: string) => void): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={keyIdx++} className="font-semibold text-[#f5f7fb]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className="rounded bg-[#192236] px-1.5 py-0.5 font-mono text-[13px] text-[#70e9ca]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const href = linkMatch[2];
        const docMap: Record<string, string> = {
          'README.md': 'readme-en',
          'README.es.md': 'readme-es',
          'WarToolsAI.md': 'spec',
          '../WarToolsAI.md': 'spec',
          'docs/architecture.md': 'architecture',
          'architecture.md': 'architecture',
          'docs/presets.md': 'presets',
          'presets.md': 'presets',
          'docs/roadmap.md': 'roadmap',
          'roadmap.md': 'roadmap',
          'docs/security-model.md': 'security',
          'security-model.md': 'security',
          'CONTRIBUTING.md': 'contributing',
          'SECURITY.md': 'security-policy',
          '../SECURITY.md': 'security-policy',
          LICENSE: 'license',
          'IMPLEMENTATION_HANDOFF.md': 'handoff',
        };
        const cleanHref = href.split('#')[0];
        if (onNavigateDoc && cleanHref in docMap) {
          tokens.push(
            <button
              key={keyIdx++}
              type="button"
              onClick={() => onNavigateDoc(docMap[cleanHref])}
              className="text-[#70e9ca] underline decoration-[#70e9ca]/40 underline-offset-4 hover:decoration-[#70e9ca]"
            >
              {label}
            </button>,
          );
        } else {
          tokens.push(
            <a
              key={keyIdx++}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[#70e9ca] underline decoration-[#70e9ca]/40 underline-offset-4 hover:decoration-[#70e9ca]"
            >
              {label}
            </a>,
          );
        }
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

function ArchitectureDiagram() {
  const nodes = [
    { id: 'A', label: 'CLI, Environment, Config, SDK', x: 30, y: 24, w: 230 },
    { id: 'C', label: '50-Tool Catalog Metadata', x: 320, y: 24, w: 220 },
    { id: 'B', label: 'Activation Policy (Default-Off)', x: 165, y: 110, w: 250 },
    { id: 'D', label: 'Active Tool Registry', x: 185, y: 196, w: 210 },
    { id: 'E', label: 'SDK Interface', x: 75, y: 282, w: 180 },
    { id: 'F', label: 'MCP Transport', x: 325, y: 282, w: 180 },
    { id: 'G', label: 'Validation & Lazy Dispatch', x: 165, y: 368, w: 250 },
    { id: 'H', label: 'Handler & Standard Envelope', x: 155, y: 454, w: 270 },
  ];

  return (
    <div className="my-6 overflow-x-auto rounded-lg border border-[#27344d] bg-[#131a2b] p-5">
      <svg viewBox="0 0 580 520" className="mx-auto w-full max-w-xl" role="img" aria-label="WarToolsAI Runtime Architecture">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#70e9ca" />
          </marker>
        </defs>
        <g stroke="#52617a" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)">
          <path d="M 145 64 L 245 108" />
          <path d="M 430 64 L 335 108" />
          <path d="M 290 150 L 290 194" />
          <path d="M 250 236 L 165 280" />
          <path d="M 330 236 L 415 280" />
          <path d="M 165 322 L 250 366" />
          <path d="M 415 322 L 330 366" />
          <path d="M 290 408 L 290 452" />
        </g>
        {nodes.map((n) => (
          <g key={n.id}>
            <rect
              x={n.x}
              y={n.y}
              width={n.w}
              height="40"
              rx="6"
              fill={n.id === 'B' || n.id === 'H' ? '#101d29' : '#192236'}
              stroke={n.id === 'B' || n.id === 'H' ? '#70e9ca' : '#334463'}
              strokeWidth="1.25"
            />
            <text
              x={n.x + n.w / 2}
              y={n.y + 24}
              textAnchor="middle"
              fill="#f5f7fb"
              fontSize="12"
              fontFamily="JetBrains Mono, monospace"
            >
              {n.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, onNavigateDoc }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip raw HTML badge blocks, breaks, or centering wrappers in README
    if (
      line.trim() === '<div align="center">' ||
      line.trim() === '</div>' ||
      /^<br\s*\/?>$/i.test(line.trim())
    ) {
      i++;
      continue;
    }
    if (line.trim().startsWith('<img ') && line.includes('wartoolsai-banner.svg')) {
      blocks.push(
        <div key={i} className="my-4 overflow-hidden rounded-lg border border-[#27344d]">
          <img
            src="/repo-assets/wartoolsai-banner.svg"
            alt="WarToolsAI by WarlockCode"
            className="w-full"
            referrerPolicy="no-referrer"
          />
        </div>,
      );
      i++;
      continue;
    }
    if (line.trim().startsWith('[![') || line.trim().startsWith('[![')) {
      i++;
      continue;
    }

    // Code fence
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      if (lang === 'mermaid') {
        blocks.push(<ArchitectureDiagram key={`mermaid-${i}`} />);
      } else {
        blocks.push(
          <div key={`code-${i}`} className="my-4 overflow-hidden rounded-lg border border-[#27344d] bg-[#0b101b]">
            {lang && (
              <div className="border-b border-[#27344d] px-4 py-1.5 font-mono text-xs text-[#7486a0]">
                {lang}
              </div>
            )}
            <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-[#dbe4f0]">
              <code>{codeLines.join('\n')}</code>
            </pre>
          </div>,
        );
      }
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${i}`} className="my-8 border-[#27344d]" />);
      i++;
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const title = hMatch[2];
      if (level === 1) {
        blocks.push(
          <h1 key={`h-${i}`} className="mt-2 mb-4 text-2xl font-bold tracking-tight text-[#f5f7fb] sm:text-3xl">
            {renderInline(title, onNavigateDoc)}
          </h1>,
        );
      } else if (level === 2) {
        blocks.push(
          <h2 key={`h-${i}`} className="mt-8 mb-3 border-b border-[#27344d] pb-2 text-xl font-semibold text-[#f5f7fb]">
            {renderInline(title, onNavigateDoc)}
          </h2>,
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={`h-${i}`} className="mt-6 mb-2 text-base font-semibold text-[#f5f7fb]">
            {renderInline(title, onNavigateDoc)}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={`h-${i}`} className="mt-5 mb-1.5 font-mono text-sm font-semibold text-[#70e9ca]">
            {renderInline(title, onNavigateDoc)}
          </h4>,
        );
      }
      i++;
      continue;
    }

    // Markdown Table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
      const parseRow = (r: string) =>
        r
          .trim()
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-5 overflow-x-auto rounded-lg border border-[#27344d]">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[#192236] text-xs font-semibold text-[#a6b6cb]">
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className="border-b border-[#27344d] px-4 py-2.5">
                    {renderInline(h, onNavigateDoc)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27344d] bg-[#131a2b]">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-[#192236]/50">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-4 py-2.5 text-[#dbe4f0]">
                      {renderInline(cell, onNavigateDoc)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      const cleaned = quoteLines.filter((q) => !q.startsWith('[!NOTE]')).join(' ');
      blocks.push(
        <div
          key={`q-${i}`}
          className="my-4 rounded-lg border border-[#27344d] bg-[#131a2b] px-4 py-3 text-sm leading-relaxed text-[#a6b6cb]"
        >
          {renderInline(cleaned, onNavigateDoc)}
        </div>,
      );
      continue;
    }

    // Lists (bullet or ordered)
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const isOrdered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]))) {
        items.push(lines[i].replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
        i++;
      }
      const ListTag = isOrdered ? 'ol' : 'ul';
      blocks.push(
        <ListTag
          key={`list-${i}`}
          className={`my-3 space-y-1.5 pl-5 text-sm leading-relaxed text-[#cbd5e1] ${
            isOrdered ? 'list-decimal' : 'list-disc'
          }`}
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, onNavigateDoc)}</li>
          ))}
        </ListTag>,
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !lines[i].trim().startsWith('>') &&
      !lines[i].trim().startsWith('<div') &&
      !lines[i].trim().startsWith('</div') &&
      !/^---+$/.test(lines[i].trim()) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-3 text-[15px] leading-relaxed text-[#cbd5e1]">
        {renderInline(paraLines.join(' '), onNavigateDoc)}
      </p>,
    );
  }

  return <div className="max-w-4xl">{blocks}</div>;
};
