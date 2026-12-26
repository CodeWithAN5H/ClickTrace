import { useMemo, useState } from 'react';
import type { JourneyRecord, VisitRecord } from '../../lib/types';
import { deleteJourney } from '../../lib/db';
import { journeyDurationMs, stepDetail } from '../../lib/journeys';
import { getDomain } from '../../lib/url';
import { navigate } from '../router';
import { Modal } from '../components/Modal';
import { Icon } from '../../ui/Icons';
import {
  domainColor,
  formatClock,
  formatDate,
  formatDuration,
  formatRelativeTime,
  monogramLetter,
  truncate,
} from '../../ui/format';

interface JourneyDetailProps {
  journeyId: number;
  journeys: JourneyRecord[];
  visits: VisitRecord[];
  loading: boolean;
  reload: () => Promise<void>;
}

function openUrl(url: string): void {
  void chrome.tabs.create({ url });
}

export function JourneyDetail({ journeyId, journeys, visits, loading, reload }: JourneyDetailProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const journey = useMemo(() => journeys.find((j) => j.id === journeyId), [journeys, journeyId]);
  const visitsById = useMemo(() => {
    const map = new Map<number, VisitRecord>();
    for (const v of visits) if (v.id !== undefined) map.set(v.id, v);
    return map;
  }, [visits]);

  const steps = useMemo(() => {
    if (!journey) return [];
    return journey.visitIds
      .map((id) => visitsById.get(id))
      .filter((v): v is VisitRecord => !!v)
      .sort((a, b) => a.timestamp - b.timestamp || (a.id ?? 0) - (b.id ?? 0));
  }, [journey, visitsById]);

  if (loading) {
    return (
      <div className="page-inner journey-page">
        <div className="back-row">
          <button type="button" className="back-btn" onClick={() => navigate('/overview')}>
            <Icon name="back" size={15} /> Overview
          </button>
        </div>
        <div className="journey-hero skeleton-hero">
          <span className="skeleton s-title" />
          <span className="skeleton s-path" />
        </div>
        <div className="timeline-skeleton">
          {[0, 1, 2].map((i) => (
            <div key={i} className="step-card skeleton-card">
              <span className="skeleton s-title" />
              <span className="skeleton s-path" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!journey) {
    return (
      <div className="page-inner journey-page">
        <div className="back-row">
          <button type="button" className="back-btn" onClick={() => navigate('/overview')}>
            <Icon name="back" size={15} /> Overview
          </button>
        </div>
        <div className="empty-panel glass">
          <div className="empty-icon">
            <Icon name="layers" size={22} />
          </div>
          <h3>Journey not found</h3>
          <p>It may have been deleted, pruned by your retention setting, or cleared from storage.</p>
          <div className="empty-actions">
            <button type="button" className="btn primary" onClick={() => navigate('/overview')}>
              Back to overview
            </button>
          </div>
        </div>
      </div>
    );
  }

  const destination = [...steps].reverse().find((v) => !v.isRedirect) ?? steps[steps.length - 1];
  const destColors = domainColor(journey.destinationDomain || destination?.domain || '');
  const multi = steps.length > 1;
  const confidencePct = Math.round(journey.confidence * 100);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteJourney(journeyId);
      await reload();
      navigate('/overview');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div className="page-inner journey-page">
      <div className="back-row">
        <button type="button" className="back-btn" onClick={() => navigate('/overview')}>
          <Icon name="back" size={15} /> Overview
        </button>
        <span className="back-crumb">Journey #{journey.id}</span>
      </div>

      <header className="journey-hero glass">
        <div className="hero-main">
          <span
            className="mono-badge lg hero-mono"
            style={{ color: destColors.fg, background: destColors.bg, borderColor: destColors.border }}
          >
            {monogramLetter(journey.destinationDomain || destination?.domain || '')}
          </span>
          <div className="hero-text">
            <div className="eyebrow">Reconstructed journey</div>
            <h1>{journey.title}</h1>
            <div className="hero-meta">
              <span className="pill muted">
                <Icon name="clock" size={12} /> {formatDate(journey.startTime)} · {formatClock(journey.startTime)}
                {multi ? ` – ${formatClock(journey.endTime)}` : ''}
              </span>
              {multi && (
                <span className="pill muted">
                  <Icon name="clock" size={12} /> {formatDuration(journeyDurationMs(journey))}
                </span>
              )}
              <span className="pill muted">
                <Icon name="layers" size={12} /> {steps.length} {steps.length === 1 ? 'step' : 'steps'}
              </span>
              <span className="pill muted">
                <Icon name="globe" size={12} /> {journey.domains.length}{' '}
                {journey.domains.length === 1 ? 'site' : 'sites'}
              </span>
              {multi && (
                <span
                  className="pill accent"
                  title="Share of steps with a recorded link or opener relationship. ClickTrace does not see your full browser history."
                >
                  <Icon name="shield" size={12} /> Heuristic confidence {confidencePct}%
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="hero-actions">
          {destination && (
            <button type="button" className="btn primary" onClick={() => openUrl(destination.url)}>
              <Icon name="external" size={14} /> Open destination
            </button>
          )}
          <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
            <Icon name="trash" size={14} /> Delete
          </button>
        </div>
        {journey.searchQuery && (
          <div className="hero-query">
            <Icon name="search" size={14} />
            <span>
              Started from a {journey.searchEngine ?? 'search engine'} query:{' '}
              <strong>“{journey.searchQuery}”</strong>
            </span>
          </div>
        )}
      </header>

      <div className="journey-body">
        <section className="timeline-section">
          <div className="section-head">
            <h2>How you got there</h2>
            <span className="section-sub">{formatRelativeTime(journey.endTime)}</span>
          </div>

          <ol className="timeline">
            {steps.map((visit, index) => {
              const colors = domainColor(visit.domain);
              const isDestination = visit.id === destination?.id;
              const isSearch = !!visit.searchQuery;
              const previous = index > 0 ? steps[index - 1] : null;
              const gapMs = previous ? visit.timestamp - previous.timestamp : 0;
              let relation: string;
              if (index === 0) {
                if (visit.referrerVisitId !== undefined && visit.referrerSource !== 'none') {
                  const from = getDomain(visit.referrerUrl ?? '');
                  relation = from
                    ? `New journey — linked from ${from} after a gap`
                    : 'New journey — linked from an earlier page after a gap';
                } else if (visit.navigationType === 'reload') {
                  relation = 'Recorded when the tab was restored or reloaded';
                } else {
                  relation = stepDetail(visit);
                }
              } else {
                relation = stepDetail(visit);
              }

              return (
                <li
                  key={visit.id ?? index}
                  className={`tl-item${isDestination ? ' is-destination' : ''}`}
                  style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}
                >
                  <div className="tl-rail" aria-hidden="true">
                    <span
                      className="tl-node"
                      style={{ color: colors.fg, background: colors.bg, borderColor: colors.border }}
                    >
                      {monogramLetter(visit.domain)}
                    </span>
                    {index < steps.length - 1 && <span className="tl-line" />}
                  </div>

                  <article className="step-card glass">
                    <header className="step-head">
                      <span className="step-index">Step {String(index + 1).padStart(2, '0')}</span>
                      <span className="step-domain">{visit.domain}</span>
                      <span className="step-badges">
                        {isSearch && (
                          <span className="pill amber">
                            <Icon name="search" size={11} /> {visit.searchEngine ?? 'Search'}
                          </span>
                        )}
                        {visit.isRedirect && <span className="pill muted">Redirect</span>}
                        {visit.navigationType === 'spa' && <span className="pill muted">SPA route</span>}
                        {visit.referrerSource === 'opener-tab' && <span className="pill accent">New tab</span>}
                        {isDestination && <span className="pill accent">Destination</span>}
                      </span>
                      <time className="step-time">{formatClock(visit.timestamp)}</time>
                    </header>

                    {gapMs >= 5 * 60_000 && (
                      <div className="step-gap-note">
                        <Icon name="clock" size={12} /> {formatDuration(gapMs)} after the previous step
                      </div>
                    )}

                    {visit.searchQuery && <div className="step-query">“{visit.searchQuery}”</div>}

                    <h3 className="step-title">
                      <button type="button" className="step-title-btn" onClick={() => openUrl(visit.url)}>
                        {visit.title}
                      </button>
                    </h3>

                    <div className="step-url-row">
                      <span className="step-url">{truncate(visit.url, 110)}</span>
                      <button type="button" className="btn ghost sm" onClick={() => openUrl(visit.url)}>
                        <Icon name="external" size={13} /> Open page
                      </button>
                    </div>

                    <footer className="step-foot">
                      <span className="step-rel">
                        <Icon name="arrow" size={12} /> {relation}
                      </span>
                      {visit.referrerUrl && !isSearch && (
                        <span className="step-ref" title={visit.referrerUrl}>
                          from {getDomain(visit.referrerUrl) || 'earlier page'}
                        </span>
                      )}
                      {visit.visitCount > 1 && (
                        <span className="step-repeat">viewed {visit.visitCount} times</span>
                      )}
                    </footer>
                  </article>
                </li>
              );
            })}
          </ol>
        </section>

        <aside className="journey-side">
          <div className="side-note glass-strong">
            <div className="side-note-head">
              <Icon name="info" size={15} /> How this was built
            </div>
            <p>
              ClickTrace groups steps that continue from the previous page in the same tab or from the tab that
              opened a new one. A new address-bar entry, a bookmark, a 30-minute gap or a long chain starts a new
              journey.
            </p>
            <ul>
              <li>Reloads and back/forward revisits are folded into the existing step.</li>
              <li>
                The browser does not expose the HTTP Referer header to this extension, so the source is inferred
                and shown as a heuristic.
              </li>
              <li>Confidence is the share of steps that have a recorded link or opener relationship.</li>
            </ul>
          </div>

          {multi && (
            <div className="side-note glass-strong">
              <div className="side-note-head">
                <Icon name="layers" size={15} /> Domain path
              </div>
              <ol className="domain-path">
                {journey.domains.map((domain, i) => {
                  const c = domainColor(domain);
                  return (
                    <li key={domain}>
                      <span className="domain-path-num">{String(i + 1).padStart(2, '0')}</span>
                      <span className="domain-path-domain" style={{ color: c.fg }}>
                        {domain}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </aside>
      </div>

      <Modal
        open={confirmDelete}
        title="Delete this journey?"
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button type="button" className="btn danger" onClick={() => void handleDelete()} disabled={deleting}>
              <Icon name="trash" size={14} /> {deleting ? 'Deleting…' : 'Delete journey'}
            </button>
          </>
        }
      >
        <p>
          This removes the journey and its {steps.length} stored {steps.length === 1 ? 'step' : 'steps'} from this
          device. Other journeys stay intact.
        </p>
      </Modal>
    </div>
  );
}
