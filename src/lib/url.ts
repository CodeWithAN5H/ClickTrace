import type { NavigationType } from './types';

const TRACKING_PARAM_PATTERNS = [
  /^utm_/i,
  /^fbclid$/i,
  /^gclid$/i,
  /^dclid$/i,
  /^msclkid$/i,
  /^mc_cid$/i,
  /^mc_eid$/i,
  /^igshid$/i,
  /^yclid$/i,
  /^_hsenc$/i,
  /^_hsmi$/i,
];

export function isValidTrackableUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('chrome-extension://') || url.startsWith('moz-extension://')) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Normalized URL used only for dedupe and back/forward matching.
 * Lowercases host, removes fragment and common tracking parameters, sorts query keys,
 * removes trailing slashes.
 */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    const kept: [string, string][] = [];
    u.searchParams.forEach((value, key) => {
      if (!TRACKING_PARAM_PATTERNS.some((re) => re.test(key))) kept.push([key, value]);
    });
    kept.sort((a, b) => a[0].localeCompare(b[0]));
    const sp = new URLSearchParams();
    for (const [k, v] of kept) sp.append(k, v);
    const search = sp.toString();
    let path = u.pathname || '/';
    if (path.length > 1) path = path.replace(/\/+$/, '');
    if (path === '/') path = '';
    return `${u.protocol}//${u.host}${path}${search ? '?' + search : ''}`;
  } catch {
    return url.trim();
  }
}

export function stripHash(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

export function hashOnlyChange(a: string, b: string): boolean {
  return normalizeUrl(a) === normalizeUrl(b) && a !== b;
}

interface SearchEngineDef {
  name: string;
  hosts: string[];
  hostPattern?: RegExp;
  path?: RegExp;
  param: string;
}

const SEARCH_ENGINES: SearchEngineDef[] = [
  { name: 'Google', hosts: [], hostPattern: /(^|\.)google\.[a-z.]+$/, path: /^\/search\b/, param: 'q' },
  { name: 'Bing', hosts: ['bing.com'], path: /^\/search\b/, param: 'q' },
  { name: 'DuckDuckGo', hosts: ['duckduckgo.com'], param: 'q' },
  { name: 'Brave Search', hosts: ['search.brave.com'], path: /^\/search\b/, param: 'q' },
  { name: 'Startpage', hosts: ['startpage.com'], path: /\/search\b/, param: 'query' },
  { name: 'Ecosia', hosts: ['ecosia.org', 'ecosia.com'], path: /^\/search\b/, param: 'q' },
  { name: 'Yahoo', hosts: ['search.yahoo.com'], path: /^\/search\b/, param: 'p' },
  { name: 'Yandex', hosts: [], hostPattern: /(^|\.)yandex\.[a-z.]+$/, path: /^\/search\b/, param: 'text' },
  { name: 'Kagi', hosts: ['kagi.com'], path: /^\/search\b/, param: 'q' },
  { name: 'YouTube', hosts: ['youtube.com', 'm.youtube.com'], path: /^\/results\b/, param: 'search_query' },
  { name: 'Reddit', hosts: ['reddit.com', 'old.reddit.com'], path: /^\/search\b/, param: 'q' },
  { name: 'GitHub', hosts: ['github.com'], path: /^\/search\b/, param: 'q' },
  { name: 'Stack Overflow', hosts: ['stackoverflow.com'], path: /^\/search\b/, param: 'q' },
  { name: 'npm', hosts: ['npmjs.com'], path: /^\/search\b/, param: 'q' },
  { name: 'PyPI', hosts: ['pypi.org'], path: /^\/search\b/, param: 'q' },
];

export interface SearchQuery {
  engine: string;
  query: string;
}

export function extractSearch(url: string): SearchQuery | null {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    for (const def of SEARCH_ENGINES) {
      const hostMatches = def.hostPattern ? def.hostPattern.test(host) : def.hosts.includes(host);
      if (!hostMatches) continue;
      if (def.path && !def.path.test(u.pathname)) continue;
      const value = u.searchParams.get(def.param);
      if (value && value.trim().length > 0) {
        return { engine: def.name, query: value.trim().slice(0, 160) };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeTransition(
  transitionType: string,
  qualifiers: string[],
): NavigationType {
  if (qualifiers.includes('forward_back')) {
    // Keep the underlying type for display; caller handles back/forward separately.
  }
  switch (transitionType) {
    case 'link':
    case 'typed':
    case 'auto_bookmark':
    case 'auto_subframe':
    case 'manual_subframe':
    case 'generated':
    case 'auto_toplevel':
    case 'form_submit':
    case 'reload':
    case 'keyword':
    case 'keyword_generated':
      return transitionType;
    default:
      return 'unknown';
  }
}

export function normalizeDomainInput(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split('/')[0].split('?')[0].split('#')[0];
  value = value.replace(/:\d+$/, '');
  value = value.replace(/^www\./, '');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(value)) {
    return null;
  }
  return value;
}

export function isExcludedDomain(domain: string, excluded: string[]): boolean {
  if (!domain) return false;
  const d = domain.toLowerCase().replace(/^www\./, '');
  return excluded.some((raw) => {
    const ex = raw.toLowerCase().replace(/^www\./, '');
    return ex.length > 0 && (d === ex || d.endsWith('.' + ex));
  });
}

export function isMeaningfulTitle(title: string | undefined | null): title is string {
  if (!title) return false;
  const t = title.trim();
  if (!t) return false;
  const lower = t.toLowerCase();
  // Titles that are just a URL or a browser internal page are replaced later by tabs.onUpdated.
  if (/^(chrome|edge|about|chrome-extension|devtools):/.test(lower)) return false;
  return true;
}

export function displayUrl(url: string, max = 72): string {
  try {
    const u = new URL(url);
    const withoutProtocol = `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}${u.search}`;
    return withoutProtocol.length > max ? withoutProtocol.slice(0, max - 1) + '…' : withoutProtocol;
  } catch {
    return url.length > max ? url.slice(0, max - 1) + '…' : url;
  }
}
