// Renders inline `code` spans and **bold** spans as crisp badges.
// Use for ALL user-visible prose: slides, hints, task prompts, feedback.

const SPLIT_RE = /(`[^`]+`|\*\*[^*]+\*\*)/g;

export function RichText({ text, className = '' }: { text: string; className?: string }) {
  if (!text) return null;
  const parts = text.split(SPLIT_RE);
  return (
    <span className={className}>
      {parts.map((p, i) => {
        if (p.startsWith('`') && p.endsWith('`') && p.length > 2) {
          return <code key={i} className="inline-code">{p.slice(1, -1)}</code>;
        }
        if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
          return <strong key={i} className="inline-bold">{p.slice(2, -2)}</strong>;
        }
        return <span key={i}>{p}</span>;
      })}
    </span>
  );
}

export default RichText;
