import { useEffect, useState } from 'react';

export type PageName = 'overview' | 'explore' | 'search' | 'settings' | 'journey';

export interface Route {
  page: PageName;
  journeyId?: number;
  params: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const params = new URLSearchParams(queryPart);
  const segments = pathPart.split('/').filter(Boolean);
  switch (segments[0]) {
    case 'explore':
      return { page: 'explore', params };
    case 'search':
      return { page: 'search', params };
    case 'settings':
      return { page: 'settings', params };
    case 'journey': {
      const id = Number(segments[1]);
      if (Number.isFinite(id) && id > 0) return { page: 'journey', journeyId: id, params };
      return { page: 'overview', params };
    }
    default:
      return { page: 'overview', params };
  }
}

export function buildHash(path: string, params?: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') search.set(key, value);
    }
  }
  const qs = search.toString();
  return `#/${path.replace(/^\//, '')}${qs ? `?${qs}` : ''}`;
}

export function navigate(to: string): void {
  const hash = to.startsWith('#') ? to : buildHash(to);
  if (window.location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = hash;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
