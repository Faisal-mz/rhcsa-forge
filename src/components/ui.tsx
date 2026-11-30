// Shared Duolingo-style UI primitives — every redesigned component uses these.
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

export type BtnVariant = 'green' | 'blue' | 'gold' | 'coral' | 'violet' | 'crimson' | 'slate';
export type BtnSize = 'sm' | 'md' | 'lg';

export function Btn3D({ variant = 'green', size = 'md', className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: BtnSize }) {
  return (
    <button {...rest} className={`btn3d btn-${variant} btn-${size} ${className}`}>
      {children}
    </button>
  );
}

export function Card3D({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={`card3d ${className}`}>
      {children}
    </div>
  );
}

/** Chunky glossy rounded progress bar. value: 0-100 */
export function ChunkyProgress({ value, color = 'var(--color-duo-green)', className = '' }: { value: number; color?: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={`relative h-4 w-full rounded-full border-2 ${className}`}
      style={{ borderColor: 'var(--stroke)', background: 'var(--surface)' }}>
      <div
        className="gloss relative h-full rounded-full transition-all duration-500 ease-out"
        style={{ width: `${v}%`, background: color, boxShadow: `0 0 10px ${color}55` }}
      />
    </div>
  );
}

/** Exam Trap / Reboot Warning / Tip callout card */
export function Callout({ variant, text, className = '' }: { variant: 'trap' | 'persist' | 'tip'; text: string; className?: string }) {
  const style = variant === 'trap'
    ? { bg: 'rgba(255,200,0,0.10)', border: '#e5a400', icon: '⚠️', label: 'EXAM TRAP' }
    : variant === 'persist'
      ? { bg: 'rgba(238,0,0,0.10)', border: '#ee0000', icon: '🔄', label: 'REBOOT WARNING' }
      : { bg: 'rgba(28,176,246,0.10)', border: '#1cb0f6', icon: '💡', label: 'TIP' };
  return (
    <div className={`flex items-start gap-3 rounded-xl p-3 my-2 ${className}`}
      style={{ background: style.bg, border: `2px solid ${style.border}` }}>
      <span className="text-lg leading-none mt-0.5">{style.icon}</span>
      <div>
        <div className="text-[12px] font-black tracking-widest mb-0.5" style={{ color: style.border }}>{style.label}</div>
        <div className="text-sm leading-relaxed" style={{ color: 'var(--text-hi)' }}>{text}</div>
      </div>
    </div>
  );
}

export interface UnitTheme { unit: number; days: [number, number]; name: string; sub: string; main: string; edge: string; glow: string; }

export const UNITS: UnitTheme[] = [
  { unit: 1, days: [1, 5], name: 'Unit 1', sub: 'Shell, Files, Users & Packages', main: '#58cc02', edge: '#46a302', glow: 'rgba(88,204,2,0.35)' },
  { unit: 2, days: [6, 11], name: 'Unit 2', sub: 'Processes, Boot, Networking & Firewall', main: '#1cb0f6', edge: '#1899d6', glow: 'rgba(28,176,246,0.35)' },
  { unit: 3, days: [12, 16], name: 'Unit 3', sub: 'Scheduling, Partitions, LVM, NFS & Autofs', main: '#ce82ff', edge: '#a55eea', glow: 'rgba(206,130,255,0.35)' },
  { unit: 4, days: [17, 20], name: 'Unit 4', sub: 'SELinux, Bash Scripting & EX200 Boss Exam', main: '#d40000', edge: '#b80000', glow: 'rgba(238,0,0,0.35)' },
];

export function unitOfDay(day: number): UnitTheme {
  return UNITS.find(u => day >= u.days[0] && day <= u.days[1]) ?? UNITS[0];
}

/** syntax anatomy token colors (clickable blocks on slides) */
export const ROLE_STYLE: Record<string, { bg: string; text: string; label: string; hint: string }> = {
  cmd: { bg: 'rgba(88,204,2,0.16)', text: '#58cc02', label: 'COMMAND', hint: 'The program to run. Type it exactly — Linux is case-sensitive.' },
  flag: { bg: 'rgba(28,176,246,0.16)', text: '#1cb0f6', label: 'FLAG', hint: 'Tweaks behavior. Short (-l) and long (--all) forms usually both work.' },
  arg: { bg: 'rgba(255,200,0,0.16)', text: '#ffc800', label: 'ARGUMENT', hint: 'What the command acts ON — a file, user, device, or value.' },
  op: { bg: 'rgba(238,0,0,0.16)', text: '#ee0000', label: 'OPERATOR', hint: 'Glue: | pipes output, > writes files, && runs next only on success.' },
  plain: { bg: 'rgba(169,188,199,0.12)', text: '#a9bcc7', label: 'TEXT', hint: 'Literal text the command uses as-is.' },
  comment: { bg: 'rgba(113,141,155,0.12)', text: '#718d9b', label: 'COMMENT', hint: 'Notes for humans — the shell ignores everything after #.' },
};

export function Shell({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
