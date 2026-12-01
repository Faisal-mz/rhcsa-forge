// HighlightExplainer — global "Highlight-to-Explain" selection popover.
// Mount-and-forget: renders a fixed-position overlay UI with no children/wrapper.
// Zero visual clutter until the user highlights text anywhere in the app.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Loader2 } from 'lucide-react';
import { lookupGloss, glossTokenFallback } from '../data/glossary';
import type { GlossEntry } from '../data/glossary';
import { Btn3D } from './ui';
import RichText from './RichText';

export interface HighlightExplainerProps {
  /** optional OpenRouter settings for the AI deep-dive button */
  apiKey?: string;
  model?: string;
}

const MIN_LEN = 1;
const MAX_LEN = 160;
const VIEWPORT_MARGIN = 8;

const CATEGORY_CHIP: Record<GlossEntry['category'], { color: string; label: string }> = {
  command: { color: 'var(--color-duo-green)', label: 'command' },
  flag: { color: 'var(--color-duo-blue)', label: 'flag' },
  combo: { color: 'var(--color-duo-violet)', label: 'combo' },
  operator: { color: 'var(--color-duo-gold)', label: 'operator' },
  path: { color: '#ff5a52', label: 'path' },
  concept: { color: 'var(--color-duo-blue)', label: 'concept' },
};

interface SelInfo {
  text: string;
  rect: { top: number; left: number; right: number; bottom: number; width: number; height: number };
}

/** true if the event target lives inside the explainer's own overlay UI */
function isInsideUI(target: Node | null, refs: Array<React.MutableRefObject<HTMLElement | null>>): boolean {
  if (!target) return false;
  const el = target.nodeType === 3 ? target.parentElement : (target as Element | null);
  let cur: HTMLElement | null = el as HTMLElement | null;
  while (cur) {
    for (const r of refs) if (r.current && cur === r.current) return true;
    cur = cur.parentElement;
  }
  return false;
}

function readSelectionUIAware(uiRefs: Array<React.MutableRefObject<HTMLElement | null>>): SelInfo | null {
  try {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const raw = sel.toString();
    const text = raw.trim();
    if (text.length < MIN_LEN || text.length > MAX_LEN) return null;
    if (isInsideUI(sel.anchorNode, uiRefs) || isInsideUI(sel.focusNode, uiRefs)) return null;
    const range = sel.getRangeAt(0);
    const r = range.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return null;
    return {
      text,
      rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
    };
  } catch {
    return null;
  }
}

function clampPos(left: number, top: number, w: number, h: number): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return {
    left: Math.min(Math.max(left, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, vw - w - VIEWPORT_MARGIN)),
    top: Math.min(Math.max(top, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, vh - h - VIEWPORT_MARGIN)),
  };
}

