import type { JourneyRecord, VisitRecord } from './types';
import { getDomain } from './url';

// ---------------------------------------------------------------------------
// Text normalization and tokenization
// ---------------------------------------------------------------------------

export function normalizeText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'that', 'this', 'these', 'those', 'and', 'or', 'but', 'if', 'then', 'so',
  'i', 'me', 'my', 'mine', 'myself', 'we', 'us', 'our', 'ours', 'you', 'your', 'yours',
  'it', 'its', 'they', 'them', 'their', 'he', 'she', 'his', 'her',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'as', 'into', 'onto', 'through',
  'via', 'per', 'than', 'about', 'around', 'over', 'under', 'up', 'down', 'out', 'off',
  'found', 'find', 'finding', 'discovered', 'discover', 'discovering', 'came', 'come', 'across',
  'saw', 'seen', 'see', 'visited', 'visit', 'visiting', 'browsed', 'browsing', 'browse',
  'page', 'pages', 'website', 'websites', 'site', 'sites', 'web', 'internet', 'online',
  'thing', 'things', 'something', 'anything', 'stuff', 'one', 'ones', 'some', 'any',
  'last', 'past', 'previous', 'ago', 'week', 'weeks', 'today', 'yesterday', 'month', 'months',
  'year', 'years', 'day', 'days', 'hour', 'hours', 'time', 'when', 'where', 'how', 'what',
  'which', 'who', 'remember', 'remembered', 'looking', 'searched', 'searching', 'had', 'have',
  'has', 'just', 'very', 'really', 'also', 'can', 'could', 'would', 'should', 'will', 'not',
  'no', 'yes', 'all', 'more', 'most', 'other', 'another', 'there', 'here', 'like', 'i\'m',
]);

const TLD_STOP = new Set(['com', 'org', 'net', 'edu', 'gov', 'co', 'www', 'html', 'htm', 'php', 'index']);

const SPLIT_RE = /[^a-z0-9]+/g;

function splitCamel(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

/** Light, conservative stemmer. Good enough for English plurals and common endings. */
export function lightStem(token: string): string {
  let t = token;
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3);
  else if (t.length > 5 && t.endsWith('ed')) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
  return t;
}

export function rawTokens(input: string): string[] {
  if (!input) return [];
  return normalizeText(input)
    .split(SPLIT_RE)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && t.length <= 48);
}

/** Index-side tokens: plain tokens plus camelCase-separated variants (e.g. getUserById). */
function indexTokens(input: string): string[] {
  if (!input) return [];
  const base = rawTokens(input);
  const camel = normalizeText(splitCamel(input))
    .split(SPLIT_RE)
    .filter((t) => t.length >= 2 && t.length <= 48);
  if (camel.length === base.length && camel.every((t, i) => t === base[i])) return base;
  const seen = new Set(base);
  for (const t of camel) seen.add(t);
  return Array.from(seen);
}

