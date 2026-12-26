import { useMemo, useState } from 'react';
import type { JourneyRecord, VisitRecord } from '../../lib/types';
import { buildHash, navigate } from '../router';
import { TracePath } from '../../ui/TracePath';
import { Icon } from '../../ui/Icons';
import { EXAMPLE_QUERIES } from '../../lib/search';
import { formatDate, formatNumber, formatRelativeTime } from '../../ui/format';

interface OverviewProps {
  journeys: JourneyRecord[];
  visits: VisitRecord[];
  loading: boolean;
}

export function Overview({ journeys, visits, loading }: OverviewProps) {
  const [query, setQuery] = useState('');

  const visitsById = useMemo(() => {
    const map = new Map<number, VisitRecord>();
    for (const v of visits) if (v.id !== undefined) map.set(v.id, v);
    return map;
  }, [visits]);

  const stats = useMemo(() => {
    const domains = new Set<string>();
    for (const v of visits) domains.add(v.domain);
    const weekAgo = Date.now() - 7 * 86_400_000;
    return {
      journeys: journeys.length,
      multiStep: journeys.filter((j) => j.visitCount >= 2).length,
      domains: domains.size,
      visitsWeek: visits.filter((v) => v.timestamp >= weekAgo).length,
      visits: visits.length,
    };
  }, [journeys, visits]);

  const recent = journeys.slice(0, 12);

  const submit = (value: string) => {
    navigate(buildHash('search', { q: value.trim() }));
  };

  return (
    <div className="page-inner overview-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Overview</div>
          <h1>Your browsing, connected.</h1>
          <p className="page-sub">
            ClickTrace links the pages you visit into journeys, so you can find how you discovered something — not
            just where you ended up.
          </p>
        </div>
        <div className="head-meta">
          <span className="pill muted">
            <Icon name="clock" size={12} /> {formatDate(Date.now())}
          </span>
        </div>
      </header>

      <section className="hero-search glass" aria-label="Quick search">
        <form
          className="hero-search-box"
          onSubmit={(e) => {
            e.preventDefault();
            submit(query);
          }}
        >
          <Icon name="search" size={19} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Describe how you found something…"
            aria-label="Search your journeys"
          />
          <button type="submit" className="btn primary" disabled={!query.trim()}>
            Search
          </button>
        </form>
        <div className="hero-examples">
          <span className="examples-label">Try</span>
          {EXAMPLE_QUERIES.map((example) => (
            <button type="button" key={example} className="example-chip" onClick={() => submit(example)}>
              {example}
            </button>
          ))}
        </div>
      </section>

      <section className="stat-grid" aria-label="Activity summary">
        <div className="stat-tile glass">
          <div className="stat-icon">
            <Icon name="layers" size={17} />
          </div>
          <div className="stat-value">{formatNumber(stats.journeys)}</div>
          <div className="stat-label">Journeys</div>
          <div className="stat-foot">{formatNumber(stats.multiStep)} multi-step</div>
        </div>
        <div className="stat-tile glass">
          <div className="stat-icon">
            <Icon name="globe" size={17} />
          </div>
          <div className="stat-value">{formatNumber(stats.domains)}</div>
          <div className="stat-label">Sites</div>
          <div className="stat-foot">across your journeys</div>
        </div>
        <div className="stat-tile glass">
          <div className="stat-icon">
            <Icon name="explore" size={17} />
          </div>
          <div className="stat-value">{formatNumber(stats.visitsWeek)}</div>
          <div className="stat-label">Visits this week</div>
          <div className="stat-foot">last 7 days</div>
        </div>
        <div className="stat-tile glass">
          <div className="stat-icon">
            <Icon name="clock" size={17} />
          </div>
          <div className="stat-value">{formatNumber(stats.visits)}</div>
          <div className="stat-label">Total visits</div>
          <div className="stat-foot">stored on this device</div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Recent journeys</h2>
          <span className="section-sub">{formatNumber(journeys.length)} total</span>
        </div>

        {loading ? (
          <div className="journey-list">
            {[0, 1, 2].map((i) => (
              <div key={i} className="journey-card skeleton-card">
                <span className="skeleton s-title" />
                <span className="skeleton s-path" />
              </div>
            ))}
          </div>
        ) : recent.length === 0 ? (
          <div className="empty-panel glass">
            <div className="empty-steps" aria-hidden="true">
              <span className="empty-step">
                <span className="mono-badge" style={{ color: '#f0b35e', background: 'rgba(240,179,94,0.12)', borderColor: 'rgba(240,179,94,0.3)' }}>
                  S
                </span>
                Search
              </span>
              <Icon name="arrow" size={13} />
              <span className="empty-step">
                <span className="mono-badge" style={{ color: '#c5a8f5', background: 'rgba(197,168,245,0.12)', borderColor: 'rgba(197,168,245,0.3)' }}>
                  D
                </span>
                Discussion
              </span>
              <Icon name="arrow" size={13} />
              <span className="empty-step">
                <span className="mono-badge" style={{ color: '#8ce0c8', background: 'rgba(140,224,200,0.12)', borderColor: 'rgba(140,224,200,0.3)' }}>
                  R
                </span>
                Repository
              </span>
            </div>
            <h3>No journeys recorded yet</h3>
            <p>
              Browse normally and open a few links. ClickTrace records each page and joins the steps using tab
              order, opener tabs and timing. Come back here to retrace how you found something.
            </p>
            <div className="empty-actions">
              <button type="button" className="btn primary" onClick={() => submit('')}>
                <Icon name="search" size={14} /> Open search
              </button>
              <button type="button" className="btn" onClick={() => navigate('/explore')}>
                <Icon name="explore" size={14} /> Explore map
              </button>
            </div>
          </div>
        ) : (
          <div className="journey-list">
            {recent.map((journey, index) => {
              const journeyVisits = journey.visitIds
                .map((id) => visitsById.get(id))
                .filter((v): v is VisitRecord => !!v);
              return (
                <button
                  type="button"
                  key={journey.id}
                  className="journey-card glass"
                  style={{ animationDelay: `${Math.min(index, 10) * 35}ms` }}
                  onClick={() => navigate(`/journey/${journey.id}`)}
                >
                  <span className="jc-main">
                    <span className="jc-top">
                      <span className="jc-title">{journey.title}</span>
                      <span className="jc-time">{formatRelativeTime(journey.endTime)}</span>
                    </span>
                    <TracePath visits={journeyVisits} maxSteps={4} />
                  </span>
                  <span className="jc-meta">
                    <span className="pill muted">
                      {journey.visitCount} {journey.visitCount === 1 ? 'step' : 'steps'}
                    </span>
                    {journey.crossDomain && (
                      <span className="pill muted">{journey.domains.length} sites</span>
                    )}
                    {journey.searchQuery && (
                      <span className="pill amber">
                        <Icon name="search" size={11} /> search
                      </span>
                    )}
                    <span className="jc-arrow">
                      <Icon name="arrow" size={15} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
