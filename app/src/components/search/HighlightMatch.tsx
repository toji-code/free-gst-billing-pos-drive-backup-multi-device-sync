import React, { useMemo } from 'react';

interface HighlightMatchProps {
  text: string;
  query: string;
  className?: string;
  highlightClassName?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Pure React token highlighter for search results.
 * Splits text safely into text nodes and <mark> spans without dangerouslySetInnerHTML.
 */
export const HighlightMatch: React.FC<HighlightMatchProps> = ({
  text,
  query,
  className,
  highlightClassName = 'bg-amber-200/80 text-slate-900 dark:bg-amber-500/30 dark:text-amber-100 rounded-[2px] px-0.5',
}) => {
  const parts = useMemo(() => {
    const source = String(text ?? '');
    const tokens = String(query ?? '')
      .trim()
      .split(/\s+/)
      .map((t) => t.replace(/[^a-zA-Z0-9\u0900-\u097F._/-]/g, ''))
      .filter((t) => t.length > 0);

    if (!source || tokens.length === 0) {
      return [{ text: source, match: false }];
    }

    const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
    const segments: Array<{ text: string; match: boolean }> = [];
    let lastIndex = 0;

    let m: RegExpExecArray | null;
    while ((m = pattern.exec(source)) !== null) {
      if (m[0].length === 0) {
        pattern.lastIndex += 1;
        continue;
      }
      if (m.index > lastIndex) {
        segments.push({ text: source.slice(lastIndex, m.index), match: false });
      }
      segments.push({ text: m[0], match: true });
      lastIndex = m.index + m[0].length;
    }

    if (lastIndex < source.length) {
      segments.push({ text: source.slice(lastIndex), match: false });
    }

    return segments.length > 0 ? segments : [{ text: source, match: false }];
  }, [text, query]);

  return (
    <span className={className}>
      {parts.map((part, idx) =>
        part.match ? (
          <mark key={idx} className={highlightClassName}>
            {part.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part.text}</React.Fragment>
        )
      )}
    </span>
  );
};
