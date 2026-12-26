import { useEffect, useRef } from 'react';
import { useLiveData, useSettings } from '../ui/live';
import { useRoute, navigate } from './router';
import { Logo } from '../ui/Logo';
import { Icon, type IconName } from '../ui/Icons';
import { Overview } from './pages/Overview';
import { Explore } from './pages/Explore';
import { SearchPage } from './pages/SearchPage';
import { JourneyDetail } from './pages/JourneyDetail';
import { SettingsPage } from './pages/SettingsPage';

const NAV_ITEMS: { page: 'overview' | 'explore' | 'search' | 'settings'; label: string; icon: IconName; path: string }[] = [
  { page: 'overview', label: 'Overview', icon: 'overview', path: '/overview' },
  { page: 'explore', label: 'Explore', icon: 'explore', path: '/explore' },
  { page: 'search', label: 'Search', icon: 'search', path: '/search' },
  { page: 'settings', label: 'Settings', icon: 'sliders', path: '/settings' },
];

export function App() {
  const route = useRoute();
  const data = useLiveData();
  const { settings, loaded, update } = useSettings();
  const mainRef = useRef<HTMLDivElement>(null);

  const routeKey = `${route.page}:${route.journeyId ?? ''}:${route.params.toString()}`;

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [route.page, route.journeyId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      event.preventDefault();
      navigate('/search');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleTracking = () => {
    void update({ trackingEnabled: !settings.trackingEnabled });
  };

  return (
    <div className="app">
      <div className="ambient a1" aria-hidden="true" />
      <div className="ambient a2" aria-hidden="true" />
      <div className="grid-bg" aria-hidden="true" />

      <aside className="sidebar glass">
        <button type="button" className="side-brand" onClick={() => navigate('/overview')}>
          <Logo size={34} />
          <span className="side-brand-text">
            <span className="side-name">ClickTrace</span>
            <span className="side-tag">local trace memory</span>
          </span>
        </button>

        <nav className="side-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const active = route.page === item.page || (item.page === 'overview' && route.page === 'journey');
            return (
              <button
                type="button"
                key={item.page}
                className={`nav-item${active ? ' active' : ''}`}
                onClick={() => navigate(item.path)}
                aria-current={active ? 'page' : undefined}
              >
                <Icon name={item.icon} size={17} />
                <span>{item.label}</span>
                {item.page === 'search' && <kbd className="nav-kbd">/</kbd>}
              </button>
            );
          })}
        </nav>

        <div className="side-spacer" />

        <div className="track-card">
          <div className="track-row">
            <span className={`track-dot${settings.trackingEnabled ? ' on' : ' off'}`} />
            <span className="track-label">{settings.trackingEnabled ? 'Recording' : 'Paused'}</span>
          </div>
          <p className="track-text">
            {settings.trackingEnabled
              ? 'New pages are linked into journeys on this device.'
              : 'Nothing new is recorded while tracking is paused.'}
          </p>
          <button type="button" className="btn sm full" onClick={toggleTracking} disabled={!loaded}>
            <Icon name={settings.trackingEnabled ? 'pause' : 'play'} size={13} />
            {settings.trackingEnabled ? 'Pause tracking' : 'Resume tracking'}
          </button>
        </div>

        <div className="side-foot">
          <Icon name="shield" size={13} />
          Local only · no network calls
        </div>
      </aside>

      <main className="main" ref={mainRef}>
        <div className="page" key={routeKey}>
          {route.page === 'overview' && (
            <Overview journeys={data.journeys} visits={data.visits} loading={data.loading} />
          )}
          {route.page === 'explore' && (
            <Explore journeys={data.journeys} visits={data.visits} loading={data.loading} />
          )}
          {route.page === 'search' && (
            <SearchPage journeys={data.journeys} visits={data.visits} params={route.params} />
          )}
          {route.page === 'journey' && (
            <JourneyDetail
              journeyId={route.journeyId ?? 0}
              journeys={data.journeys}
              visits={data.visits}
              loading={data.loading}
              reload={data.reload}
            />
          )}
          {route.page === 'settings' && (
            <SettingsPage
              journeys={data.journeys}
              visits={data.visits}
              settings={settings}
              loaded={loaded}
              updateSettings={update}
              reload={data.reload}
            />
          )}
        </div>
      </main>
    </div>
  );
}
