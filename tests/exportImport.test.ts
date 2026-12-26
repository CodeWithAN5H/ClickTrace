import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllHistory, getAllJourneys, getAllVisits, getJourney, getVisit, saveJourney, saveVisit } from '../src/lib/db';
import { buildExportPayload, EXPORT_FORMAT, importPayload } from '../src/lib/exportImport';
import type { JourneyRecord, VisitRecord } from '../src/lib/types';

const BASE = 1_700_000_000_000;

function makeVisit(overrides: Partial<VisitRecord> = {}): VisitRecord {
  return {
    url: 'https://example.com/a',
    normalizedUrl: 'https://example.com/a',
    title: 'Example A',
    domain: 'example.com',
    timestamp: BASE,
    lastVisitedAt: BASE,
    tabId: 1,
    sessionId: 's',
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
    title: 'Example journey',
    linkedVisits: 0,
    visitCount: 1,
    confidence: 1,
    crossDomain: false,
    ...overrides,
  };
}

async function seed() {
  const v1 = await saveVisit(makeVisit());
  const v2 = await saveVisit(
    makeVisit({
      url: 'https://forum.example/b',
      normalizedUrl: 'https://forum.example/b',
      title: 'Forum B',
      domain: 'forum.example',
      timestamp: BASE + 5000,
      referrerVisitId: v1,
      referrerSource: 'same-tab',
    }),
  );
  const journey = makeJourney({
    title: 'Forum B',
    visitIds: [v1, v2],
    domains: ['example.com', 'forum.example'],
    destinationDomain: 'forum.example',
    visitCount: 2,
    linkedVisits: 1,
    endTime: BASE + 5000,
    crossDomain: true,
  });
  const jId = await saveJourney(journey);
  for (const id of [v1, v2]) {
    const v = (await getVisit(id))!;
    v.journeyId = jId;
    await saveVisit(v);
  }
  return { v1, v2, jId };
}

beforeEach(async () => {
  await clearAllHistory();
});

describe('export / import', () => {
  it('builds a complete JSON payload', async () => {
    await seed();
    const payload = await buildExportPayload();
    expect(payload.format).toBe(EXPORT_FORMAT);
    expect(payload.version).toBe(1);
    expect(payload.journeys).toHaveLength(1);
    expect(payload.visits).toHaveLength(2);
    expect(payload.settings.trackingEnabled).toBe(true);
  });

  it('replaces local data from an export', async () => {
    await seed();
    const payload = await buildExportPayload();
    await clearAllHistory();

    const summary = await importPayload(JSON.parse(JSON.stringify(payload)), 'replace');
    expect(summary.journeysImported).toBe(1);
    expect(summary.visitsImported).toBe(2);
    expect(summary.skippedVisits).toBe(0);

    const journeys = await getAllJourneys();
    expect(journeys).toHaveLength(1);
    expect(journeys[0].visitIds).toHaveLength(2);
    const visits = await getAllVisits();
    expect(visits).toHaveLength(2);
    expect(visits.find((v) => v.id === summary.visitsImported)).toBeUndefined();
  });

  it('merges imported data with new IDs and remapped links', async () => {
    const original = await seed();
    const payload = await buildExportPayload();

    const summary = await importPayload(JSON.parse(JSON.stringify(payload)), 'merge');
    expect(summary.journeysImported).toBe(1);
    expect(summary.visitsImported).toBe(2);

    const journeys = await getAllJourneys();
    expect(journeys).toHaveLength(2);
    const newJourney = journeys.find((j) => j.id !== original.jId)!;
    expect(newJourney).toBeDefined();
    expect(newJourney.visitIds).toHaveLength(2);
    for (const id of newJourney.visitIds) {
      const v = await getVisit(id);
      expect(v).toBeDefined();
      expect(v!.journeyId).toBe(newJourney.id);
    }
    const secondVisit = (await getVisit(newJourney.visitIds[1]))!;
    expect(secondVisit.referrerVisitId).toBe(newJourney.visitIds[0]);
    expect(secondVisit.referrerVisitId).not.toBe(original.v1);
    expect(await getVisit(original.v1)).toBeDefined();
  });

  it('rejects wrong formats and versions', async () => {
    await expect(importPayload({ format: 'other' }, 'replace')).rejects.toThrow(/format/i);
    await expect(importPayload(null, 'replace')).rejects.toThrow();
    await expect(
      importPayload({ format: EXPORT_FORMAT, version: 99, journeys: [], visits: [] }, 'replace'),
    ).rejects.toThrow(/newer/i);
  });

  it('skips invalid and orphan records gracefully', async () => {
    const payload = {
      format: EXPORT_FORMAT,
      version: 1,
      journeys: [
        { id: 1, visitIds: [1], title: 'Valid' },
        { id: 2, visitIds: 'bad' },
        { id: 3, visitIds: [999] }, // orphan journey
      ],
      visits: [
        { id: 1, url: 'https://ok.example/', timestamp: BASE, journeyId: 1, title: 'OK' },
        { id: 2, url: '', timestamp: BASE, journeyId: 1 }, // invalid
        { id: 3, url: 'https://orphan.example/', timestamp: BASE, journeyId: 77 }, // missing journey
      ],
    };
    const summary = await importPayload(payload, 'replace');
    expect(summary.journeysImported).toBe(1);
    expect(summary.visitsImported).toBe(1);
    expect(summary.skippedJourneys).toBe(2);
    expect(summary.skippedVisits).toBe(2);
    const journeys = await getAllJourneys();
    expect(journeys).toHaveLength(1);
    expect(journeys[0].title).toBe('Valid');
    expect(await getJourney(1)).toBeDefined();
  });
});
