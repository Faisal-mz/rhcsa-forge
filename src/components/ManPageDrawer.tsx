import { useState } from 'react';
import { X, BookOpen, Search } from 'lucide-react';
import { MAN_PAGES } from '../data/manPages';

export default function ManPageDrawer({ initialCmd, onClose }: { initialCmd?: string; onClose: () => void }) {
  const [sel, setSel] = useState<string>(initialCmd && MAN_PAGES[initialCmd] ? initialCmd : 'nmcli');
  const [q, setQ] = useState('');
  const names = Object.keys(MAN_PAGES).filter(n => n.includes(q.toLowerCase()));
  const page = MAN_PAGES[sel];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4" style={{ background: 'var(--overlay)' }} onClick={onClose}>
      <div className="card3d w-full max-w-4xl h-[80vh] flex overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="w-52 sm:w-56 border-r-2 border-stroke flex flex-col shrink-0">
          <div className="p-3 border-b-2 border-stroke flex items-center gap-2">
            <BookOpen size={15} style={{ color: 'var(--color-crimson-bright)' }} />
            <span className="text-sm font-black text-text-hi">man pages</span>
          </div>
          <div className="p-2">
            <div className="flex items-center gap-1.5 in-code px-2 py-1.5">
              <Search size={12} className="text-text-low" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="search…" className="bg-transparent text-xs outline-none flex-1 text-text-hi" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {names.map(n => (
              <button key={n} onClick={() => setSel(n)}
                className={`w-full text-left px-3 py-1.5 font-mono text-xs ${n === sel ? 'bg-surface-hover text-text-hi font-bold' : 'text-text-mid hover:bg-surface-hover/60'}`}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex items-center justify-between px-4 py-2 border-b-2 border-stroke">
            <span className="font-mono text-sm text-text-mid">{sel.toUpperCase()}(1)</span>
            <button onClick={onClose} className="p-1 rounded text-text-low hover:text-text-hi"><X size={16} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 font-mono text-sm term-surface rounded-none border-0">
            {page.synopsis.map((s, i) => <div key={i} className="text-[#58cc02] mb-1">{s}</div>)}
            {page.body.map((s, i) => (
              <div key={i} className="mt-4">
                <div className="text-[#1cb0f6] font-bold">{s.heading}</div>
                {s.lines.map((l, j) => <div key={j} className="text-[#c9e3ee]/80 pl-3">{l}</div>)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