export function queryTokens(input: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens(input)) {
    if (STOP_WORDS.has(tok)) continue;
    if (TLD_STOP.has(tok)) continue;
    if (seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alias groups: heuristics for descriptive queries, not semantic AI.
// ---------------------------------------------------------------------------

const ALIAS_GROUPS: string[][] = [
  ['forum', 'forums', 'discussion', 'discussions', 'thread', 'threads', 'community', 'reddit', 'hackernews', 'hacker', 'ycombinator', 'discourse', 'stackexchange', 'stackoverflow', 'stack'],
  ['tutorial', 'tutorials', 'guide', 'guides', 'howto', 'how', 'walkthrough', 'learn', 'learning', 'course', 'courses', 'lesson', 'academy'],
  ['docs', 'documentation', 'doc', 'reference', 'api', 'manual', 'readthedocs', 'devdocs', 'mdn'],
  ['repo', 'repos', 'repository', 'repositories', 'github', 'gitlab', 'source', 'codebase'],
  ['code', 'coding', 'programming', 'developer', 'development', 'software', 'engineering'],
  ['video', 'videos', 'youtube', 'vimeo', 'watch', 'clip', 'stream', 'streaming'],
  ['news', 'article', 'articles', 'blog', 'blogs', 'post', 'posts', 'story'],
  ['package', 'packages', 'library', 'libraries', 'lib', 'npm', 'pypi', 'crates', 'module', 'dependency', 'dependencies'],
  ['search', 'google', 'bing', 'duckduckgo', 'engine'],
  ['shopping', 'shop', 'store', 'buy', 'price', 'amazon', 'product', 'products'],
  ['paper', 'papers', 'research', 'arxiv', 'study', 'journal'],
  ['image', 'images', 'photo', 'photos', 'picture', 'pictures', 'gallery', 'flickr', 'unsplash'],
  ['music', 'song', 'songs', 'spotify', 'album', 'playlist'],
  ['job', 'jobs', 'career', 'hiring', 'linkedin', 'indeed', 'recruiting'],
  ['file', 'files', 'drive', 'dropbox', 'document', 'documents', 'pdf'],
  ['wiki', 'wikipedia', 'encyclopedia'],
];

const ALIAS_LOOKUP = new Map<string, Set<string>>();
for (const group of ALIAS_GROUPS) {
  const set = new Set(group);
  for (const member of group) {
    const existing = ALIAS_LOOKUP.get(member);
    if (existing) group.forEach((t) => existing.add(t));
    else ALIAS_LOOKUP.set(member, set);
  }
}

export function aliasExpansions(term: string): Set<string> | undefined {
  return ALIAS_LOOKUP.get(term) ?? ALIAS_LOOKUP.get(lightStem(term));
}

// ---------------------------------------------------------------------------
// Time phrase parsing for natural-language queries
// ---------------------------------------------------------------------------

export interface TimeRange {
  from?: number;
  to?: number;
  label: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function parseTimePhrase(
  query: string,
  now: number = Date.now(),
): { query: string; range?: TimeRange; matched?: string } {
  return parseTimePhraseInternal(query, now);
}

function parseTimePhraseInternal(query: string, now: number): { query: string; range?: TimeRange; matched?: string } {
  const rules: {
    re: RegExp;
    range: (m: RegExpMatchArray) => TimeRange;
  }[] = [
    {
      re: /\b(?:in\s+the\s+)?(?:last|past)\s+(\d+)\s+(day|days|week|weeks|month|months)\b/i,
      range: (m) => {
        const n = Math.max(1, Math.min(3650, parseInt(m[1], 10)));
        const unit = m[2].toLowerCase();
        const days = unit.startsWith('day') ? n : unit.startsWith('week') ? n * 7 : n * 30;
        return { from: now - days * DAY_MS, to: now, label: `Last ${n} ${unit}` };
      },
    },
    {
      re: /\b(?:in\s+the\s+)?(?:last|past|this)\s+week\b/i,
      range: () => ({ from: now - 7 * DAY_MS, to: now, label: 'Last 7 days' }),
    },
    {
      re: /\b(?:in\s+the\s+)?(?:last|past|this)\s+month\b/i,
      range: () => ({ from: now - 30 * DAY_MS, to: now, label: 'Last 30 days' }),
    },
    {
      re: /\b(?:in\s+the\s+)?(?:last|past|this)\s+year\b/i,
      range: () => ({ from: now - 365 * DAY_MS, to: now, label: 'Last year' }),
    },
    {
      re: /\byesterday\b/i,
      range: () => ({ from: startOfDay(now) - DAY_MS, to: startOfDay(now), label: 'Yesterday' }),
    },
    {
      re: /\btoday\b/i,
      range: () => ({ from: startOfDay(now), to: now, label: 'Today' }),
    },
    {
      re: /\brecently\b/i,
      range: () => ({ from: now - 14 * DAY_MS, to: now, label: 'Last 14 days' }),
    },
  ];

  for (const rule of rules) {
    const m = query.match(rule.re);
    if (m) {
      const cleaned = query.replace(rule.re, ' ').replace(/\s+/g, ' ').trim();
      return { query: cleaned, range: rule.range(m), matched: m[0] };
    }
  }
  return { query };
}

// ---------------------------------------------------------------------------
// Index building
// ---------------------------------------------------------------------------

export interface SearchDoc {
  journey: JourneyRecord;
  visits: VisitRecord[];
  /** Combined token weights, including stemmed variants. */
  terms: Map<string, number>;
  tokens: string[];
  fields: {
    search: Map<string, number>;
    title: Map<string, number>;
    domain: Map<string, number>;
    url: Map<string, number>;
  };
  visitTerms: Map<number, Map<string, number>>;
  phraseText: string;
}

export interface SearchIndex {
  docs: SearchDoc[];
  builtAt: number;
}

function addTokens(target: Map<string, number>, text: string, weight: number, opts?: { urls?: boolean }): void {
  let source = text;
  if (opts?.urls) {
    try {
      source = decodeURIComponent(text);
    } catch {
      source = text;
    }
  }
  for (const tok of indexTokens(source)) {
    if (STOP_WORDS.has(tok)) continue;
    if (TLD_STOP.has(tok)) continue;
    const prev = target.get(tok);
    if (prev === undefined || prev < weight) target.set(tok, weight);
    const stem = lightStem(tok);
    if (stem !== tok && stem.length >= 2) {
      const stemWeight = weight * 0.88;
      const prevStem = target.get(stem);
      if (prevStem === undefined || prevStem < stemWeight) target.set(stem, stemWeight);
    }
  }
}

function buildFieldMap(entries: { text: string; weight: number; urls?: boolean }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const e of entries) addTokens(map, e.text, e.weight, { urls: e.urls });
  return map;
}

function mergeMax(target: Map<string, number>, source: Map<string, number>): void {
  for (const [k, v] of source) {
    const prev = target.get(k);
    if (prev === undefined || prev < v) target.set(k, v);
  }
}

export function buildSearchIndex(journeys: JourneyRecord[], visits: VisitRecord[]): SearchIndex {
  const visitsByJourney = new Map<number, VisitRecord[]>();
  for (const v of visits) {
    if (v.journeyId === undefined) continue;
    const list = visitsByJourney.get(v.journeyId);
    if (list) list.push(v);
    else visitsByJourney.set(v.journeyId, [v]);
  }

  const docs: SearchDoc[] = [];
  for (const journey of journeys) {
    if (journey.id === undefined) continue;
    const list = (visitsByJourney.get(journey.id) ?? []).sort(
      (a, b) => a.timestamp - b.timestamp || (a.id ?? 0) - (b.id ?? 0),
    );
    if (list.length === 0) continue;

    const searchEntries: { text: string; weight: number }[] = [];
    const titleEntries: { text: string; weight: number }[] = [];
    const domainEntries: { text: string; weight: number }[] = [];
    const urlEntries: { text: string; weight: number; urls?: boolean }[] = [];
    const visitTerms = new Map<number, Map<string, number>>();
    const phraseParts: string[] = [];

    if (journey.searchQuery) {
      searchEntries.push({ text: journey.searchQuery, weight: 4.2 });
      phraseParts.push(journey.searchQuery);
    }
    for (const v of list) {
      const vSearch: { text: string; weight: number }[] = [];
      const vTitle: { text: string; weight: number }[] = [];
      const vDomain: { text: string; weight: number }[] = [];
      const vUrl: { text: string; weight: number; urls?: boolean }[] = [];

      if (v.searchQuery) {
        vSearch.push({ text: v.searchQuery, weight: 4.2 });
        phraseParts.push(v.searchQuery);
      }
      if (v.title) {
        vTitle.push({ text: v.title, weight: 3.0 });
        phraseParts.push(v.title);
      }
      const domain = v.domain || getDomain(v.url);
      if (domain) {
        vDomain.push({ text: domain.replace(/\./g, ' '), weight: 3.2 });
        phraseParts.push(domain);
      }
      if (v.url) {
        try {
          const u = new URL(v.url);
          const pathText = `${u.pathname.replace(/[/_-]+/g, ' ')} ${u.search}`;
          vUrl.push({ text: pathText, weight: 1.5, urls: true });
        } catch {
          vUrl.push({ text: v.url, weight: 1.2, urls: true });
        }
      }

      searchEntries.push(...vSearch);
      titleEntries.push(...vTitle);
      domainEntries.push(...vDomain);
      urlEntries.push(...vUrl);

      const combined = new Map<string, number>();
      for (const entry of [...vSearch, ...vTitle, ...vDomain, ...vUrl]) {
        addTokens(combined, entry.text, entry.weight, {
          urls: 'urls' in entry ? (entry as { urls?: boolean }).urls : undefined,
        });
      }
      if (v.id !== undefined) visitTerms.set(v.id, combined);
    }

    const fields = {
      search: buildFieldMap(searchEntries),
      title: buildFieldMap(titleEntries),
      domain: buildFieldMap(domainEntries),
      url: buildFieldMap(urlEntries),
    };
    const terms = new Map<string, number>();
    mergeMax(terms, fields.search);
    mergeMax(terms, fields.title);
    mergeMax(terms, fields.domain);
    mergeMax(terms, fields.url);

    docs.push({
      journey,
      visits: list,
      terms,
      tokens: Array.from(terms.keys()),
      fields,
      visitTerms,
      phraseText: normalizeText(phraseParts.join(' ')),
    });
  }

  return { docs, builtAt: Date.now() };
}

// ---------------------------------------------------------------------------
// Matching and scoring
// ---------------------------------------------------------------------------

export interface TermMatch {
  quality: number;
  weight: number;
}

function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const m = a.length;
  const n = b.length;
  let prev2 = new Array<number>(n + 1).fill(0);
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      // Damerau transposition of two adjacent letters (e.g. falsk -> flask).
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, prev2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const recycled = prev2;
    prev2 = prev;
    prev = curr;
    curr = recycled;
  }
  return prev[n];
}