export default function HighlightExplainer({ apiKey, model }: HighlightExplainerProps): JSX.Element {
  const [sel, setSel] = useState<SelInfo | null>(null);
  const [showPill, setShowPill] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [entry, setEntry] = useState<GlossEntry | null>(null);
  const [fallbackTerm, setFallbackTerm] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiError, setAiError] = useState('');
  const [pillPos, setPillPos] = useState({ left: 0, top: 0 });
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null);

  const pillRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const selRef = useRef<SelInfo | null>(null);
  const uiRefs = [pillRef, cardRef];

  /** Evaluate the current document selection (debounced via selectionchange). */
  const evaluateSelection = useCallback(() => {
    const info = readSelectionUIAware(uiRefs);
    if (info) {
      selRef.current = info;
      setSel(info);
      setCardOpen(false); // rule 5: new selection closes an open card
      setAiAnswer('');
      setAiError('');
      setShowPill(true);
    } else {
      // selection collapsed: hide the pill (card closes via click-outside/Escape)
      selRef.current = null;
      setSel(null);
      setShowPill(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Debounced selectionchange listener — cheap per spec (no polling). */
  useEffect(() => {
    const onSelectionChange = () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(evaluateSelection, 120);
    };
    const onMouseUp = () => {
      // re-show the pill after a scroll hid it, if the selection is still valid
      if (!showPill && !cardOpen) {
        const info = readSelectionUIAware(uiRefs);
        if (info) {
          selRef.current = info;
          setSel(info);
          setShowPill(true);
        }
      }
    };
    const onScroll = () => setShowPill(false); // pill only — spec rule 2
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCardOpen(false);
        setShowPill(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!cardOpen) return;
      if (isInsideUI(e.target as Node, uiRefs)) return;
      setCardOpen(false); // click outside closes the card
    };

    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('scroll', onScroll, true); // capture: any scrollable ancestor
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onClick);
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [evaluateSelection, cardOpen, showPill]);

  /** Clamp the pill into the viewport after mount (it measures its own size). */
  useLayoutEffect(() => {
    if (!showPill || !sel || !pillRef.current) return;
    const p = pillRef.current;
    const w = p.offsetWidth || 120;
    const h = p.offsetHeight || 40;
    // above-right of the selection end, clamped with 8px margins
    let left = sel.rect.right - w * 0.25;
    let top = sel.rect.top - h - VIEWPORT_MARGIN;
    if (top < VIEWPORT_MARGIN) top = sel.rect.bottom + VIEWPORT_MARGIN; // flip below
    const c = clampPos(left, top, w, h);
    setPillPos(c);
  }, [showPill, sel]);

  /** Clamp the card into the viewport once its content has rendered. */
  useLayoutEffect(() => {
    if (!cardOpen || !cardRef.current || !cardPos) return;
    const c = cardRef.current;
    const w = c.offsetWidth || 448;
    const h = c.offsetHeight || 300;
    const fixed = clampPos(cardPos.left, cardPos.top, w, h);
    if (fixed.left !== cardPos.left || fixed.top !== cardPos.top) setCardPos(fixed);
  }, [cardOpen, cardPos]);

  const openCard = useCallback(() => {
    const info = selRef.current ?? sel;
    if (!info) return;
    const hit = lookupGloss(info.text) ?? glossTokenFallback(info.text);
    setEntry(hit);
    setFallbackTerm(info.text.length > 48 ? info.text.slice(0, 45) + '…' : info.text);
    setAiAnswer('');
    setAiError('');
    setCardOpen(true);
    setShowPill(false);
    // anchor the card near where the pill is
    setCardPos({ left: pillPos.left, top: pillPos.top + 44 });
  }, [sel, pillPos]);

  const closeCard = useCallback(() => {
    setCardOpen(false);
    setAiLoading(false);
  }, []);

  async function runDeepDive() {
    const info = selRef.current ?? sel;
    if (!info || !apiKey || aiLoading) return;
    const term = entry?.term ?? info.text;
    setAiLoading(true);
    setAiError('');
    setAiAnswer('');
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://rhcsa-forge.local',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model ?? 'anthropic/claude-3.5-haiku',
          messages: [
            {
              role: 'system',
              content:
                'You are a patient Linux tutor for RHCSA beginners in RHEL 10. Explain the given term in plain English with a concrete example command and expected output. Keep it under 150 words.',
            },
            { role: 'user', content: `Explain: ${term} (context: ${info.text})` },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const content: string = data?.choices?.[0]?.message?.content ?? '(empty response)';
      setAiAnswer(String(content));
    } catch (e) {
      setAiError(`AI unavailable: ${(e as Error)?.message ?? 'request failed'}`);
    } finally {
      setAiLoading(false);
    }
  }

  const chip = entry ? CATEGORY_CHIP[entry.category] : null;

  return (
    <>
      {/* ── Pill: appears near the selection end ─────────────────────── */}
      <AnimatePresence>
        {showPill && sel && !cardOpen && (
          <motion.div
            ref={pillRef}
            initial={{ opacity: 0, scale: 0.85, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.14 } }}
            exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.1 } }}
            className="fixed z-[60] select-none"
            style={{ left: pillPos.left, top: pillPos.top }}
            onMouseDown={(e) => e.preventDefault() /* keep the text selection alive */}
          >
            <button
              onClick={openCard}
              className="flex items-center gap-1 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold shadow-lg transition-transform hover:scale-[1.05] active:scale-95"
              style={{
                background: 'var(--surface-elevated)',
                borderColor: 'var(--stroke)',
                color: 'var(--text-hi)',
                fontFamily: 'var(--font-display)',
              }}
            >
              ✨ Explain
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Card: glossary deep-dive ─────────────────────────────────── */}
      <AnimatePresence>
        {cardOpen && (
          <motion.div
            ref={cardRef}
            initial={{ opacity: 0, scale: 0.94, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: 'easeOut' } }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.1 } }}
            className="fixed z-[70] rounded-2xl border-2 border-stroke bg-surface-raised p-4 shadow-2xl"
            style={{
              background: 'var(--surface-elevated)',
              borderColor: 'var(--stroke)',
              color: 'var(--text-hi)',
              maxWidth: 'min(28rem, calc(100vw - 24px))',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={closeCard}
              aria-label="Close explainer"
              className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-mid)] transition-colors hover:bg-[var(--stroke)] hover:text-[var(--text-hi)]"
            >
              <X size={15} />
            </button>

            {/* header: term + category chip */}
            <div className="mb-2 flex flex-wrap items-center gap-2 pr-8">
              <span className="font-mono text-base font-bold" style={{ fontFamily: 'var(--font-mono)' }}>
                {entry?.term ?? fallbackTerm}
              </span>
              {chip && (
                <span
                  className="pill"
                  style={{ color: chip.color, borderColor: chip.color, fontSize: '0.62rem', padding: '0.05rem 0.5rem' }}
                >
                  {chip.label}
                </span>
              )}
            </div>

            {/* plain-English summary (may contain `code` spans) */}
            {entry ? (
              <p className="text-sm leading-relaxed text-text-hi" style={{ color: 'var(--text-hi)' }}>
                <RichText text={entry.summary} />
              </p>
            ) : (
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-mid)' }}>
                No glossary match for '<span className="font-mono font-bold">{fallbackTerm}</span>'
                <br />
                <span className="text-[13px]" style={{ color: 'var(--text-low)' }}>
                  <RichText text="Try highlighting a command like `cat` or an operator like `2>`" />
                </span>
              </p>
            )}

            {/* syntax line */}
            {entry?.syntax && (
              <div className="mt-2.5">
                <div className="text-[10px] font-black uppercase tracking-widest" style={{ color: 'var(--text-low)' }}>
                  Syntax
                </div>
                <code
                  className="mt-0.5 block rounded-md px-2 py-1 text-[12.5px]"
                  style={{ background: 'var(--code-bg)', border: '1px solid var(--stroke)', fontFamily: 'var(--font-mono)', color: 'var(--text-hi)' }}
                >
                  {entry.syntax}
                </code>
              </div>
            )}

            {/* example command */}
            {entry?.example && (
              <div className="mt-2.5 rounded-lg border p-2.5" style={{ background: 'var(--code-bg)', borderColor: '#22323b' }}>
                <div className="text-[10px] font-black uppercase tracking-widest" style={{ color: '#718d9b' }}>
                  Example
                </div>
                <div
                  className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed"
                  style={{ fontFamily: 'var(--font-mono)', color: '#c9e3ee' }}
                >
                  {entry.example}
                </div>
              </div>
            )}

            {/* example output */}
            {entry?.exampleOutput && (
              <div className="mt-2 rounded-lg border p-2.5 opacity-80" style={{ background: 'var(--code-bg)', borderColor: '#22323b' }}>
                <div className="text-[10px] font-black uppercase tracking-widest" style={{ color: '#718d9b' }}>
                  Output
                </div>
                <div
                  className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed"
                  style={{ fontFamily: 'var(--font-mono)', color: '#8fa8b5' }}
                >
                  {entry.exampleOutput}
                </div>
              </div>
            )}

            {/* AI deep-dive (BYOK) */}
            {apiKey && (
              <div className="mt-3 border-t-2 pt-3" style={{ borderColor: 'var(--stroke)' }}>
                <Btn3D variant="blue" size="sm" onClick={runDeepDive} disabled={aiLoading}>
                  {aiLoading ? (
                    <span className="flex items-center gap-1.5">
                      <Loader2 size={13} className="animate-spin" /> Thinking…
                    </span>
                  ) : (
                    'Deep-dive with AI'
                  )}
                </Btn3D>
                {aiError && (
                  <div className="mt-1.5 text-[12px]" style={{ color: '#e5a400' }}>
                    {aiError}
                  </div>
                )}
                {aiAnswer && (
                  <div className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-hi)' }}>
                    {aiAnswer.includes('`') ? (
                      <RichText text={aiAnswer} />
                    ) : (
                      <p className="whitespace-pre-wrap">{aiAnswer}</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
