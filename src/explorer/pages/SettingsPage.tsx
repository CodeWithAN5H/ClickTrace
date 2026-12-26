import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { JourneyRecord, Settings, VisitRecord } from '../../lib/types';
import { clearAllHistory, pruneToRetention } from '../../lib/db';
import { buildExportPayload, importPayload } from '../../lib/exportImport';
import { normalizeDomainInput } from '../../lib/url';
import { RETENTION_OPTIONS } from '../../lib/settings';
import { Modal } from '../components/Modal';
import { Icon } from '../../ui/Icons';
import { formatDate, formatNumber, truncate } from '../../ui/format';

interface SettingsPageProps {
  journeys: JourneyRecord[];
  visits: VisitRecord[];
  settings: Settings;
  loaded: boolean;
  updateSettings: (patch: Partial<Settings>) => Promise<Settings>;
  reload: () => Promise<void>;
}

interface Toast {
  kind: 'ok' | 'error';
  text: string;
}

export function SettingsPage({
  journeys,
  visits,
  settings,
  loaded,
  updateSettings,
  reload,
}: SettingsPageProps) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [domainError, setDomainError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = (kind: Toast['kind'], text: string) => {
    setToast({ kind, text });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 6000);
  };

  const stats = useMemo(() => {
    const domains = new Set<string>();
    let earliest: number | undefined;
    let latest: number | undefined;
    for (const v of visits) {
      domains.add(v.domain);
      if (earliest === undefined || v.timestamp < earliest) earliest = v.timestamp;
      if (latest === undefined || v.lastVisitedAt > latest) latest = v.lastVisitedAt;
    }
    return { domains: domains.size, earliest, latest };
  }, [visits]);

  const addDomain = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeDomainInput(domainInput);
    if (!normalized) {
      setDomainError('Enter a domain like example.com');
      return;
    }
    if (settings.excludedDomains.includes(normalized)) {
      setDomainError('That domain is already excluded.');
      return;
    }
    await updateSettings({ excludedDomains: [...settings.excludedDomains, normalized] });
    setDomainInput('');
    setDomainError(null);
    showToast('ok', `${normalized} is now excluded. New visits to it will not be recorded.`);
  };

  const removeDomain = async (domain: string) => {
    await updateSettings({ excludedDomains: settings.excludedDomains.filter((d) => d !== domain) });
  };

  const toggleTracking = async () => {
    const next = await updateSettings({ trackingEnabled: !settings.trackingEnabled });
    showToast('ok', next.trackingEnabled ? 'Tracking resumed.' : 'Tracking paused. No new pages will be recorded.');
  };

  const changeRetention = async (days: number) => {
    setBusy('retention');
    try {
      await updateSettings({ retentionDays: days });
      if (days > 0) await pruneToRetention(days, Date.now());
      await reload();
      showToast(
        'ok',
        days === 0
          ? 'Retention set to keep history forever.'
          : `Retention set to ${days} days. Older visits were removed.`,
      );
    } finally {
      setBusy(null);
    }
  };

  const handleExport = async () => {
    setBusy('export');
    try {
      const payload = await buildExportPayload(settings);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `clicktrace-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('ok', `Exported ${payload.journeys.length} journeys and ${payload.visits.length} visits.`);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async () => {
    if (!importFile) {
      showToast('error', 'Choose a ClickTrace JSON export first.');
      return;
    }
    setBusy('import');
    try {
      const text = await importFile.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('That file is not valid JSON.');
      }
      const summary = await importPayload(parsed, importMode);
      await reload();
      try {
        await chrome.runtime.sendMessage({ type: 'clicktrace:clear-memory' });
      } catch {
        // service worker is not listening; no problem
      }
      setImportFile(null);
      if (fileRef.current) fileRef.current.value = '';
      const skipped = summary.skippedJourneys + summary.skippedVisits;
      showToast(
        'ok',
        `Imported ${summary.journeysImported} journeys and ${summary.visitsImported} visits${
          skipped > 0 ? ` (${skipped} invalid records skipped)` : ''
        }.`,
      );
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Import failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleClearAll = async () => {
    setBusy('clear');
    try {
      await clearAllHistory();
      await reload();
      try {
        await chrome.runtime.sendMessage({ type: 'clicktrace:clear-memory' });
      } catch {
        // ignore
      }
      setConfirmClear(false);
      showToast('ok', 'All browsing history was deleted from this device.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page-inner settings-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Settings</div>
          <h1>Privacy &amp; data</h1>
          <p className="page-sub">
            ClickTrace stores everything in a local IndexedDB database. There is no account, no server, no
            analytics and no external request.
          </p>
        </div>
        <div className="head-meta">
          <span className="pill accent">
            <Icon name="shield" size={12} /> Local only
          </span>
        </div>
      </header>

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          <Icon name={toast.kind === 'ok' ? 'check' : 'info'} size={15} />
          <span>{toast.text}</span>
          <button type="button" className="icon-btn" onClick={() => setToast(null)} aria-label="Dismiss">
            <Icon name="x" size={13} />
          </button>
        </div>
      )}

      <div className="settings-grid">
        <section className="settings-card glass span-2">
          <div className="setting-row">
            <div>
              <h2>Record browsing activity</h2>
              <p className="setting-desc">
                Pausing stops new records immediately. Existing journeys stay untouched. Incognito windows are
                never recorded, even if the extension is allowed in incognito.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.trackingEnabled}
              aria-label="Toggle tracking"
              className={`switch${settings.trackingEnabled ? ' on' : ''}`}
              disabled={!loaded}
              onClick={() => void toggleTracking()}
            >
              <span className="switch-knob" />
            </button>
          </div>
          <div className="setting-state">
            <span className={`track-dot${settings.trackingEnabled ? ' on' : ' off'}`} />
            {settings.trackingEnabled ? 'Recording is on' : 'Recording is paused'}
            <span className="state-sep">·</span>
            <span className="mono-dim">Retention: {settings.retentionDays === 0 ? 'forever' : `${settings.retentionDays} days`}</span>
          </div>
        </section>

        <section className="settings-card glass">
          <h3>
            <span className="card-icon accent">
              <Icon name="check" size={14} />
            </span>
            What is recorded
          </h3>
          <ul className="check-list">
            <li>Page URL, title and domain</li>
            <li>Timestamp and tab ID</li>
            <li>Navigation type (link, typed, bookmark, tab, SPA route)</li>
            <li>Search query, when the page is a known search engine result</li>
            <li>Inferred relationships: previous page in tab, opener tab, redirect chain</li>
          </ul>
        </section>

        <section className="settings-card glass">
          <h3>
            <span className="card-icon danger">
              <Icon name="x" size={14} />
            </span>
            Never recorded
          </h3>
          <ul className="cross-list">
            <li>Page contents, text or screenshots</li>
            <li>Form data, passwords or keystrokes</li>
            <li>Cookies, logins or account details</li>
            <li>Incognito tabs</li>
            <li>Excluded domains</li>
            <li>Any network request — no telemetry, no external API</li>
          </ul>
          <p className="fine-print">
            Note: browsers do not give extensions the HTTP Referer header. The source page is inferred from tab
            order and opener tabs, and is labelled as a heuristic.
          </p>
        </section>

        <section className="settings-card glass span-2">
          <h3>
            <span className="card-icon">
              <Icon name="filter" size={14} />
            </span>
            Excluded domains
          </h3>
          <p className="setting-desc">
            Pages on these domains and all their subdomains are not recorded. Existing records stay until you
            delete them or retention removes them.
          </p>
          <form className="domain-form" onSubmit={(e) => void addDomain(e)}>
            <input
              className="input"
              value={domainInput}
              onChange={(e) => {
                setDomainInput(e.target.value);
                setDomainError(null);
              }}
              placeholder="example.com"
              aria-label="Domain to exclude"
              spellCheck={false}
            />
            <button type="submit" className="btn" disabled={!domainInput.trim()}>
              <Icon name="plus" size={14} /> Exclude domain
            </button>
          </form>
          {domainError && <div className="field-error">{domainError}</div>}
          {settings.excludedDomains.length === 0 ? (
            <div className="inline-empty">No excluded domains. Every website except incognito is tracked while recording is on.</div>
          ) : (
            <div className="domain-list">
              {settings.excludedDomains.map((domain) => (
                <span key={domain} className="domain-chip">
                  <span className="mono-badge sm" style={{ color: 'var(--text-1)', background: 'rgba(255,255,255,0.05)', borderColor: 'var(--stroke)' }}>
                    {domain[0]?.toUpperCase() ?? '?'}
                  </span>
                  <span className="domain-chip-name">{domain}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void removeDomain(domain)}
                    aria-label={`Remove ${domain} from excluded domains`}
                  >
                    <Icon name="x" size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="settings-card glass span-2">
          <h3>
            <span className="card-icon">
              <Icon name="clock" size={14} />
            </span>
            Retention
          </h3>
          <div className="retention-row">
            <select
              className="select"
              value={settings.retentionDays}
              disabled={!loaded || busy === 'retention'}
              onChange={(e) => void changeRetention(Number(e.target.value))}
              aria-label="Retention period"
            >
              {RETENTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="setting-desc inline">
              Visits older than this are removed automatically on startup, every 25 new visits, and when you
              change this setting. Journeys are rebuilt or removed when they lose steps.
            </p>
          </div>
        </section>

        <section className="settings-card glass span-2">
          <h3>
            <span className="card-icon">
              <Icon name="layers" size={14} />
            </span>
            Data management
          </h3>
          <div className="data-stats">
            <div>
              <strong>{formatNumber(journeys.length)}</strong>
              <span>Journeys</span>
            </div>
            <div>
              <strong>{formatNumber(visits.length)}</strong>
              <span>Visits</span>
            </div>
            <div>
              <strong>{formatNumber(stats.domains)}</strong>
              <span>Sites</span>
            </div>
            <div>
              <strong>{stats.earliest ? formatDate(stats.earliest) : '—'}</strong>
              <span>Oldest record</span>
            </div>
            <div>
              <strong>{stats.latest ? formatDate(stats.latest) : '—'}</strong>
              <span>Latest record</span>
            </div>
          </div>

          <div className="data-actions">
            <div className="data-block">
              <div className="data-block-head">
                <h4>Export</h4>
                <p>Download all journeys, visits and settings as one JSON file.</p>
              </div>
              <button type="button" className="btn" onClick={() => void handleExport()} disabled={busy === 'export'}>
                <Icon name="download" size={14} /> {busy === 'export' ? 'Exporting…' : 'Export JSON'}
              </button>
            </div>

            <div className="data-block">
              <div className="data-block-head">
                <h4>Import</h4>
                <p>
                  Load a ClickTrace export. <strong>Merge</strong> appends imported journeys with new IDs.{' '}
                  <strong>Replace</strong> wipes local history first. Settings in the file are ignored.
                </p>
              </div>
              <div className="import-controls">
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  className="visually-hidden"
                  onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                />
                <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                  <Icon name="upload" size={14} /> Choose file
                </button>
                <span className="file-name">{importFile ? truncate(importFile.name, 34) : 'No file selected'}</span>
                <select
                  className="select"
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                  aria-label="Import mode"
                >
                  <option value="merge">Merge</option>
                  <option value="replace">Replace</option>
                </select>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void handleImport()}
                  disabled={!importFile || busy === 'import'}
                >
                  {busy === 'import' ? 'Importing…' : 'Import'}
                </button>
              </div>
            </div>

            <div className="data-block danger-block">
              <div className="data-block-head">
                <h4>Delete all history</h4>
                <p>Permanently remove every stored visit, journey and tab link from this device.</p>
              </div>
              <button type="button" className="btn danger" onClick={() => setConfirmClear(true)}>
                <Icon name="trash" size={14} /> Clear all history
              </button>
            </div>
          </div>
        </section>

        <section className="settings-card glass span-2">
          <h3>
            <span className="card-icon">
              <Icon name="info" size={14} />
            </span>
            About ClickTrace
          </h3>
          <div className="about-grid">
            <div>
              <span className="about-label">Version</span>
              <span className="about-value">1.0.0 · Manifest V3</span>
            </div>
            <div>
              <span className="about-label">Storage</span>
              <span className="about-value">IndexedDB “clicktrace” + chrome.storage.local settings</span>
            </div>
            <div>
              <span className="about-label">Permissions</span>
              <span className="about-value">
                <strong>tabs</strong> — page titles, opener tab, incognito flag. <strong>webNavigation</strong> —
                commit events, transition type and qualifiers. <strong>storage</strong> — settings and per-session
                tab mapping. No host permissions, so page contents cannot be read.
              </span>
            </div>
            <div>
              <span className="about-label">Search</span>
              <span className="about-value">
                Local full-text ranking with tokenization, light stemming, prefixes, fuzzy matching and a small
                alias list. Not semantic AI.
              </span>
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={confirmClear}
        title="Delete all browsing history?"
        onClose={() => setConfirmClear(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
            <button type="button" className="btn danger" onClick={() => void handleClearAll()} disabled={busy === 'clear'}>
              <Icon name="trash" size={14} /> {busy === 'clear' ? 'Deleting…' : 'Delete everything'}
            </button>
          </>
        }
      >
        <p>
          This deletes {formatNumber(journeys.length)} journeys, {formatNumber(visits.length)} visits and all tab
          links stored on this device. It cannot be undone. Export a backup first if you want to keep a copy.
        </p>
      </Modal>
    </div>
  );
}
