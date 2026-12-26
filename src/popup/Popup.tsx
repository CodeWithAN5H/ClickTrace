import { useEffect, useMemo, useRef, useState } from 'react';
import { getAllJourneys, getAllVisits, getDataStats } from '../lib/db';
import { buildSearchIndex, searchJourneys } from '../lib/search';
import { useSettings } from '../ui/live';
import { formatNumber, formatRelativeTime, truncate } from '../ui/format';
import { Logo } from '../ui/Logo';
import { Icon } from '../ui/Icons';
import { TracePath } from '../ui/TracePath';
import type { DataStats, JourneyRecord, VisitRecord } from '../lib/types';

function openExplorer(hash: string): void {
  void chrome.tabs.create({ url: `${chrome.runtime.getURL('explorer.html')}${hash}` });
}

export function Popup() {
  const { settings, loaded, update } = useSettings();
  const [journeys, setJourneys] = useState<JourneyRecord[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [stats, setStats] = useState<DataStats | null>(null);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [j, v, s] = await Promise.all([getAllJourneys(), getAllVisits(), getDataStats()]);
      if (!active) return;
      setJourneys(j);
      setVisits(v);
      setStats(s);
    };
    void load();
    const onMessage = (message: unknown) => {
      if (message && (message as { type?: string }).type === 'clicktrace:data-changed') void load();
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => {
      active = false;
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const index = useMemo(() => buildSearchIndex(journeys, visits), [journeys, visits]);
  const visitsById = useMemo(() => {
    const map = new Map<number, VisitRecord>();
    for (const v of visits) if (v.id !== undefined) map.set(v.id, v);
    return map;
  }, [visits]);

  const trimmed = query.trim();
  const results = useMemo(
    () => (trimmed ? searchJourneys(index, { query: trimmed, limit: 4 }).results : []),
    [index, trimmed],
  );
  const recent = journeys.slice(0, 5);
  const visitsToday = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return visits.filter((v) => v.timestamp >= start.getTime()).length;
  }, [visits]);

  const journeyVisits = (j: JourneyRecord) =>
    j.visitIds.map((id) => visitsById.get(id)).filter((v): v is VisitRecord => !!v);

  const toggleTracking = () => {
    void update({ trackingEnabled: !settings.trackingEnabled });
  };

  const submitSearch = () => {
    if (!trimmed) return;
    openExplorer(`#/search?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="popup">
      <header className="popup-head">
        <div className="brand">
          <Logo size={30} />
          <div>
            <div className="brand-name">ClickTrace</div>
            <div className="brand-sub">Local trace memory</div>
          </div>
        </div>
        <button
          type="button"
          className={`status-pill ${settings.trackingEnabled ? 'on' : 'off'}`}
          onClick={toggleTracking}
          disabled={!loaded}
          aria-pressed={!settings.trackingEnabled}
          title={settings.trackingEnabled ? 'Pause tracking' : 'Resume tracking'}
        >
          <span className="status-dot" />
          {settings.trackingEnabled ? 'Recording' : 'Paused'}
          <Icon name={settings.trackingEnabled ? 'pause' : 'play'} size={12} />
        </button>
      </header>

      <div className="popup-search">
        <Icon name="search" size={16} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitSearch();
            if (e.key === 'Escape') setQuery('');
          }}
          placeholder="Search how you found something…"
          aria-label="Search your browsing journeys"
        />
        {query && (
          <button type="button" className="icon-btn" onClick={() => setQuery('')} aria-label="Clear search">
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      {!settings.trackingEnabled && loaded && (
        <div className="paused-note">
          <Icon name="pause" size={13} /> Tracking is paused. New pages are not recorded.
        </div>
      )}

      {trimmed ? (
        <section className="popup-scroll">
          <div className="section-row">
            <span className="section-label">
              {results.length > 0 ? `${results.length} best match${results.length === 1 ? '' : 'es'}` : 'No matches'}
            </span>
            <button type="button" className="link-btn" onClick={submitSearch}>
              Open in explorer <Icon name="arrow" size={12} />
            </button>
          </div>
          {results.length === 0 ? (
            <div className="empty-small">
              <strong>Nothing matched “{truncate(trimmed, 34)}”.</strong>
              <span>Try fewer words, a site name, or a topic.</span>
            </div>
          ) : (
            results.map((result, index) => (
              <button
                type="button"
                key={result.journey.id}
                className="result-mini"
                style={{ animationDelay: `${index * 35}ms` }}
                onClick={() => openExplorer(`#/journey/${result.journey.id}`)}
              >
                <span className="result-mini-title">{truncate(result.journey.title, 62)}</span>
                <span className="result-mini-meta">
                  {formatRelativeTime(result.journey.endTime)} · {result.journey.visitCount} steps
                  {result.reasons.length > 0 ? ` · ${result.reasons.slice(0, 2).join(', ')}` : ''}
                </span>
                <TracePath visits={result.visits} maxSteps={4} compact />
              </button>
            ))
          )}
        </section>
      ) : (
        <section className="popup-scroll">
          <div className="section-row">
            <span className="section-label">Recent journeys</span>
            <span className="section-count">{formatNumber(journeys.length)}</span>
          </div>
          {recent.length === 0 ? (
            <div className="popup-empty">
              <div className="empty-orbit">
                <span className="orbit-dot d1" />
                <span className="orbit-dot d2" />
                <span className="orbit-dot d3" />
              </div>
              <strong>Your trace starts here</strong>
              <span>
                Browse normally. ClickTrace links each step — search, link and destination — so you can retrace it
                later.
              </span>
            </div>
          ) : (
            recent.map((journey, index) => (
              <button
                type="button"
                key={journey.id}
                className="journey-mini"
                style={{ animationDelay: `${index * 40}ms` }}
                onClick={() => openExplorer(`#/journey/${journey.id}`)}
              >
                <span className="journey-mini-top">
                  <span className="journey-mini-title">{truncate(journey.title, 48)}</span>
                  <span className="journey-mini-time">{formatRelativeTime(journey.endTime)}</span>
                </span>
                <TracePath visits={journeyVisits(journey)} maxSteps={4} compact />
              </button>
            ))
          )}
        </section>
      )}

      <footer className="popup-foot">
        <div className="popup-stats">
          {stats ? (
            <>
              <span>{formatNumber(stats.visits)} visits</span>
              <span className="dot-sep">·</span>
              <span>{formatNumber(stats.domains)} sites</span>
              <span className="dot-sep">·</span>
              <span>{formatNumber(visitsToday)} today</span>
            </>
          ) : (
            'Loading…'
          )}
        </div>
        <div className="popup-actions">
          <button
            type="button"
            className="icon-btn bordered"
            onClick={() => openExplorer('#/settings')}
            aria-label="Open settings"
            title="Settings"
          >
            <Icon name="sliders" size={15} />
          </button>
          <button type="button" className="btn primary sm" onClick={() => openExplorer('#/overview')}>
            Open explorer <Icon name="arrow" size={14} />
          </button>
        </div>
      </footer>
    </div>
  );
}
