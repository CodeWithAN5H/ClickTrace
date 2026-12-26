import { describe, expect, it } from 'vitest';
import {
  buildSearchIndex,
  lightStem,
  parseTimePhrase,
  queryTokens,
  searchJourneys,
} from '../src/lib/search';
import type { JourneyRecord, VisitRecord } from '../src/lib/types';

const DAY = 86_400_000;
const NOW = new Date('2026-12-26T12:00:00Z').getTime();

function makeVisit(overrides: Partial<VisitRecord>): VisitRecord {
  return {
    id: 1,
    url: 'https://example.com/',
    normalizedUrl: 'https://example.com',
    title: 'Example',
    domain: 'example.com',
    timestamp: NOW - DAY,
    lastVisitedAt: NOW - DAY,
    tabId: 1,
    sessionId: 'test',
    navigationType: 'link',
    qualifiers: [],
    source: 'webNavigation',
    isRedirect: false,
    isReload: false,
    referrerSource: 'none',
    visitCount: 1,
    ...overrides,
  };
}

function makeJourney(overrides: Partial<JourneyRecord>): JourneyRecord {
  return {
    id: 1,
    createdAt: NOW - DAY,
    startTime: NOW - DAY,
    endTime: NOW - DAY,
    updatedAt: NOW - DAY,
    visitIds: [1],
    domains: ['example.com'],
    entryDomain: 'example.com',
    destinationDomain: 'example.com',
    title: 'Example',
    linkedVisits: 0,
    visitCount: 1,
    confidence: 1,
    crossDomain: false,
    ...overrides,
  };
}

function fixture(): { journeys: JourneyRecord[]; visits: VisitRecord[] } {
  const visits: VisitRecord[] = [
    // Journey 1: Google -> Reddit thread -> GitHub repo -> docs
    makeVisit({
      id: 101, journeyId: 1, domain: 'google.com', url: 'https://www.google.com/search?q=flask+python+reddit+tutorial',
      title: 'flask python reddit tutorial - Google Search', searchQuery: 'flask python reddit tutorial', searchEngine: 'Google',
      navigationType: 'typed', timestamp: NOW - 2 * DAY, referrerSource: 'none',
    }),
    makeVisit({
      id: 102, journeyId: 1, domain: 'reddit.com', url: 'https://www.reddit.com/r/flask/comments/abc/best_flask_tutorial/',
      title: 'Best Flask tutorial for Python beginners? : r/flask', navigationType: 'link', timestamp: NOW - 2 * DAY + 20_000,
      referrerVisitId: 101, referrerSource: 'same-tab',
    }),
    makeVisit({
      id: 103, journeyId: 1, domain: 'github.com', url: 'https://github.com/pallets/flask',
      title: 'pallets/flask: The Python micro framework for building web applications',
      navigationType: 'link', timestamp: NOW - 2 * DAY + 60_000, referrerVisitId: 102, referrerSource: 'same-tab',
    }),
    makeVisit({
      id: 104, journeyId: 1, domain: 'flask.palletsprojects.com', url: 'https://flask.palletsprojects.com/en/stable/tutorial/',
      title: 'Tutorial — Flask Documentation', navigationType: 'link', timestamp: NOW - 2 * DAY + 90_000,
      referrerVisitId: 103, referrerSource: 'same-tab',
    }),

    // Journey 2: password manager comparison, 2 days ago
    makeVisit({
      id: 201, journeyId: 2, domain: 'privacy-tools.example', url: 'https://privacy-tools.example/best-password-managers',
      title: 'Best password managers compared for 2026', navigationType: 'typed', timestamp: NOW - 2 * DAY,
    }),
    makeVisit({
      id: 202, journeyId: 2, domain: 'bitwarden.com', url: 'https://bitwarden.com/products/personal/',
      title: 'Bitwarden Personal — Password Manager', navigationType: 'link', timestamp: NOW - 2 * DAY + 30_000,
      referrerVisitId: 201, referrerSource: 'same-tab',
    }),

    // Journey 3: old unrelated cooking page (40 days ago)
    makeVisit({
      id: 301, journeyId: 3, domain: 'recipes.example', url: 'https://recipes.example/sourdough-bread',
      title: 'Simple sourdough bread recipe', navigationType: 'typed', timestamp: NOW - 40 * DAY,
    }),
  ];

  const journeys: JourneyRecord[] = [
    makeJourney({
      id: 1, title: 'Search: flask python reddit tutorial', searchQuery: 'flask python reddit tutorial', searchEngine: 'Google',
      visitIds: [101, 102, 103, 104], domains: ['google.com', 'reddit.com', 'github.com', 'flask.palletsprojects.com'],
      entryDomain: 'google.com', destinationDomain: 'flask.palletsprojects.com', visitCount: 4, linkedVisits: 3,
      startTime: NOW - 2 * DAY, endTime: NOW - 2 * DAY + 90_000, crossDomain: true,
    }),
    makeJourney({
      id: 2, title: 'Bitwarden Personal — Password Manager', visitIds: [201, 202], domains: ['privacy-tools.example', 'bitwarden.com'],
      entryDomain: 'privacy-tools.example', destinationDomain: 'bitwarden.com', visitCount: 2, linkedVisits: 1,
      startTime: NOW - 2 * DAY, endTime: NOW - 2 * DAY + 30_000, crossDomain: true,
    }),
    makeJourney({
      id: 3, title: 'Simple sourdough bread recipe', visitIds: [301], domains: ['recipes.example'],
      entryDomain: 'recipes.example', destinationDomain: 'recipes.example', visitCount: 1,
      startTime: NOW - 40 * DAY, endTime: NOW - 40 * DAY,
    }),
  ];
  return { journeys, visits };
}

