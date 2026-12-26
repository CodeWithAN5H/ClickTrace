import { useEffect, useMemo, useRef, useState } from 'react';
import type { JourneyRecord, VisitRecord } from '../../lib/types';
import {
  buildSearchIndex,
  EXAMPLE_QUERIES,
  searchJourneys,
  type SearchResult,
} from '../../lib/search';
import { buildHash, navigate } from '../router';
import { Highlight } from '../components/Highlight';
import { TracePath } from '../../ui/TracePath';
import { Icon } from '../../ui/Icons';
import { formatDateTime, formatRelativeTime, truncate } from '../../ui/format';

interface SearchPageProps {
  journeys: JourneyRecord[];
  visits: VisitRecord[];
  params: URLSearchParams;
}

type RangeValue = 'auto' | 'today' | '7' | '30' | '365';

export function SearchPage({ journeys, visits, params }: SearchPageProps) {
  const routeQuery = params.get('q') ?? '';
  const [input, setInput] = useState(routeQuery);
  const [range, setRange] = useState<RangeValue>('auto');
  const [domain, setDomain] = useState(params.get('domain') ?? '');
  const [sort, setSort] = useState<'relevance' | 'recent'>('relevance');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInput(routeQuery);
  }, [routeQuery]);

  useEffect(() => {
    inputRef.current?.focus();
    const el = inputRef.current;
    if (el) el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const index = useMemo(() => buildSearchIndex(journeys, visits), [journeys, visits]);

  const domainOptions = useMemo(() => {
    const set = new Set<string>();
    for (const journey of journeys) for (const d of journey.domains) set.add(d);
    return Array.from(set).sort();
  }, [journeys]);

  const bounds = useMemo(() => {
    const now = Date.now();
    switch (range) {
      case 'today': {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return { from: d.getTime(), to: now };
      }
      case '7':
        return { from: now - 7 * 86_400_000, to: now };
      case '30':
        return { from: now - 30 * 86_400_000, to: now };
      case '365':
        return { from: now - 365 * 86_400_000, to: now };
      default:
        return {} as { from?: number; to?: number };
    }
  }, [range]);

  const response = useMemo(
    () =>
      searchJourneys(index, {
        query: input,
        from: bounds.from,
        to: bounds.to,
        domain: domain.trim() || undefined,
        limit: 40,
      }),
    [index, input, bounds, domain],
  );

  const sortedResults = useMemo(() => {
    const results = [...response.results];
    if (sort === 'recent') {
      results.sort((a, b) => b.journey.endTime - a.journey.endTime);
    }
    return results;
  }, [response.results, sort]);

  const applyToUrl = (q: string) => {
    navigate(
      buildHash('search', {
        q,
        range: range === 'auto' ? undefined : range,
        domain: domain.trim() || undefined,
      }),
    );
  };

  const hasQuery = input.trim().length > 0;

  return (
    <div className="page-inner search-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Search</div>
          <h1>Search your trace</h1>
          <p className="page-sub">
            Full-text search over titles, URLs, domains and search queries. It uses keywords, phrases, prefixes,
            light stemming, typo tolerance and a small alias list — all computed locally, with no AI service.
          </p>
        </div>
      </header>

      <form
        className="search-bar glass"
        onSubmit={(e) => {
          e.preventDefault();
          applyToUrl(input.trim());
        }}
      >
        <Icon name="search" size={19} />
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. That tutorial I found on Reddit"
          aria-label="Search query"
          spellCheck={false}
        />
        {input && (
          <button type="button" className="icon-btn" onClick={() => setInput('')} aria-label="Clear query">
            <Icon name="x" size={15} />
          </button>
        )}
        <button type="submit" className="btn primary">
          Search
        </button>
      </form>

      <div className="search-filters">
        <label className="filter-group">
          <span className="filter-label">Time</span>
          <select className="select" value={range} onChange={(e) => setRange(e.target.value as RangeValue)}>
            <option value="auto">Any time / from query</option>
            <option value="today">Today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="365">Last year</option>
          </select>
        </label>
        <label className="filter-group">
          <span className="filter-label">Domain</span>
          <input
            className="input"
            list="search-domain-list"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="Any domain"
          />
          <datalist id="search-domain-list">
            {domainOptions.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>
        <label className="filter-group">
          <span className="filter-label">Sort</span>
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as 'relevance' | 'recent')}>
            <option value="relevance">Relevance</option>
            <option value="recent">Newest first</option>
          </select>
        </label>
      </div>

      {!hasQuery && (
        <div className="search-examples">
          <span className="examples-label">Try a remembered description</span>
          <div className="example-row">
            {EXAMPLE_QUERIES.map((example) => (
              <button type="button" key={example} className="example-chip" onClick={() => applyToUrl(example)}>
                {example}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="search-meta">
        <span>
          {response.totalMatches} journey{response.totalMatches === 1 ? '' : 's'}
          {hasQuery ? ' matched' : ' stored'}
        </span>
        {response.timeRange && (
          <span className="pill amber">
            <Icon name="clock" size={11} /> {response.timeRange.label} (from query)
          </span>
        )}
        {response.terms.length > 0 && (
          <span className="term-list">
            {response.terms.map((term) => (
              <span key={term} className="term-pill">
                {term}
              </span>
            ))}
          </span>
        )}
      </div>

      {sortedResults.length === 0 ? (
        <div className="empty-panel glass">
          <div className="empty-icon">
            <Icon name="search" size={22} />
          </div>
          {journeys.length === 0 ? (
            <>
              <h3>No journeys to search yet</h3>
              <p>Browse a few websites first. ClickTrace builds its local index from recorded journeys.</p>
            </>
          ) : (
            <>
              <h3>No journeys matched</h3>
              <p>
                Try fewer words, a site name such as “reddit” or “github”, or loosen the time and domain filters.
                Search matches literal words and a few aliases — it does not understand meaning like an AI model.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="result-list">
          {sortedResults.map((result, index) => (
            <ResultCard key={result.journey.id} result={result} index={index} showScore={hasQuery} />
          ))}
        </div>
      )}
    </div>
  );
}

function ResultCard({
  result,
  index,
  showScore,
}: {
  result: SearchResult;
  index: number;
  showScore: boolean;
}) {
  const { journey, visits, matchedTerms, matchedVisits, reasons, normalizedScore } = result;
  const matchedIds = useMemo(() => new Set(matchedVisits.map((m) => m.visitId)), [matchedVisits]);
  const snippet = result.snippetVisit ?? visits[visits.length - 1];
  const snippetTerms = useMemo(() => {
    if (!snippet?.id) return matchedTerms;
    const match = matchedVisits.find((m) => m.visitId === snippet.id);
    return match ? match.matchedTerms : matchedTerms;
  }, [snippet, matchedVisits, matchedTerms]);

  return (
    <button
      type="button"
      className="result-card glass"
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
      onClick={() => navigate(`/journey/${journey.id}`)}
    >
      <span className="result-top">
        <span className="result-snippet">
          {snippet && (
            <span className="result-snippet-title">
              <Highlight text={snippet.title} terms={snippetTerms} />
            </span>
          )}
          <span className="result-snippet-url">
            {snippet ? truncate(snippet.url, 86) : journey.title}
          </span>
        </span>
        <span className="result-time">{formatRelativeTime(journey.endTime)}</span>
      </span>

      <TracePath visits={visits} maxSteps={5} matchedVisitIds={matchedIds} />

      <span className="result-foot">
        <span className="result-reasons">
          {reasons.length > 0 ? (
            reasons.map((reason) => (
              <span key={reason} className="pill">
                {reason}
              </span>
            ))
          ) : (
            <span className="pill muted">Newest journey</span>
          )}
          <span className="pill muted">{journey.visitCount} steps</span>
          {journey.searchQuery && (
            <span className="pill amber">
              <Icon name="search" size={11} /> {truncate(journey.searchQuery, 30)}
            </span>
          )}
        </span>
        {showScore && normalizedScore > 0 && (
          <span className="score-box" title={`Relative match score: ${Math.round(normalizedScore * 100)}%`}>
            <span className="score-track">
              <span className="score-fill" style={{ width: `${Math.round(normalizedScore * 100)}%` }} />
            </span>
            <span className="score-label">{Math.round(normalizedScore * 100)}</span>
          </span>
        )}
      </span>
      <span className="result-date">{formatDateTime(journey.startTime)}</span>
    </button>
  );
}
