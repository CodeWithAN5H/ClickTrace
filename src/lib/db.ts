import type {
  VisitRecord,
  JourneyRecord,
  TabState,
  Settings,
  DataStats,
  NavigationType,
} from './types';
import { getDomain, normalizeUrl } from './url';
import { recomputeJourneyFromVisits } from './journeys';

export const DB_NAME = 'clicktrace';
export const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

const VISIT_NAV_TYPES: NavigationType[] = [
  'link',
  'typed',
  'auto_bookmark',
  'auto_subframe',
  'manual_subframe',
  'generated',
  'auto_toplevel',
  'form_submit',
  'reload',
  'keyword',
  'keyword_generated',
  'spa',
  'unknown',
];

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion ?? 0;
      runMigrations(db, tx, oldVersion);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB upgrade blocked'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function runMigrations(db: IDBDatabase, tx: IDBTransaction | null, oldVersion: number): void {
  // v1: initial schema.
  if (oldVersion < 1) {
    const visits = db.createObjectStore('visits', { keyPath: 'id', autoIncrement: true });
    visits.createIndex('timestamp', 'timestamp');
    visits.createIndex('journeyId', 'journeyId');
    visits.createIndex('tabId', 'tabId');
    visits.createIndex('domain', 'domain');
    visits.createIndex('normalizedUrl', 'normalizedUrl');

    const journeys = db.createObjectStore('journeys', { keyPath: 'id', autoIncrement: true });
    journeys.createIndex('updatedAt', 'updatedAt');
    journeys.createIndex('startTime', 'startTime');
    journeys.createIndex('endTime', 'endTime');

    db.createObjectStore('tabStates', { keyPath: 'tabKey' });
    db.createObjectStore('meta', { keyPath: 'key' });

    if (tx) {
      tx.objectStore('meta').put({ key: 'schemaVersion', value: DB_VERSION });
    }
  }
  // Future migrations:
  // if (oldVersion < 2) { ... }
}

/** For tests: drop the cached connection so the next call opens a fresh one. */
export function resetDbConnection(): void {
  if (dbPromise) {
    dbPromise.then((db) => db.close()).catch(() => undefined);
  }
  dbPromise = null;
}

// ---------------------------------------------------------------------------
// Record sanitizers. Older or corrupted records must never break a screen.
// ---------------------------------------------------------------------------

export function sanitizeVisit(raw: unknown): VisitRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'number' || !Number.isFinite(r.id)) return null;
  if (typeof r.url !== 'string' || !r.url.trim()) return null;
  if (typeof r.timestamp !== 'number' || !Number.isFinite(r.timestamp) || r.timestamp <= 0) return null;

  const url = r.url.trim();
  const domain = typeof r.domain === 'string' && r.domain ? r.domain.toLowerCase() : getDomain(url);
  const navType = VISIT_NAV_TYPES.includes(r.navigationType as NavigationType)
    ? (r.navigationType as NavigationType)
    : 'unknown';
  const refSource = r.referrerSource === 'same-tab' || r.referrerSource === 'opener-tab' ? r.referrerSource : 'none';
  const title =
    typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 400) : domain || url.slice(0, 200);

  const visit: VisitRecord = {
    id: r.id,
    url,
    normalizedUrl: typeof r.normalizedUrl === 'string' && r.normalizedUrl ? r.normalizedUrl : normalizeUrl(url),
    title,
    domain,
    timestamp: r.timestamp,
    lastVisitedAt:
      typeof r.lastVisitedAt === 'number' && Number.isFinite(r.lastVisitedAt) ? r.lastVisitedAt : r.timestamp,
    tabId: typeof r.tabId === 'number' ? r.tabId : -1,
    windowId: typeof r.windowId === 'number' ? r.windowId : undefined,
    sessionId: typeof r.sessionId === 'string' ? r.sessionId : 'legacy',
    navigationType: navType,
    qualifiers: Array.isArray(r.qualifiers) ? r.qualifiers.filter((q): q is string => typeof q === 'string') : [],
    source: r.source === 'tabs-fallback' ? 'tabs-fallback' : 'webNavigation',
    isRedirect: r.isRedirect === true,
    isReload: r.isReload === true,
    referrerVisitId: typeof r.referrerVisitId === 'number' ? r.referrerVisitId : undefined,
    referrerUrl: typeof r.referrerUrl === 'string' ? r.referrerUrl : undefined,
    referrerSource: refSource,
    openerVisitId: typeof r.openerVisitId === 'number' ? r.openerVisitId : undefined,
    previousVisitId: typeof r.previousVisitId === 'number' ? r.previousVisitId : undefined,
    nextVisitId: typeof r.nextVisitId === 'number' ? r.nextVisitId : undefined,
    journeyId: typeof r.journeyId === 'number' ? r.journeyId : undefined,
    searchQuery: typeof r.searchQuery === 'string' && r.searchQuery ? r.searchQuery : undefined,
    searchEngine: typeof r.searchEngine === 'string' && r.searchEngine ? r.searchEngine : undefined,
    visitCount: typeof r.visitCount === 'number' && r.visitCount >= 1 ? Math.floor(r.visitCount) : 1,
  };
  return visit;
}