export function matchTermInTerms(
  term: string,
  target: Map<string, number>,
  tokenList: string[],
  maxDist?: number,
): TermMatch | null {
  const consider = (best: TermMatch | null, quality: number, weight: number): TermMatch => {
    const candidate = { quality, weight };
    if (!best) return candidate;
    return candidate.quality * candidate.weight > best.quality * best.weight ? candidate : best;
  };

  let best: TermMatch | null = null;
  const stem = lightStem(term);
  const exactKeys = stem !== term ? [term, stem] : [term];
  for (const key of exactKeys) {
    const w = target.get(key);
    if (w !== undefined) best = consider(best, 1, w);
  }
  if (best) return best;

  if (term.length >= 3) {
    for (const [tok, w] of target) {
      if (tok.length > term.length && tok.startsWith(term)) best = consider(best, 0.82, w);
    }
    if (best) return best;
  }

  const expansions = aliasExpansions(term);
  if (expansions) {
    for (const alias of expansions) {
      if (alias === term) continue;
      const w = target.get(alias) ?? target.get(lightStem(alias));
      if (w !== undefined) best = consider(best, 0.52, w);
      else if (alias.length >= 3) {
        for (const [tok, w2] of target) {
          if (tok.length > alias.length && tok.startsWith(alias)) {
            best = consider(best, 0.46, w2);
            break;
          }
        }
      }
    }
    if (best) return best;
  }

  if (term.length >= 5) {
    const dist = maxDist ?? (term.length >= 8 ? 2 : 1);
    for (const tok of tokenList) {
      if (Math.abs(tok.length - term.length) > dist) continue;
      if (tok.length < 3) continue;
      const d = boundedLevenshtein(term, tok, dist);
      if (d <= dist) {
        const w = target.get(tok) ?? 0;
        best = consider(best, d === 1 ? 0.56 : 0.42, w);
      }
    }
  }
  return best;
}

