import { useMemo, type ReactNode } from 'react';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function Highlight({ text, terms }: { text: string; terms: string[] }): ReactNode {
  const nodes = useMemo(() => {
    const clean = terms.filter((t) => t && t.length >= 2).sort((a, b) => b.length - a.length);
    if (clean.length === 0 || !text) return [text];
    const pattern = new RegExp(`(${clean.map(escapeRegExp).join('|')})[A-Za-z0-9]*`, 'gi');
    const out: ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let key = 0;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) out.push(text.slice(lastIndex, match.index));
      out.push(<mark key={key++}>{match[0]}</mark>);
      lastIndex = match.index + match[0].length;
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
    if (lastIndex < text.length) out.push(text.slice(lastIndex));
    return out;
  }, [text, terms]);

  return <>{nodes}</>;
}