export function sanitizeJourney(raw: unknown): JourneyRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'number' || !Number.isFinite(r.id)) return null;
  if (!Array.isArray(r.visitIds)) return null;
  const visitIds = r.visitIds.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (visitIds.length === 0) return null;
  const startTime =
    typeof r.startTime === 'number' && Number.isFinite(r.startTime) ? r.startTime : Date.now();
  const endTime = typeof r.endTime === 'number' && Number.isFinite(r.endTime) ? r.endTime : startTime;
  const domains = Array.isArray(r.domains)
    ? r.domains.filter((d): d is string => typeof d === 'string' && d.length > 0)
    : [];
  const visitCount = typeof r.visitCount === 'number' && r.visitCount >= 1 ? Math.floor(r.visitCount) : visitIds.length;
  const linkedVisits =
    typeof r.linkedVisits === 'number' && r.linkedVisits >= 0
      ? Math.min(visitCount, Math.floor(r.linkedVisits))
      : 0;
  const confidence =
    typeof r.confidence === 'number' && Number.isFinite(r.confidence)
      ? Math.max(0, Math.min(1, r.confidence))
      : visitCount <= 1
        ? 1
        : linkedVisits / (visitCount - 1);
  const domain = domains[0] ?? '';
  const journey: JourneyRecord = {
    id: r.id,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : startTime,
    startTime,
    endTime,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : endTime,
    visitIds,
    domains,
    entryDomain: typeof r.entryDomain === 'string' && r.entryDomain ? r.entryDomain : domain,
    destinationDomain:
      typeof r.destinationDomain === 'string' && r.destinationDomain ? r.destinationDomain : domain,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 200) : 'Untitled journey',
    searchQuery: typeof r.searchQuery === 'string' && r.searchQuery ? r.searchQuery : undefined,
    searchEngine: typeof r.searchEngine === 'string' && r.searchEngine ? r.searchEngine : undefined,
    linkedVisits,
    visitCount,
    confidence,
    crossDomain: r.crossDomain === true || domains.length > 1,
  };
  return journey;
}

