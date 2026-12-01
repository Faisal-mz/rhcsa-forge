// ============================================================
// SlideViewer — Duolingo-grade slide deck with an interactive
// command-anatomy explorer and a tap-to-build micro-check.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import type { Slide, SlideBlock, SyntaxSeg } from '../types';
import { Btn3D, Callout, ROLE_STYLE } from './ui';
import RichText from './RichText';
import { lookupGloss, glossTokenFallback, type GlossEntry } from '../data/glossary';
import { sfxClick, sfxChime, sfxBuzz } from '../utils/sound';

interface Tile { id: string; word: string; }

const DEFAULT_HINT = 'Click any colored token to learn what it does.';
const DUO_GREEN = '#58cc02';
const DUO_CORAL = '#ff4b4b';
const DUO_BLUE = '#1cb0f6';
const DUO_GOLD = '#ffc800';
const DUO_VIOLET = '#ce82ff';

/* ---------- block renderers ---------- */

function CodeBlock({ code }: { code: string }) {
  return (
    <pre className="in-code p-3 my-4 text-[13px] leading-relaxed text-[#58cc02] whitespace-pre overflow-x-auto">
      {code}
    </pre>
  );
}

function TableBlock({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="my-4 overflow-x-auto rounded-xl border-2 border-stroke">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="bg-surface-raised">
            {headers.map((h, i) => (
              <th key={i} className="text-left text-text-low uppercase text-[12px] tracking-wide font-black px-3 py-2 border-b-2 border-stroke">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-stroke last:border-b-0">
              {r.map((c, j) => (
                <td key={j} className={`px-3 py-2 font-mono text-[13px] ${j === 0 ? 'text-text-hi font-bold' : 'text-text-mid'}`}>
                  <RichText text={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- glossary-backed token explainer ---------- */

/** Category chip color (duo palette) for a glossary hit. */
const CAT_STYLE: Record<string, { color: string; label: string }> = {
  command: { color: DUO_GREEN, label: 'COMMAND' },
  flag: { color: DUO_BLUE, label: 'FLAG' },
  combo: { color: DUO_VIOLET, label: 'COMBO' },
  operator: { color: DUO_CORAL, label: 'OPERATOR' },
  path: { color: DUO_GOLD, label: 'PATH' },
  concept: { color: DUO_GOLD, label: 'CONCEPT' },
};

/**
 * Context-aware glossary lookup for a clicked anatomy token.
 * Candidates, in order:
 *   a) `<cmd> <flag>` combo key (e.g. 'man -k', 'usermod -aG') when the token is a flag
 *   b) the token itself (command word / operator symbol / flag; args use fuzzy fallback)
 *   c) the full reconstructed command via fuzzy fallback
 */
function lookupAnatomyToken(segments: SyntaxSeg[], seg: SyntaxSeg): GlossEntry | null {
  if (!['cmd', 'flag', 'arg', 'op'].includes(seg.role)) return null; // plain/comment keep the generic role explainer
  const token = seg.text.trim();
  if (!token) return null;

  // a) flag-in-context combo: "<cmd> <flag>"
  if (seg.role === 'flag') {
    const cmd = segments.find(s => s.role === 'cmd')?.text?.trim().toLowerCase() ?? '';
    if (cmd) {
      const combo = lookupGloss(`${cmd} ${token}`);
      if (combo) return combo;
    }
  }

  // b) the token itself
  const direct = seg.role === 'arg' ? glossTokenFallback(token) : lookupGloss(token);
  if (direct) return direct;

  // c) the whole command as a last resort
  return glossTokenFallback(segments.map(s => s.text).join(' ').trim());
}

/** Interactive command anatomy: clickable colored tokens + live explainer strip. */
function Anatomy({ segments }: { segments: SyntaxSeg[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  useEffect(() => { setHovered(null); setPinned(null); }, [segments]);

  const active = pinned ?? hovered;
  const activeSeg = active !== null ? segments[active] : null;
  const rs = activeSeg ? (ROLE_STYLE[activeSeg.role] ?? ROLE_STYLE.plain) : null;
  const fullCmd = useMemo(() => segments.map(s => s.text).join(' ').trim(), [segments]);
  const hit = useMemo(
    () => (activeSeg ? lookupAnatomyToken(segments, activeSeg) : null),
    [segments, activeSeg],
  );
  const cat = hit ? (CAT_STYLE[hit.category] ?? CAT_STYLE.concept) : null;

  return (
    <div className="my-4">
      <div
        className="rounded-xl border-2 border-stroke bg-code-bg p-3 flex flex-wrap gap-1.5 items-center"
        onMouseLeave={() => setHovered(null)}
      >
        {segments.map((s, i) => {
          const st = ROLE_STYLE[s.role] ?? ROLE_STYLE.plain;
          const isActive = active === i;
          return (
            <button
              key={i}
              type="button"
              onClick={() => { sfxClick(); setPinned(pinned === i ? null : i); }}
              onMouseEnter={() => setHovered(i)}
              className="rounded-lg px-2 py-1 font-mono text-[13px] cursor-pointer transition-transform duration-100 hover:scale-105 active:scale-95"
              style={{ background: st.bg, color: st.text, border: `2px solid ${isActive ? st.text : 'transparent'}` }}
            >
              {s.text}
            </button>
          );
        })}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={active ?? 'default'}
          initial={{ opacity: 0.6, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15 }}
          className="mt-2 rounded-xl border-2 border-stroke bg-surface-raised p-3"
        >
          {rs && activeSeg ? (
            hit && cat ? (
              /* ---- glossary HIT: real explanation for this exact token in context ---- */
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-black text-[14px] text-text-hi">
                    <RichText text={hit.term} />
                  </span>
                  <span
                    className="shrink-0 text-[10px] font-black tracking-widest rounded-md px-1.5 py-0.5"
                    style={{ color: cat.color, border: `1px solid ${cat.color}` }}
                  >
                    {cat.label}
                  </span>
                  <span className="text-[11px] font-bold text-text-low truncate">
                    <RichText text={`${activeSeg.text} in ${fullCmd}`} />
                  </span>
                </div>
                <span className="block text-[13px] leading-snug text-text-mid font-bold mt-1">
                  <RichText text={hit.summary} />
                </span>
                {(hit.example || hit.exampleOutput) && (
                  <pre className="term-surface m-0 mt-2 px-3 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap max-h-44 overflow-y-auto">
                    {hit.example && (
                      <span style={{ color: '#7ee787' }}>
                        {'$ '}
                        <RichText text={hit.example} />
                      </span>
                    )}
                    {hit.exampleOutput && (
                      <span style={{ color: '#9ec6d6' }}>
                        {hit.example ? '\n' : ''}
                        <RichText text={hit.exampleOutput} />
                      </span>
                    )}
                  </pre>
                )}
              </div>
            ) : (
              /* ---- MISS: generic role explainer, phrased with the actual token ---- */
              <div className="flex items-start gap-2.5">
                <span className="shrink-0 text-[12px] font-black tracking-widest rounded-md px-1.5 py-0.5 mt-0.5"
                  style={{ color: rs.text, background: rs.bg, border: `1px solid ${rs.text}` }}>
                  {rs.label}
                </span>
                <span className="text-[13px] leading-snug font-bold">
                  <span className="text-text-hi"><RichText text={`${activeSeg.text} in ${fullCmd}`} /></span>
                  <span className="text-text-mid"> — {rs.hint}</span>
                </span>
              </div>
            )
          ) : (
            <span className="text-[13px] leading-snug text-text-low font-bold">{DEFAULT_HINT}</span>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Block({ b }: { b: SlideBlock }) {
  switch (b.kind) {
    case 'title':
      return <h3 className="text-2xl font-black text-text-hi mt-5 mb-1 first:mt-0">{b.text}</h3>;
    case 'text':
      return (
        <p className="text-[15px] leading-relaxed text-text-mid my-2">
          <RichText text={b.text} />
        </p>
      );
    case 'code':
      return <CodeBlock code={b.code} />;
    case 'syntax':
      return <Anatomy segments={b.segments} />;
    case 'callout':
      return <Callout variant={b.variant} text={b.text} />;
    case 'table':
      return <TableBlock headers={b.headers} rows={b.rows} />;
    default:
      return null;
  }
}

/* ---------- main viewer ---------- */

export default function SlideViewer({ slides, onComplete, done }: { slides: Slide[]; onComplete: () => void; done?: boolean }) {
  const [idx, setIdx] = useState(0);
  const lastIdx = Math.max(slides.length - 1, 0);
  const safeIdx = Math.min(idx, lastIdx);
  const onLast = safeIdx === lastIdx && slides.length > 0;

  // arrow-key navigation
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setIdx(i => Math.min(i + 1, slides.length - 1));
      else if (e.key === 'ArrowLeft') setIdx(i => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [slides.length]);

  // ---- micro-check data: first `syntax` block of the LAST slide ----
  const checkTiles = useMemo<Tile[]>(() => {
    const last = slides[slides.length - 1];
    if (!last) return [];
    const syn = last.blocks.find((b): b is Extract<SlideBlock, { kind: 'syntax' }> => b.kind === 'syntax');
    if (!syn) return [];
    const words: Tile[] = [];
    for (const seg of syn.segments) {
      if (seg.role === 'comment') continue;
      for (const w of seg.text.split(/\s+/)) {
        if (!w) continue;
        if (words.length >= 7) return words;
        words.push({ id: `${words.length}-${w}`, word: w });
      }
      if (words.length >= 7) break;
    }
    return words;
  }, [slides]);
  const hasCheck = checkTiles.length >= 2;

  // stable scramble: index-based rotation (no Math.random per render)
  const scrambled = useMemo<Tile[]>(() => {
    const n = checkTiles.length;
    if (n < 2) return [...checkTiles];
    const step = n % 2 === 0 ? 2 : 3;
    let out = checkTiles.map((_, i) => checkTiles[(i + step) % n]);
    let guard = 0;
    while (out.every((t, i) => t.id === checkTiles[i].id) && guard < n) {
      out = out.map((_, i) => out[(i + 1) % n]);
      guard++;
    }
    return out;
  }, [checkTiles]);

  // ---- micro-check state (reset when the slide changes) ----
  const [answer, setAnswer] = useState<Tile[]>([]);
  const [result, setResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [shake, setShake] = useState(false);
  useEffect(() => { setAnswer([]); setResult('idle'); setShake(false); }, [idx]);

  const bank = scrambled.filter(t => !answer.some(a => a.id === t.id));

  const tapBank = (t: Tile) => { sfxClick(); setAnswer(a => [...a, t]); };
  const tapAnswer = (t: Tile) => { if (result !== 'correct') { sfxClick(); setAnswer(a => a.filter(x => x.id !== t.id)); } };

  const runCheck = () => {
    const target = checkTiles.map(t => t.word).join(' ');
    const got = answer.map(t => t.word).join(' ');
    if (got === target) { setResult('correct'); sfxChime(); }
    else {
      setResult('wrong'); sfxBuzz();
      setShake(true);
      window.setTimeout(() => setShake(false), 500);
    }
  };

  const finishUnlocked = done || !hasCheck || result === 'correct';
  const slide = slides[safeIdx];

  if (slides.length === 0 || !slide) {
    return (
      <div className="flex flex-col h-full items-center justify-center">
        <p className="text-text-low font-bold text-sm">No slides for this module.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* scrollable slide area */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4">
        <div className="flex justify-center mb-3">
          <span className="pill font-mono">Slide {safeIdx + 1} of {slides.length}</span>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={safeIdx}
            initial={{ opacity: 0.6, x: 36 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -36 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="card3d max-w-3xl mx-auto w-full p-6"
          >
            <h2 className="text-2xl md:text-[28px] leading-tight font-black text-text-hi mb-2">{slide.title}</h2>
            {slide.blocks.map((b, i) => <Block key={i} b={b} />)}

            {/* ---- built-in micro-check (last slide only) ---- */}
            {onLast && hasCheck && (
              <div className="mt-6 pt-5 border-t-2 border-stroke">
                <div className="flex items-center gap-2 mb-3 flex-wrap">
                  <span className="pill" style={{ color: DUO_GREEN, borderColor: 'rgba(88,204,2,0.45)' }}>
                    <Sparkles size={12} /> QUICK WARM-UP
                  </span>
                  <span className="text-xs text-text-low font-bold">Rebuild the command — tap tiles in the right order</span>
                </div>

                {/* answer row */}
                <div
                  className="min-h-[52px] rounded-xl border-2 border-dashed bg-surface-raised p-2 mb-3 flex flex-wrap gap-1.5 items-center"
                  style={{ borderColor: shake ? DUO_CORAL : 'var(--stroke-strong)' }}
                >
                  <div className={`w-full min-h-[36px] rounded-lg flex flex-wrap gap-1.5 items-center ${shake ? 'wiggle' : ''}`}>
                    {answer.length === 0 && (
                      <span className="text-xs text-text-low font-bold px-2">Tap tiles below to build the command…</span>
                    )}
                    {answer.map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => tapAnswer(t)}
                        disabled={result === 'correct'}
                        className="rounded-lg px-2.5 py-1.5 font-mono text-[13px] font-bold cursor-pointer transition-transform hover:scale-105 active:scale-95 disabled:cursor-default disabled:hover:scale-100"
                        style={{ background: 'var(--surface-elevated)', color: 'var(--text-hi)', border: '2px solid var(--stroke-strong)' }}
                      >
                        {t.word}
                      </button>
                    ))}
                  </div>
                </div>

                {/* word bank */}
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {bank.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => tapBank(t)}
                      disabled={result === 'correct'}
                      className="rounded-lg px-2.5 py-1.5 font-mono text-[13px] font-bold cursor-pointer transition-transform hover:scale-105 active:scale-95 disabled:cursor-default disabled:opacity-60"
                      style={{ background: 'var(--surface-elevated)', color: 'var(--text-hi)', border: '2px solid var(--stroke)', boxShadow: '0 2px 0 0 var(--stroke-strong)' }}
                    >
                      {t.word}
                    </button>
                  ))}
                  {bank.length === 0 && result !== 'correct' && (
                    <span className="text-xs text-text-low font-bold px-2 py-1.5">All tiles placed — hit CHECK!</span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <Btn3D
                    variant="green"
                    size="sm"
                    disabled={result === 'correct' || answer.length === 0}
                    onClick={runCheck}
                  >
                    CHECK
                  </Btn3D>
                </div>

                <AnimatePresence>
                  {result === 'correct' && (
                    <motion.div
                      initial={{ opacity: 0.6, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="mt-3 rounded-xl border-2 p-3"
                      style={{ background: 'rgba(88,204,2,0.12)', borderColor: DUO_GREEN }}
                    >
                      <span className="text-sm font-black" style={{ color: DUO_GREEN }}>✓ Perfect — command rebuilt!</span>
                    </motion.div>
                  )}
                  {result === 'wrong' && (
                    <motion.div
                      initial={{ opacity: 0.6, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="mt-3 rounded-xl border-2 p-3"
                      style={{ background: 'rgba(255,75,75,0.12)', borderColor: DUO_CORAL }}
                    >
                      <span className="text-sm font-black" style={{ color: DUO_CORAL }}>Not quite — check the colors above!</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* bottom bar */}
      <div className="flex items-center justify-between gap-3 pt-3 px-1">
        <Btn3D
          variant="slate"
          size="sm"
          disabled={safeIdx === 0}
          onClick={() => { sfxClick(); setIdx(safeIdx - 1); }}
        >
          <ChevronLeft size={14} /> Prev
        </Btn3D>

        <div className="flex items-center gap-1.5">
          {slides.map((_, i) => (
            <span
              key={i}
              className="rounded-full transition-all duration-200"
              style={{
                width: i === safeIdx ? 18 : 8,
                height: 8,
                background: i === safeIdx ? DUO_GREEN : i < safeIdx ? 'rgba(88,204,2,0.4)' : 'var(--stroke-strong)',
              }}
            />
          ))}
        </div>

        {onLast ? (
          done ? (
            <Btn3D variant="slate" size="sm" disabled>Slides Complete ✓</Btn3D>
          ) : (
            <Btn3D
              variant="green"
              size="sm"
              disabled={!finishUnlocked}
              onClick={() => { sfxClick(); onComplete(); }}
            >
              MARK SLIDES COMPLETE
            </Btn3D>
          )
        ) : (
          <Btn3D variant="green" size="sm" onClick={() => { sfxClick(); setIdx(safeIdx + 1); }}>
            Next <ChevronRight size={14} />
          </Btn3D>
        )}
      </div>
    </div>
  );
}
