import { useEffect, useState } from 'react';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DocEntry {
  id: string;
  title: string;
  file: string;
}

export function DocsView() {
  const [docId, setDocId] = useState('readme');
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/docs?id=${encodeURIComponent(docId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setDocs(data.list ?? []);
        setContent(data.content ?? '');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [docId]);

  return (
    <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <aside className="lg:col-span-3 space-y-1 rounded-xl border border-slate-800 bg-slate-900/50 p-3 h-fit">
        {docs.map((doc) => (
          <button
            key={doc.id}
            type="button"
            onClick={() => setDocId(doc.id)}
            className={`w-full text-left rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              docId === doc.id ? 'bg-slate-800 text-amber-400' : 'text-slate-300 hover:bg-slate-800/60'
            }`}
          >
            <div>{doc.title}</div>
            <div className="font-mono text-[11px] text-slate-500">{doc.file}</div>
          </button>
        ))}
      </aside>

      <div className="lg:col-span-9 rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        {loading ? <p className="text-sm text-slate-400">Loading documentation...</p> : <MarkdownRenderer content={content} />}
      </div>
    </section>
  );
}
