import type { VisitRecord } from '../lib/types';
import { domainColor, monogramLetter, truncate } from './format';
import { Icon } from './Icons';

interface TracePathProps {
  visits: VisitRecord[];
  maxSteps?: number;
  compact?: boolean;
  matchedVisitIds?: Set<number>;
}

export function TracePath({ visits, maxSteps = 4, compact = false, matchedVisitIds }: TracePathProps) {
  if (visits.length === 0) return null;

  type Item = { kind: 'visit'; visit: VisitRecord; isDestination: boolean } | { kind: 'gap'; count: number };
  const items: Item[] = [];

  const lastReal = (() => {
    for (let i = visits.length - 1; i >= 0; i--) {
      if (!visits[i].isRedirect) return visits[i];
    }
    return visits[visits.length - 1];
  })();

  if (visits.length <= maxSteps) {
    visits.forEach((v) => items.push({ kind: 'visit', visit: v, isDestination: v.id === lastReal.id }));
  } else {
    const headCount = Math.max(1, maxSteps - 2);
    visits.slice(0, headCount).forEach((v) =>
      items.push({ kind: 'visit', visit: v, isDestination: v.id === lastReal.id }),
    );
    items.push({ kind: 'gap', count: visits.length - headCount - 1 });
    items.push({ kind: 'visit', visit: visits[visits.length - 1], isDestination: visits[visits.length - 1].id === lastReal.id });
  }

  return (
    <div className={`trace-path${compact ? ' compact' : ''}`}>
      {items.map((item, index) => {
        if (item.kind === 'gap') {
          return (
            <span key={`gap-${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="trace-connector">
                <Icon name="arrow" size={11} />
              </span>
              <span className="trace-gap">+{item.count}</span>
            </span>
          );
        }
        const v = item.visit;
        const colors = domainColor(v.domain);
        const matched = v.id !== undefined && matchedVisitIds?.has(v.id);
        const isSearch = !!v.searchQuery;
        const classes = [
          'trace-step',
          matched ? 'matched' : '',
          isSearch ? 'search-step' : '',
          item.isDestination ? 'destination-step' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const label = isSearch ? (v.searchEngine ?? 'Search') : v.domain || v.title;
        return (
          <span key={v.id ?? `${v.url}-${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {index > 0 && (
              <span className="trace-connector">
                <Icon name="arrow" size={11} />
              </span>
            )}
            <span
              className={classes}
              title={`${v.title}\n${v.domain}${v.searchQuery ? `\nQuery: ${v.searchQuery}` : ''}`}
            >
              <span
                className={`mono-badge sm${isSearch ? ' search-badge' : ''}`}
                style={
                  isSearch
                    ? { color: '#f0b35e', background: 'rgba(240,179,94,0.12)', borderColor: 'rgba(240,179,94,0.3)' }
                    : { color: colors.fg, background: colors.bg, borderColor: colors.border }
                }
              >
                {monogramLetter(label)}
              </span>
              <span className="trace-domain">{truncate(label, compact ? 22 : 28)}</span>
            </span>
          </span>
        );
      })}
    </div>
  );
}
