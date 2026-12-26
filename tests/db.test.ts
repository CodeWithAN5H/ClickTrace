import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllHistory,
  deleteJourney,
  getAllJourneys,
  getAllTabStates,
  getAllVisits,
  getDataStats,
  getJourney,
  getTabState,
  getVisit,
  getVisitsForJourney,
  pruneToRetention,
  putTabState,
  resetDbConnection,
  sanitizeJourney,
  sanitizeVisit,
  saveJourney,
  saveVisit,
} from '../src/lib/db';
import type { JourneyRecord, VisitRecord } from '../src/lib/types';

const BASE = 1_700_000_000_000;
const DAY = 86_400_000;

function makeVisit(overrides: Partial<VisitRecord> = {}): VisitRecord {
  const domain = overrides.domain ?? 'example.com';
  return {
    url: `https://${domain}/page`,
    normalizedUrl: `https://${domain}/page`,
    title: `${domain} page`,
    domain,
    timestamp: BASE,
    lastVisitedAt: overrides.lastVisitedAt ?? overrides.timestamp ?? BASE,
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
    createdAt: BASE,
    startTime: BASE,
    endTime: BASE,
    updatedAt: BASE,
    visitIds: [],
    domains: ['example.com'],
    entryDomain: 'example.com',
    destinationDomain: 'example.com',
    title: 'Test journey',
    linkedVisits: 0,
    visitCount: 1,
    confidence: 1,
    crossDomain: false,
    ...overrides,
  };
}

beforeEach(async () => {
  await clearAllHistory();
});

describe('IndexedDB persistence', () => {
  it('stores and reads visits and journeys', async () => {
    const visit = makeVisit();
    const visitId = await saveVisit(visit);
    expect(visitId).toBeGreaterThan(0);

    const journey = makeJourney({ visitIds: [visitId] });
    const journeyId = await saveJourney(journey);
    expect(journeyId).toBeGreaterThan(0);

    const loadedVisit = await getVisit(visitId);
    expect(loadedVisit?.url).toBe('https://example.com/page');
    expect(loadedVisit?.visitCount).toBe(1);

    const loadedJourney = await getJourney(journeyId);
    expect(loadedJourney?.title).toBe('Test journey');
    expect(loadedJourney?.visitIds).toEqual([visitId]);
  });

  it('returns journeys sorted by end time and visits by journey', async () => {
    const a = await saveVisit(makeVisit({ domain: 'a.example', timestamp: BASE + 1000 }));
    const b = await saveVisit(makeVisit({ domain: 'b.example', timestamp: BASE + 5000 }));
    const olderId = await saveJourney(makeJourney({ title: 'Older', visitIds: [a], endTime: BASE + 1000 }));
    const newerId = await saveJourney(makeJourney({ title: 'Newer', visitIds: [b], endTime: BASE + 5000 }));
    const va = (await getVisit(a))!;
    va.journeyId = olderId;
    await saveVisit(va);
    const vb = (await getVisit(b))!;
    vb.journeyId = newerId;
    await saveVisit(vb);

    const journeys = await getAllJourneys();
    expect(journeys.map((j) => j.title)).toEqual(['Newer', 'Older']);

    const visits = await getVisitsForJourney(journeys[0].id!);
    expect(visits).toHaveLength(1);
    expect(visits[0].domain).toBe('b.example');
  });

  it('updates records with save/puT', async () => {
    const id = await saveVisit(makeVisit());
    const visit = (await getVisit(id))!;
    visit.title = 'Updated title';
    visit.visitCount = 3;
    await saveVisit(visit);
    const updated = (await getVisit(id))!;
    expect(updated.title).toBe('Updated title');
    expect(updated.visitCount).toBe(3);
  });

  it('reports data stats', async () => {
    const v1 = await saveVisit(makeVisit({ domain: 'a.example', timestamp: BASE }));
    const v2 = await saveVisit(makeVisit({ domain: 'b.example', timestamp: BASE + DAY }));
    await saveJourney(makeJourney({ visitIds: [v1], endTime: BASE }));
    await saveJourney(makeJourney({ visitIds: [v2], endTime: BASE + DAY }));
    const stats = await getDataStats();
    expect(stats.visits).toBe(2);
    expect(stats.journeys).toBe(2);
    expect(stats.domains).toBe(2);
    expect(stats.earliest).toBe(BASE);
    expect(stats.latest).toBe(BASE + DAY);
  });

  it('clears all history but keeps the database usable', async () => {
    const v = await saveVisit(makeVisit());
    await saveJourney(makeJourney({ visitIds: [v] }));
    await putTabState({
      tabKey: 's:1',
      tabId: 1,
      sessionId: 's',
      history: [{ visitId: v, normalizedUrl: 'https://example.com/page', domain: 'example.com', timestamp: BASE }],
      currentVisitId: v,
      lastActivity: BASE,
      createdAt: BASE,
    });
    await clearAllHistory();
    expect(await getAllVisits()).toHaveLength(0);
    expect(await getAllJourneys()).toHaveLength(0);
    expect(await getAllTabStates()).toHaveLength(0);
    const id = await saveVisit(makeVisit());
    expect(await getVisit(id)).toBeTruthy();
  });
});