export function sanitizeTabState(raw: unknown): TabState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.tabKey !== 'string' || typeof r.tabId !== 'number') return null;
  const history = Array.isArray(r.history)
    ? r.history
        .filter((h): h is Record<string, unknown> => !!h && typeof h === 'object')
        .filter(
          (h) =>
            typeof h.visitId === 'number' &&
            typeof h.normalizedUrl === 'string' &&
            typeof h.timestamp === 'number',
        )
        .map((h) => ({
          visitId: h.visitId as number,
          normalizedUrl: h.normalizedUrl as string,
          domain: typeof h.domain === 'string' ? h.domain : '',
          timestamp: h.timestamp as number,
        }))
    : [];
  return {
    tabKey: r.tabKey,
    tabId: r.tabId,
    windowId: typeof r.windowId === 'number' ? r.windowId : undefined,
    sessionId: typeof r.sessionId === 'string' ? r.sessionId : 'legacy',
    currentVisitId: typeof r.currentVisitId === 'number' ? r.currentVisitId : undefined,
    history,
    lastActivity: typeof r.lastActivity === 'number' ? r.lastActivity : Date.now(),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Visits
// ---------------------------------------------------------------------------

export async function getVisit(id: number): Promise<VisitRecord | undefined> {
  try {
    const db = await openDb();
    const tx = db.transaction('visits', 'readonly');
    const raw = await requestToPromise(tx.objectStore('visits').get(id));
    return raw ? sanitizeVisit(raw) ?? undefined : undefined;
  } catch {
    return undefined;
  }
}

export async function saveVisit(visit: VisitRecord): Promise<number> {
  const db = await openDb();
  const tx = db.transaction('visits', 'readwrite');
  const req = tx.objectStore('visits').put(visit);
  const key = await requestToPromise(req);
  await txDone(tx);
  visit.id = key as number;
  return visit.id;
}

export async function getAllVisits(): Promise<VisitRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('visits', 'readonly');
    const raw = await requestToPromise(tx.objectStore('visits').getAll());
    return raw.map(sanitizeVisit).filter((v): v is VisitRecord => v !== null);
  } catch {
    return [];
  }
}

export async function getAllJourneys(): Promise<JourneyRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('journeys', 'readonly');
    const raw = await requestToPromise(tx.objectStore('journeys').getAll());
    const journeys = raw.map(sanitizeJourney).filter((j): j is JourneyRecord => j !== null);
    journeys.sort((a, b) => b.endTime - a.endTime || (b.id ?? 0) - (a.id ?? 0));
    return journeys;
  } catch {
    return [];
  }
}

export async function getJourney(id: number): Promise<JourneyRecord | undefined> {
  try {
    const db = await openDb();
    const tx = db.transaction('journeys', 'readonly');
    const raw = await requestToPromise(tx.objectStore('journeys').get(id));
    return raw ? sanitizeJourney(raw) ?? undefined : undefined;
  } catch {
    return undefined;
  }
}

export async function saveJourney(journey: JourneyRecord): Promise<number> {
  const db = await openDb();
  const tx = db.transaction('journeys', 'readwrite');
  const req = tx.objectStore('journeys').put(journey);
  const key = await requestToPromise(req);
  await txDone(tx);
  journey.id = key as number;
  return journey.id;
}

export async function getVisitsForJourney(journeyId: number): Promise<VisitRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('visits', 'readonly');
    const index = tx.objectStore('visits').index('journeyId');
    const raw = await requestToPromise(index.getAll(journeyId));
    return raw
      .map(sanitizeVisit)
      .filter((v): v is VisitRecord => v !== null)
      .sort((a, b) => a.timestamp - b.timestamp || (a.id ?? 0) - (b.id ?? 0));
  } catch {
    return [];
  }
}

export async function getVisitsByNormalizedUrl(normalizedUrl: string): Promise<VisitRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('visits', 'readonly');
    const index = tx.objectStore('visits').index('normalizedUrl');
    const raw = await requestToPromise(index.getAll(normalizedUrl));
    return raw.map(sanitizeVisit).filter((v): v is VisitRecord => v !== null);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Tab states
// ---------------------------------------------------------------------------

export async function getTabState(tabKey: string): Promise<TabState | undefined> {
  try {
    const db = await openDb();
    const tx = db.transaction('tabStates', 'readonly');
    const raw = await requestToPromise(tx.objectStore('tabStates').get(tabKey));
    return raw ? sanitizeTabState(raw) ?? undefined : undefined;
  } catch {
    return undefined;
  }
}

export async function putTabState(state: TabState): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('tabStates', 'readwrite');
  tx.objectStore('tabStates').put(state);
  await txDone(tx);
}

export async function deleteTabState(tabKey: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('tabStates', 'readwrite');
    tx.objectStore('tabStates').delete(tabKey);
    await txDone(tx);
  } catch {
    // ignore
  }
}

