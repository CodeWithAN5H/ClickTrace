export function formatRelativeTime(ts: number, now: number = Date.now()): string {
  const diff = now - ts;
  if (diff < 0) return 'just now';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(ts: number): string {
  return `${formatDate(ts)} · ${formatClock(ts)}`;
}

export function formatDayGroup(ts: number, now: number = Date.now()): string {
  const start = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const today = start(now);
  const day = start(ts);
  if (day === today) return 'Today';
  if (day === today - 86_400_000) return 'Yesterday';
  return new Date(ts).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.round((ms % 3_600_000) / 60_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString();
}

const MONOGRAM_PALETTE = [
  { fg: '#8ce0c8', bg: 'rgba(140, 224, 200, 0.13)', border: 'rgba(140, 224, 200, 0.30)' },
  { fg: '#a9b6ff', bg: 'rgba(169, 182, 255, 0.13)', border: 'rgba(169, 182, 255, 0.30)' },
  { fg: '#f0b35e', bg: 'rgba(240, 179, 94, 0.13)', border: 'rgba(240, 179, 94, 0.30)' },
  { fg: '#f29bb5', bg: 'rgba(242, 155, 181, 0.13)', border: 'rgba(242, 155, 181, 0.30)' },
  { fg: '#8fd3f4', bg: 'rgba(143, 211, 244, 0.13)', border: 'rgba(143, 211, 244, 0.30)' },
  { fg: '#c5a8f5', bg: 'rgba(197, 168, 245, 0.13)', border: 'rgba(197, 168, 245, 0.30)' },
  { fg: '#b7d98a', bg: 'rgba(183, 217, 138, 0.13)', border: 'rgba(183, 217, 138, 0.30)' },
];

export function domainColor(domain: string): { fg: string; bg: string; border: string } {
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_PALETTE[hash % MONOGRAM_PALETTE.length];
}

export function monogramLetter(domain: string): string {
  if (!domain) return '?';
  const clean = domain.replace(/^www\./, '');
  const first = clean[0];
  return first ? first.toUpperCase() : '?';
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + '…';
}

export const SEARCH_ENGINE_DOMAINS = [
  'google.com',
  'bing.com',
  'duckduckgo.com',
  'search.brave.com',
  'startpage.com',
  'ecosia.org',
  'search.yahoo.com',
  'yandex.com',
  'kagi.com',
  'youtube.com',
  'reddit.com',
];

export function domainCategory(domain: string): 'search' | 'code' | 'forum' | 'web' {
  const d = domain.toLowerCase();
  if (
    /(^|\.)google\./.test(d) ||
    /(^|\.)bing\.com$/.test(d) ||
    /(^|\.)duckduckgo\.com$/.test(d) ||
    d === 'search.brave.com' ||
    d === 'startpage.com' ||
    d === 'search.yahoo.com' ||
    /(^|\.)yandex\./.test(d) ||
    d === 'kagi.com' ||
    d === 'ecosia.org' ||
    d === 'ecosia.com'
  ) {
    return 'search';
  }
  if (
    /(^|\.)github\.com$/.test(d) ||
    /(^|\.)gitlab\.com$/.test(d) ||
    /(^|\.)npmjs\.com$/.test(d) ||
    d === 'pypi.org' ||
    d === 'crates.io' ||
    /(^|\.)stackoverflow\.com$/.test(d) ||
    /(^|\.)stackexchange\.com$/.test(d) ||
    d === 'developer.mozilla.org' ||
    /(^|\.)readthedocs\.io$/.test(d) ||
    /(^|\.)readthedocs\.org$/.test(d) ||
    /(^|\.)vercel\.app$/.test(d)
  ) {
    return 'code';
  }
  if (
    /(^|\.)reddit\.com$/.test(d) ||
    d === 'news.ycombinator.com' ||
    /(^|\.)discourse\./.test(d) ||
    /(^|\.)dev\.to$/.test(d) ||
    /(^|\.)lobste\.rs$/.test(d)
  ) {
    return 'forum';
  }
  return 'web';
}

export const CATEGORY_COLORS: Record<string, string> = {
  search: '#f0b35e',
  code: '#8ce0c8',
  forum: '#c5a8f5',
  web: '#8fd3f4',
};