describe('data deletion', () => {
  it('deletes a journey with its visits and unlinks other visits', async () => {
    const v1 = await saveVisit(makeVisit({ domain: 'a.example' }));
    const v2 = await saveVisit(makeVisit({ domain: 'b.example', timestamp: BASE + 1000 }));
    const v3 = await saveVisit(
      makeVisit({ domain: 'c.example', timestamp: BASE + 2000, previousVisitId: v2, referrerVisitId: v2 }),
    );
    const j1 = await saveJourney(makeJourney({ visitIds: [v1, v2], endTime: BASE + 1000 }));
    const j2 = await saveJourney(makeJourney({ visitIds: [v3], endTime: BASE + 2000 }));
    for (const [id, jid] of [[v1, j1], [v2, j1], [v3, j2]] as const) {
      const v = (await getVisit(id))!;
      v.journeyId = jid;
      await saveVisit(v);
    }
    const saved2 = (await getVisit(v2))!;
    saved2.nextVisitId = v3;
    await saveVisit(saved2);

    const removed = await deleteJourney(j1);
    expect(removed).toBe(true);
    expect(await getJourney(j1)).toBeUndefined();
    expect(await getVisit(v1)).toBeUndefined();
    expect(await getVisit(v2)).toBeUndefined();

    const remaining = await getVisit(v3);
    expect(remaining).toBeDefined();
    expect(remaining!.previousVisitId).toBeUndefined();
    expect(remaining!.referrerVisitId).toBeUndefined();
    expect((await getVisit(v3))!.journeyId).toBe(j2);
    expect(await deleteJourney(99999)).toBe(false);
  });
});