export async function getAllTabStates(): Promise<TabState[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('tabStates', 'readonly');
    const raw = await requestToPromise(tx.objectStore('tabStates').getAll());
    return raw.map(sanitizeTabState).filter((s): s is TabState => s !== null);
  } catch {
    return [];
  }
}

export async function clearTabStates(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('tabStates', 'readwrite');
    tx.objectStore('tabStates').clear();
    await txDone(tx);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

export async function getMeta<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    const tx = db.transaction('meta', 'readonly');
    const raw = await requestToPromise(tx.objectStore('meta').get(key));
    return raw?.value as T | undefined;
  } catch {
    return undefined;
  }
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value });
  await txDone(tx);
}

// ---------------------------------------------------------------------------
// Maintenance
// ---------------------------------------------------------------------------

export async function getDataStats(): Promise<DataStats> {
  const [visits, journeys] = await Promise.all([getAllVisits(), getAllJourneys()]);
  const domains = new Set<string>();
  let earliest: number | undefined;
  let latest: number | undefined;
  for (const v of visits) {
    if (v.domain) domains.add(v.domain);
    if (earliest === undefined || v.timestamp < earliest) earliest = v.timestamp;
    const last = Math.max(v.timestamp, v.lastVisitedAt);
    if (latest === undefined || last > latest) latest = last;
  }
  return { visits: visits.length, journeys: journeys.length, domains: domains.size, earliest, latest };
}

export async function clearAllHistory(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['visits', 'journeys', 'tabStates'], 'readwrite');
  tx.objectStore('visits').clear();
  tx.objectStore('journeys').clear();
  tx.objectStore('tabStates').clear();
  await txDone(tx);
}

export async function deleteJourney(journeyId: number): Promise<boolean> {
  const journey = await getJourney(journeyId);
  if (!journey) return false;
  const visits = await getVisitsForJourney(journeyId);
  const removedIds = new Set<number>([journeyId]);
  const removedVisitIds = new Set<number>();
  for (const v of visits) if (v.id !== undefined) removedVisitIds.add(v.id);
  // Also trust the journey's own visit id list in case an index entry is missing.
  const allVisitsForIds = await getAllVisits();
  const existingVisitIds = new Set(allVisitsForIds.map((v) => v.id));
  for (const id of journey.visitIds) if (existingVisitIds.has(id)) removedVisitIds.add(id);

  // Unlink references in other journeys' visits and clear tab pointers.
  const allVisits = await getAllVisits();
  const allJourneys = await getAllJourneys();
  const allTabStates = await getAllTabStates();
  for (const v of allVisits) {
    if (removedVisitIds.has(v.id!)) continue;
    if (v.previousVisitId !== undefined && removedVisitIds.has(v.previousVisitId)) v.previousVisitId = undefined;
    if (v.nextVisitId !== undefined && removedVisitIds.has(v.nextVisitId)) v.nextVisitId = undefined;
    if (v.referrerVisitId !== undefined && removedVisitIds.has(v.referrerVisitId)) v.referrerVisitId = undefined;
    if (v.openerVisitId !== undefined && removedVisitIds.has(v.openerVisitId)) v.openerVisitId = undefined;
  }

  const db = await openDb();
  const tx = db.transaction(['visits', 'journeys', 'tabStates'], 'readwrite');
  const visitStore = tx.objectStore('visits');
  const journeyStore = tx.objectStore('journeys');
  journeyStore.delete(journeyId);
  for (const id of removedVisitIds) visitStore.delete(id);
  for (const v of allVisits) {
    if (removedVisitIds.has(v.id!)) continue;
    if (v.journeyId !== undefined && !removedIds.has(v.journeyId)) {
      visitStore.put(v);
    }
  }
  for (const st of allTabStates) {
    const history = st.history.filter((h) => !removedVisitIds.has(h.visitId));
    const currentVisitId =
      st.currentVisitId !== undefined && !removedVisitIds.has(st.currentVisitId)
        ? st.currentVisitId
        : history[history.length - 1]?.visitId;
    if (history.length !== st.history.length || currentVisitId !== st.currentVisitId) {
      tx.objectStore('tabStates').put({ ...st, history, currentVisitId });
    }
  }
  await txDone(tx);
  return true;
}