export interface SearchRequest {
  query: string;
  from?: number;
  to?: number;
  domain?: string;
  limit?: number;
  now?: number;
}

export interface VisitMatchInfo {
  visitId: number;
  matchedTerms: string[];
}

export interface SearchResult {
  journey: JourneyRecord;
  visits: VisitRecord[];
  score: number;
  normalizedScore: number;
  matchedTerms: string[];
  matchedVisits: VisitMatchInfo[];
  reasons: string[];
  snippetVisit?: VisitRecord;
}

export interface SearchResponse {
  results: SearchResult[];
  parsedQuery: string;
  terms: string[];
  timeRange?: TimeRange;
  totalMatches: number;
}

function domainMatches(journey: JourneyRecord, domain: string): boolean {
  const d = domain.toLowerCase().replace(/^www\./, '');
  if (!d) return true;
  return journey.domains.some((jd) => jd === d || jd.endsWith('.' + d) || d.endsWith('.' + jd));
}

function inTimeRange(journey: JourneyRecord, from?: number, to?: number): boolean {
  if (from !== undefined && journey.endTime < from) return false;
  if (to !== undefined && journey.startTime > to) return false;
  return true;
}

export function searchJourneys(index: SearchIndex, request: SearchRequest): SearchResponse {
  const now = request.now ?? Date.now();
  const time = parseTimePhrase(request.query ?? '', now);
  const parsedQuery = time.query;
  const terms = queryTokens(parsedQuery);
  const from = request.from ?? time.range?.from;
  const to = request.to ?? time.range?.to;
  const domainFilter = request.domain?.trim().toLowerCase().replace(/^www\./, '') ?? '';

  const candidates = index.docs.filter(
    (doc) => inTimeRange(doc.journey, from, to) && domainMatches(doc.journey, domainFilter),
  );

  if (terms.length === 0) {
    const sorted = [...candidates].sort((a, b) => b.journey.endTime - a.journey.endTime);
    const limit = request.limit ?? 50;
    return {
      results: sorted.slice(0, limit).map((doc) => ({
        journey: doc.journey,
        visits: doc.visits,
        score: 0,
        normalizedScore: 0,
        matchedTerms: [],
        matchedVisits: [],
        reasons: [],
        snippetVisit: doc.visits[doc.visits.length - 1],
      })),
      parsedQuery,
      terms,
      timeRange: time.range,
      totalMatches: sorted.length,
    };
  }

  interface Scored {
    doc: SearchDoc;
    score: number;
    matchedTerms: string[];
  }
  const scored: Scored[] = [];

  for (const doc of candidates) {
    let raw = 0;
    const matchedTerms: string[] = [];
    for (const term of terms) {
      const m = matchTermInTerms(term, doc.terms, doc.tokens);
      if (m) {
        raw += m.weight * m.quality;
        matchedTerms.push(term);
      }
    }
    if (matchedTerms.length === 0) continue;

    const coverage = matchedTerms.length / terms.length;
    let score = raw * (0.55 + 0.45 * coverage);
    if (coverage === 1) score += raw * 0.2;

    // Phrase bonus for adjacent query terms found together in titles/search query/domains.
    if (rawTokens(parsedQuery).length >= 2) {
      let phraseText = '';
      for (let i = 0; i < terms.length - 1; i++) {
        const pair = `${terms[i]} ${terms[i + 1]}`;
        if (doc.phraseText.includes(pair)) {
          phraseText = pair;
          break;
        }
      }
      if (phraseText) score += 2.2;
    }

    const ageDays = Math.max(0, (now - doc.journey.endTime) / DAY_MS);
    score *= 1 + 0.1 * Math.exp(-ageDays / 45);
    scored.push({ doc, score, matchedTerms });
  }

  scored.sort((a, b) => b.score - a.score || b.doc.journey.endTime - a.doc.journey.endTime);
  const topScore = scored[0]?.score ?? 0;
  const limit = request.limit ?? 50;

  const results: SearchResult[] = scored.slice(0, limit).map(({ doc, score, matchedTerms }) => {
    const matchedVisits: VisitMatchInfo[] = [];
    for (const visit of doc.visits) {
      if (visit.id === undefined) continue;
      const termsMap = doc.visitTerms.get(visit.id);
      if (!termsMap) continue;
      const tokenList = Array.from(termsMap.keys());
      const vMatched = matchedTerms.filter(
        (term) => matchTermInTerms(term, termsMap, tokenList) !== null,
      );
      if (vMatched.length > 0) matchedVisits.push({ visitId: visit.id, matchedTerms: vMatched });
    }

    const reasons = new Set<string>();
    const checkField = (field: Map<string, number>, label: string) => {
      for (const term of matchedTerms) {
        if (termMatchedSimple(term, field)) {
          reasons.add(label);
          break;
        }
      }
    };
    checkField(doc.fields.search, 'Search query');
    checkField(doc.fields.title, 'Page title');
    checkField(doc.fields.domain, 'Domain');
    checkField(doc.fields.url, 'URL path');

    // Show the step that matched the most query terms (later step wins ties).
    let snippetMatch: VisitMatchInfo | null = null;
    for (const match of matchedVisits) {
      if (!snippetMatch || match.matchedTerms.length >= snippetMatch.matchedTerms.length) {
        snippetMatch = match;
      }
    }
    const snippetVisit = snippetMatch
      ? doc.visits.find((v) => v.id === snippetMatch!.visitId)
      : doc.visits[doc.visits.length - 1];

    return {
      journey: doc.journey,
      visits: doc.visits,
      score,
      normalizedScore: topScore > 0 ? Math.round((score / topScore) * 100) / 100 : 0,
      matchedTerms,
      matchedVisits,
      reasons: Array.from(reasons),
      snippetVisit,
    };
  });

  return {
    results,
    parsedQuery,
    terms,
    timeRange: time.range,
    totalMatches: scored.length,
  };
}

function termMatchedSimple(term: string, field: Map<string, number>): boolean {
  const stem = lightStem(term);
  if (field.has(term) || field.has(stem)) return true;
  for (const key of field.keys()) {
    if (key.startsWith(term) || key.startsWith(stem)) return true;
  }
  return false;
}

export const EXAMPLE_QUERIES = [
  'That tutorial I found on Reddit',
  'The GitHub project about Python',
  'A website about password managers I visited last week',
];
