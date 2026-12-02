import React, { useEffect, useState } from 'react';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DocEntry {
  id: string;
  title: string;
  path: string;
  category: string;
}

export const DocsView: React.FC = () => {
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [activeDocId, setActiveDocId] = useState<string>('readme-en');
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/docs')
      .then((res) => res.json())
      .then((list: DocEntry[]) => setDocs(list))
      .catch(() => setDocs([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/docs/${activeDocId}`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load repository document.');
        return res.json();
      })
      .then((payload: { content: string }) => {
        if (!cancelled) {
          setContent(payload.content);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to fetch document.');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeDocId]);

  const categories = Array.from(new Set(docs.map((d) => d.category)));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <aside className="rounded-xl border border-[#27344d] bg-[#131a2b] p-3 lg:col-span-3">
        <div className="px-2 pb-2 text-xs font-semibold text-[#f5f7fb]">Repository Documents</div>
        <div className="space-y-4">
          {categories.map((cat) => (
            <div key={cat}>
              <div className="px-2 py-1 text-[11px] font-medium text-[#7486a0]">{cat}</div>
              <div className="space-y-0.5">
                {docs
                  .filter((d) => d.category === cat)
                  .map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setActiveDocId(doc.id)}
                      className={`w-full rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                        activeDocId === doc.id
                          ? 'bg-[#192236] text-[#70e9ca]'
                          : 'text-[#cbd5e1] hover:bg-[#192236]/50 hover:text-[#f5f7fb]'
                      }`}
                    >
                      {doc.path}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </aside>

      <article className="rounded-xl border border-[#27344d] bg-[#131a2b] p-6 sm:p-8 lg:col-span-9">
        {loading ? (
          <div className="space-y-3">
            <div className="h-7 w-1/3 animate-pulse rounded bg-[#192236]" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-[#192236]" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-[#192236]" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-[#dc2626]/40 bg-[#dc2626]/10 p-4 text-sm text-[#f87171]">
            {error}
          </div>
        ) : (
          <MarkdownRenderer content={content} onNavigateDoc={setActiveDocId} />
        )}
      </article>
    </div>
  );
};