export interface PruneResult {
  removedVisits: number;
  removedJourneys: number;
}

/**
 * Enforce retention. Keeps data when retentionDays <= 0.
 */
export async function pruneToRetention(retentionDays: number, now = Date.now()): Promise<PruneResult> {
  if (!retentionDays || retentionDays <= 0) return { removedVisits: 0, removedJourneys: 0 };
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  const result: PruneResult = { removedVisits: 0, removedJourneys: 0 };
  const db = await openDb();

  const oldVisits: VisitRecord[] = [];
  {
    const tx = db.transaction('visits', 'readonly');
    const index = tx.objectStore('visits').index('timestamp');
    const range = IDBKeyRange.lowerBound(0, false);
    const upper = IDBKeyRange.upperBound(cutoff, true);
    const cursorReq = index.openCursor(upper);
    await new Promise<void>((resolve, reject) => {
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve();
          return;
        }
        const visit = sanitizeVisit(cursor.value);
        if (visit) oldVisits.push(visit);
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
    void range;
  }
  if (oldVisits.length === 0) return result;

  const oldIds = new Set(oldVisits.map((v) => v.id!).filter((id) => typeof id === 'number'));
  result.removedVisits = oldIds.size;

  const journeys = await getAllJourneys();
  const journeysToSave: JourneyRecord[] = [];
  const journeysToDelete: number[] = [];
  for (const j of journeys) {
    const remainingIds = j.visitIds.filter((id) => !oldIds.has(id));
    if (remainingIds.length === j.visitIds.length) continue;
    if (remainingIds.length === 0) {
      journeysToDelete.push(j.id!);
      continue;
    }
    const remainingVisits = (await getAllVisits()).filter((v) => remainingIds.includes(v.id!));
    const rebuilt = recomputeJourneyFromVisits({ ...j, visitIds: remainingIds }, remainingVisits);
    if (rebuilt) journeysToSave.push(rebuilt);
    else journeysToDelete.push(j.id!);
  }

  const tabStates = await getAllTabStates();
  const tx = db.transaction(['visits', 'journeys', 'tabStates'], 'readwrite');
  const visitStore = tx.objectStore('visits');
  const journeyStore = tx.objectStore('journeys');
  for (const id of oldIds) visitStore.delete(id);
  for (const j of journeysToSave) journeyStore.put(j);
  for (const id of journeysToDelete) journeyStore.delete(id);
  for (const st of tabStates) {
    const history = st.history.filter((h) => !oldIds.has(h.visitId));
    const currentVisitId =
      st.currentVisitId !== undefined && !oldIds.has(st.currentVisitId) ? st.currentVisitId : undefined;
    if (history.length !== st.history.length || currentVisitId !== st.currentVisitId) {
      tx.objectStore('tabStates').put({ ...st, history, currentVisitId });
    }
  }
  await txDone(tx);
  result.removedJourneys = journeysToDelete.length;
  return result;
}

/**
 * Bulk import with explicit IDs (used by replace import).
 */
export async function replaceAllData(journeys: JourneyRecord[], visits: VisitRecord[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['visits', 'journeys', 'tabStates'], 'readwrite');
  const visitStore = tx.objectStore('visits');
  const journeyStore = tx.objectStore('journeys');
  visitStore.clear();
  journeyStore.clear();
  tx.objectStore('tabStates').clear();
  for (const j of journeys) journeyStore.put(j);
  for (const v of visits) visitStore.put(v);
  await txDone(tx);
}

export async function appendImportedData(journeys: JourneyRecord[], visits: VisitRecord[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['visits', 'journeys'], 'readwrite');
  const visitStore = tx.objectStore('visits');
  const journeyStore = tx.objectStore('journeys');
  for (const j of journeys) journeyStore.put(j);
  for (const v of visits) visitStore.put(v);
  await txDone(tx);
}

export type { Settings };