describe('retention pruning', () => {
  it('removes old visits, updates journeys and clears tab pointers', async () => {
    const oldVisit = await saveVisit(makeVisit({ domain: 'old.example', timestamp: BASE - 40 * DAY }));
    const oldVisit2 = await saveVisit(
      makeVisit({ domain: 'old2.example', timestamp: BASE - 40 * DAY + 1000, referrerVisitId: oldVisit }),
    );
    const recent = await saveVisit(
      makeVisit({ domain: 'new.example', timestamp: BASE, referrerVisitId: oldVisit2 }),
    );
    const oldOnlyJourney = await saveJourney(
      makeJourney({ title: 'Old only', visitIds: [oldVisit], endTime: BASE - 40 * DAY }),
    );
    const mixedJourney = await saveJourney(
      makeJourney({
        title: 'Mixed',
        visitIds: [oldVisit2, recent],
        domains: ['old2.example', 'new.example'],
        entryDomain: 'old2.example',
        destinationDomain: 'new.example',
        visitCount: 2,
        linkedVisits: 1,
        startTime: BASE - 40 * DAY,
        endTime: BASE,
      }),
    );
    const recentVisit = (await getVisit(recent))!;
    recentVisit.journeyId = mixedJourney;
    recentVisit.previousVisitId = oldVisit2;
    await saveVisit(recentVisit);

    await putTabState({
      tabKey: 's:9',
      tabId: 9,
      sessionId: 's',
      history: [
        { visitId: oldVisit, normalizedUrl: 'https://old.example/page', domain: 'old.example', timestamp: BASE - 40 * DAY },
        { visitId: recent, normalizedUrl: 'https://new.example/page', domain: 'new.example', timestamp: BASE },
      ],
      currentVisitId: oldVisit,
      lastActivity: BASE,
      createdAt: BASE - 40 * DAY,
    });

    const result = await pruneToRetention(30, BASE + 1000);
    expect(result.removedVisits).toBe(2);
    expect(result.removedJourneys).toBe(1);

    expect(await getVisit(oldVisit)).toBeUndefined();
    expect(await getVisit(oldVisit2)).toBeUndefined();
    expect(await getVisit(recent)).toBeDefined();
    expect(await getJourney(oldOnlyJourney)).toBeUndefined();

    const rebuilt = await getJourney(mixedJourney);
    expect(rebuilt?.visitIds).toEqual([recent]);
    expect(rebuilt?.domains).toEqual(['new.example']);
    expect(rebuilt?.entryDomain).toBe('new.example');
    expect(rebuilt?.visitCount).toBe(1);
    expect(rebuilt?.confidence).toBe(1);

    const tabState = await getTabState('s:9');
    expect(tabState?.currentVisitId).toBeUndefined();
    expect(tabState?.history).toHaveLength(1);
    expect(tabState?.history[0].visitId).toBe(recent);
  });

  it('keeps everything when retention is zero or negative', async () => {
    const old = await saveVisit(makeVisit({ timestamp: BASE - 9999 * DAY }));
    await saveJourney(makeJourney({ visitIds: [old] }));
    const r = await pruneToRetention(0, BASE);
    expect(r.removedVisits).toBe(0);
    expect(await getVisit(old)).toBeDefined();

    const r2 = await pruneToRetention(-5, BASE);
    expect(r2.removedVisits).toBe(0);
  });
});

describe('corrupted and outdated records', () => {
  it('sanitizes invalid visits', () => {
    expect(sanitizeVisit(null)).toBeNull();
    expect(sanitizeVisit({ id: 'x', url: 'https://a.com' })).toBeNull();
    expect(sanitizeVisit({ id: 1, url: '', timestamp: 1 })).toBeNull();
    expect(sanitizeVisit({ id: 1, url: 'https://a.com', timestamp: 'nope' })).toBeNull();

    const legacy = sanitizeVisit({ id: 7, url: 'https://Example.com/x', timestamp: 1000 });
    expect(legacy).not.toBeNull();
    expect(legacy!.domain).toBe('example.com');
    expect(legacy!.title).toBe('example.com');
    expect(legacy!.navigationType).toBe('unknown');
    expect(legacy!.visitCount).toBe(1);
    expect(legacy!.referrerSource).toBe('none');
  });

  it('sanitizes invalid journeys', () => {
    expect(sanitizeJourney({ id: 1 })).toBeNull();
    expect(sanitizeJourney({ id: 1, visitIds: [] })).toBeNull();
    const fixed = sanitizeJourney({ id: 3, visitIds: [1, 2], startTime: 1000, confidence: 5 });
    expect(fixed).not.toBeNull();
    expect(fixed!.confidence).toBe(1);
    expect(fixed!.endTime).toBe(1000);
    expect(fixed!.title).toBe('Untitled journey');
  });

  it('skips corrupted rows when reading stores', async () => {
    // Write raw broken data straight into the object stores through an open transaction.
    const { openDb } = await import('../src/lib/db');
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['visits', 'journeys'], 'readwrite');
      tx.objectStore('visits').put({ id: 9001, url: '', timestamp: 'bad' });
      tx.objectStore('journeys').put({ id: 9002, visitIds: 'oops' });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    expect(await getVisit(9001)).toBeUndefined();
    expect(await getJourney(9002)).toBeUndefined();
    expect(await getAllVisits()).toHaveLength(0);
    expect(await getAllJourneys()).toHaveLength(0);
    resetDbConnection();
  });
});
