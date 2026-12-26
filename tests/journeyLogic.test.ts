import { describe, expect, it } from 'vitest';
import {
  appendVisitToJourney,
  createJourneyForVisit,
  decideJourney,
  JOURNEY_GAP_MS,
  labelForNav,
  MAX_JOURNEY_VISITS,
  recomputeJourneyFromVisits,
  stepDetail,
  type JourneySource,
} from '../src/lib/journeys';
import type { JourneyRecord, VisitRecord } from '../src/lib/types';

const BASE = 1_700_000_000_000;

function makeVisit(overrides: Partial<VisitRecord> = {}): VisitRecord {
  const domain = overrides.domain ?? 'example.com';
  return {
    id: 1,
    url: `https://${domain}/`,
    normalizedUrl: `https://${domain}`,
    title: 'Example title',
    domain,
    timestamp: BASE,
    lastVisitedAt: BASE,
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

function makeJourney(overrides: Partial<JourneyRecord> = {}): JourneyRecord {
  return {
    id: 10,
    createdAt: BASE,
    startTime: BASE,
    endTime: BASE,
    updatedAt: BASE,
    visitIds: [1],
    domains: ['example.com'],
    entryDomain: 'example.com',
    destinationDomain: 'example.com',
    title: 'Example title',
    linkedVisits: 0,
    visitCount: 1,
    confidence: 1,
    crossDomain: false,
    ...overrides,
  };
}

function source(visit: Partial<VisitRecord>, journey: Partial<JourneyRecord> | null): JourneySource {
  const v = makeVisit({ journeyId: journey ? journey.id ?? 10 : undefined, ...visit });
  return { visit: v, journey: journey ? makeJourney({ ...journey, visitIds: journey.visitIds ?? [v.id!] }) : null };
}

describe('decideJourney heuristics', () => {
  it('starts a new journey for a typed address', () => {
    const previous = source({ id: 1, journeyId: 10 }, { id: 10 });
    const decision = decideJourney({ navigationType: 'typed', previous, now: BASE + 1000 });
    expect(decision.mode).toBe('new');
    expect(decision.referrerSource).toBe('none');
    expect(decision.sourceVisitId).toBeUndefined();
  });

  it('appends a link from the previous page in the same tab', () => {
    const previous = source({ id: 1, journeyId: 10 }, { id: 10 });
    const decision = decideJourney({ navigationType: 'link', previous, now: BASE + 20_000 });
    expect(decision.mode).toBe('append');
    expect(decision.sourceVisitId).toBe(1);
    expect(decision.sourceJourneyId).toBe(10);
    expect(decision.referrerSource).toBe('same-tab');
  });

  it('appends a link opened in a new tab from the opener tab', () => {
    const opener = source({ id: 5, journeyId: 11 }, { id: 11 });
    const decision = decideJourney({ navigationType: 'link', previous: null, opener, now: BASE + 5_000 });
    expect(decision.mode).toBe('append');
    expect(decision.sourceVisitId).toBe(5);
    expect(decision.referrerSource).toBe('opener-tab');
  });

  it('keeps a client redirect attached to the previous journey', () => {
    const previous = source({ id: 1, journeyId: 10 }, { id: 10 });
    const decision = decideJourney({
      navigationType: 'typed',
      qualifiers: ['client_redirect'],
      previous,
      now: BASE + 2_000,
    });
    expect(decision.mode).toBe('append');
    expect(decision.reason).toMatch(/Redirect/i);
  });

  it('starts a new journey after a long inactivity gap but keeps the referrer', () => {
    const previous = source({ id: 1, journeyId: 10 }, { id: 10, endTime: BASE });
    const decision = decideJourney({
      navigationType: 'link',
      previous,
      now: BASE + JOURNEY_GAP_MS + 1,
    });
    expect(decision.mode).toBe('new');
    expect(decision.sourceVisitId).toBe(1);
    expect(decision.referrerSource).toBe('same-tab');
    expect(decision.reason).toMatch(/gap/i);
  });

  it('starts a new journey when the step limit is reached', () => {
    const visitIds = Array.from({ length: MAX_JOURNEY_VISITS }, (_, i) => i + 1);
    const previous = source({ id: 1, journeyId: 10 }, { id: 10, visitIds, visitCount: visitIds.length });
    const decision = decideJourney({ navigationType: 'link', previous, now: BASE + 1000 });
    expect(decision.mode).toBe('new');
    expect(decision.reason).toMatch(/limit/i);
  });

  it('starts a new journey without any source', () => {
    const decision = decideJourney({ navigationType: 'link', now: BASE });
    expect(decision.mode).toBe('new');
    expect(decision.referrerSource).toBe('none');
  });

  it('treats SPA history updates as a continuation', () => {
    const previous = source({ id: 1, journeyId: 10 }, { id: 10 });
    const decision = decideJourney({ navigationType: 'spa', isSpa: true, previous, now: BASE + 1000 });
    expect(decision.mode).toBe('append');
  });

  it('starts a new journey for a bookmark', () => {
    const previous = source({ id: 1, journeyId: 10 }, { id: 10 });
    const decision = decideJourney({ navigationType: 'auto_bookmark', previous, now: BASE + 1000 });
    expect(decision.mode).toBe('new');
  });
});

describe('journey records', () => {
  it('creates a journey from a search visit', () => {
    const visit = makeVisit({
      id: 3,
      domain: 'google.com',
      title: 'python flask - Google Search',
      searchQuery: 'python flask',
      searchEngine: 'Google',
    });
    const journey = createJourneyForVisit(visit);
    expect(journey.title).toBe('Search: python flask');
    expect(journey.searchQuery).toBe('python flask');
    expect(journey.searchEngine).toBe('Google');
    expect(journey.visitIds).toEqual([3]);
    expect(journey.confidence).toBe(1);
    expect(journey.crossDomain).toBe(false);
  });

  it('appends steps, updates destination, domains and confidence', () => {
    const first = makeVisit({ id: 1, domain: 'google.com', searchQuery: 'flask', searchEngine: 'Google' });
    let journey = createJourneyForVisit(first);
    const second = makeVisit({
      id: 2,
      domain: 'reddit.com',
      title: 'Flask discussion',
      timestamp: BASE + 10_000,
      referrerVisitId: 1,
      referrerSource: 'same-tab',
      journeyId: 1,
    });
    journey = appendVisitToJourney(journey, second);
    expect(journey.visitIds).toEqual([1, 2]);
    expect(journey.domains).toEqual(['google.com', 'reddit.com']);
    expect(journey.destinationDomain).toBe('reddit.com');
    expect(journey.title).toBe('Search: flask');
    expect(journey.crossDomain).toBe(true);
    expect(journey.linkedVisits).toBe(1);
    expect(journey.confidence).toBe(1);

    const third = makeVisit({
      id: 3,
      domain: 'github.com',
      title: 'pallets/flask',
      timestamp: BASE + 25_000,
      referrerVisitId: 2,
      referrerSource: 'same-tab',
      journeyId: 1,
    });
    journey = appendVisitToJourney(journey, third);
    expect(journey.destinationDomain).toBe('github.com');
    expect(journey.visitCount).toBe(3);
    expect(journey.endTime).toBe(BASE + 25_000);
  });

  it('does not count redirect visits as destination steps', () => {
    const first = makeVisit({ id: 1, domain: 'short.example', title: 'Redirect', journeyId: 1 });
    let journey = createJourneyForVisit(first);
    const redirect = makeVisit({
      id: 2,
      domain: 'other.example',
      title: 'Intermediate',
      timestamp: BASE + 1000,
      isRedirect: true,
      referrerVisitId: 1,
      journeyId: 1,
    });
    journey = appendVisitToJourney(journey, redirect);
    expect(journey.destinationDomain).toBe('short.example');
    expect(journey.title).toBe('Redirect');
  });

  it('recomputes a journey from a pruned visit list', () => {
    const visits = [
      makeVisit({ id: 2, domain: 'reddit.com', title: 'Thread', timestamp: BASE + 5000, referrerVisitId: 1 }),
      makeVisit({ id: 3, domain: 'github.com', title: 'Repo', timestamp: BASE + 9000, referrerVisitId: 2 }),
    ];
    const rebuilt = recomputeJourneyFromVisits(makeJourney({ id: 10, visitIds: [1, 2, 3] }), visits);
    expect(rebuilt).not.toBeNull();
    expect(rebuilt!.visitIds).toEqual([2, 3]);
    expect(rebuilt!.entryDomain).toBe('reddit.com');
    expect(rebuilt!.destinationDomain).toBe('github.com');
    expect(rebuilt!.domains).toEqual(['reddit.com', 'github.com']);
    expect(rebuilt!.visitCount).toBe(2);
    expect(rebuilt!.linkedVisits).toBe(1);
    expect(rebuilt!.confidence).toBe(1);
    expect(rebuilt!.title).toBe('Repo');
  });

  it('describes navigation types and steps', () => {
    expect(labelForNav('typed')).toBe('Typed URL');
    expect(stepDetail(makeVisit({ navigationType: 'typed' }))).toMatch(/address bar/i);
    expect(
      stepDetail(makeVisit({ searchQuery: 'flask', searchEngine: 'Google', domain: 'google.com' })),
    ).toMatch(/Google/);
    expect(
      stepDetail(makeVisit({ referrerSource: 'opener-tab', referrerVisitId: 1, navigationType: 'link' })),
    ).toMatch(/new tab/i);
  });
});