describe('tokenization and stemming', () => {
  it('removes filler words from queries', () => {
    expect(queryTokens('That tutorial I found on Reddit')).toEqual(['tutorial', 'reddit']);
    expect(queryTokens('The GitHub project about Flutter')).toEqual(['github', 'project', 'flutter']);
    expect(queryTokens('A website about password managers I visited last week')).toEqual([
      'password',
      'managers',
    ]);
  });

  it('applies light stemming', () => {
    expect(lightStem('tutorials')).toBe('tutorial');
    expect(lightStem('managers')).toBe('manager');
    expect(lightStem('libraries')).toBe('library');
    expect(lightStem('building')).toBe('build');
    expect(lightStem('password')).toBe('password');
  });
});

describe('time phrase parsing', () => {
  it('parses last week into a 7 day range', () => {
    const parsed = parseTimePhrase('A website about password managers I visited last week', NOW);
    expect(parsed.range?.label).toBe('Last 7 days');
    expect(parsed.range?.from).toBe(NOW - 7 * DAY);
    expect(parsed.query).not.toMatch(/last week/i);
    expect(parsed.query).toMatch(/password managers/i);
  });

  it('parses relative day counts', () => {
    const parsed = parseTimePhrase('rust async in the past 3 days', NOW);
    expect(parsed.range?.label).toBe('Last 3 days');
    expect(parsed.range?.from).toBe(NOW - 3 * DAY);
  });

  it('parses today, yesterday and recently', () => {
    expect(parseTimePhrase('github today', NOW).range?.label).toBe('Today');
    expect(parseTimePhrase('github yesterday', NOW).range?.label).toBe('Yesterday');
    expect(parseTimePhrase('github recently', NOW).range?.label).toBe('Last 14 days');
    expect(parseTimePhrase('github project', NOW).range).toBeUndefined();
  });
});

describe('local search engine', () => {
  const { journeys, visits } = fixture();
  const index = buildSearchIndex(journeys, visits);

  it('finds a journey from a description of how it was discovered', () => {
    const response = searchJourneys(index, {
      query: 'That tutorial I found on Reddit',
      now: NOW,
    });
    expect(response.results.length).toBeGreaterThan(0);
    expect(response.results[0].journey.id).toBe(1);
    expect(response.terms).toEqual(['tutorial', 'reddit']);
    expect(response.results[0].reasons).toContain('Page title');
    expect(response.results[0].matchedTerms).toEqual(expect.arrayContaining(['tutorial', 'reddit']));
    // Should not return the unrelated sourdough journey.
    expect(response.results.some((r) => r.journey.id === 3)).toBe(false);
  });

  it('ranks the GitHub/Python journey first for a topic query', () => {
    const response = searchJourneys(index, { query: 'The GitHub project about Python', now: NOW });
    expect(response.results[0].journey.id).toBe(1);
    expect(response.results[0].reasons).toEqual(expect.arrayContaining(['Page title']));
  });

  it('handles a descriptive query with a time phrase', () => {
    const response = searchJourneys(index, {
      query: 'A website about password managers I visited last week',
      now: NOW,
    });
    expect(response.timeRange?.label).toBe('Last 7 days');
    expect(response.results[0].journey.id).toBe(2);

    // 40 days old journey is excluded by "last week".
    const all = searchJourneys(index, { query: 'sourdough bread recipe', now: NOW });
    expect(all.results[0].journey.id).toBe(3);
    const recent = searchJourneys(index, { query: 'sourdough bread recipe last week', now: NOW });
    expect(recent.results.some((r) => r.journey.id === 3)).toBe(false);
  });

  it('supports prefix matching', () => {
    const response = searchJourneys(index, { query: 'pass', now: NOW });
    expect(response.results.some((r) => r.journey.id === 2)).toBe(true);
  });

  it('supports typo tolerance with fuzzy matching', () => {
    const response = searchJourneys(index, { query: 'gihub', now: NOW });
    expect(response.results.some((r) => r.journey.id === 1)).toBe(true);
  });

  it('supports alias matching for descriptive words', () => {
    const response = searchJourneys(index, { query: 'discussion', now: NOW });
    expect(response.results.some((r) => r.journey.id === 1)).toBe(true);
    const response2 = searchJourneys(index, { query: 'documentation', now: NOW });
    expect(response2.results[0].journey.id).toBe(1);
  });

  it('filters by domain and explicit time range', () => {
    const byDomain = searchJourneys(index, { query: 'github', domain: 'reddit.com', now: NOW });
    expect(byDomain.results.some((r) => r.journey.id === 1)).toBe(true);
    expect(byDomain.results.some((r) => r.journey.id === 2)).toBe(false);

    const recentOnly = searchJourneys(index, {
      query: 'flask',
      from: NOW - 24 * 60 * 60 * 1000,
      to: NOW,
      now: NOW,
    });
    expect(recentOnly.results.length).toBe(0);
  });

  it('returns journeys newest first when the query is empty', () => {
    const response = searchJourneys(index, { query: '', now: NOW });
    expect(response.results.map((r) => r.journey.id)).toEqual([1, 2, 3]);
  });

  it('does not invent semantic matches for unrelated words', () => {
    const response = searchJourneys(index, { query: 'quantum refrigerator orchestra', now: NOW });
    expect(response.results.length).toBe(0);
  });

  it('exposes matched visits for highlighting', () => {
    const response = searchJourneys(index, { query: 'sourdough', now: NOW });
    const result = response.results.find((r) => r.journey.id === 3)!;
    expect(result.matchedVisits[0].visitId).toBe(301);
    expect(result.matchedVisits[0].matchedTerms).toContain('sourdough');
  });
});
