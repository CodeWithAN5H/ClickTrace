import type { ExportPayload, JourneyRecord, Settings, VisitRecord } from './types';
import {
  appendImportedData,
  getAllJourneys,
  getAllVisits,
  replaceAllData,
  sanitizeJourney,
  sanitizeVisit,
} from './db';
import { recomputeJourneyFromVisits } from './journeys';
import { loadSettings } from './settings';

export const EXPORT_FORMAT = 'clicktrace-export';
export const EXPORT_VERSION = 1;

export async function buildExportPayload(settingsOverride?: Settings): Promise<ExportPayload> {
  const [visits, journeys, settings] = await Promise.all([
    getAllVisits(),
    getAllJourneys(),
    settingsOverride ? Promise.resolve(settingsOverride) : loadSettings(),
  ]);
  return {
    app: 'ClickTrace',
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
    journeys,
    visits,
  };
}

export interface ImportSummary {
  visitsImported: number;
  journeysImported: number;
  skippedVisits: number;
  skippedJourneys: number;
}

/**
 * Validate and import an exported payload.
 * - replace: wipes local history and writes the imported data with its original IDs.
 * - merge: appends the imported journeys with new IDs (no data is overwritten).
 * Settings in the file are validated but not applied; local settings stay in control.
 */
export async function importPayload(raw: unknown, mode: 'replace' | 'merge'): Promise<ImportSummary> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('The selected file does not contain ClickTrace data.');
  }
  const payload = raw as Partial<ExportPayload> & Record<string, unknown>;
  if (payload.format !== EXPORT_FORMAT) {
    throw new Error('Unsupported file format. Select a ClickTrace JSON export.');
  }
  if (typeof payload.version !== 'number' || payload.version > EXPORT_VERSION) {
    throw new Error('This export was created by a newer ClickTrace version.');
  }

  const summary: ImportSummary = {
    visitsImported: 0,
    journeysImported: 0,
    skippedVisits: 0,
    skippedJourneys: 0,
  };

  const visitsByOriginalId = new Map<number, VisitRecord>();
  const rawVisits = Array.isArray(payload.visits) ? payload.visits : [];
  for (const rawVisit of rawVisits) {
    const visit = sanitizeVisit(rawVisit);
    if (!visit || visit.journeyId === undefined) {
      summary.skippedVisits++;
      continue;
    }
    visitsByOriginalId.set(visit.id!, visit);
  }

  const journeys: JourneyRecord[] = [];
  const rawJourneys = Array.isArray(payload.journeys) ? payload.journeys : [];
  for (const rawJourney of rawJourneys) {
    let journey = sanitizeJourney(rawJourney);
    if (!journey) {
      summary.skippedJourneys++;
      continue;
    }
    const validIds = journey.visitIds.filter((id) => visitsByOriginalId.has(id));
    if (validIds.length === 0) {
      summary.skippedJourneys++;
      continue;
    }
    if (validIds.length !== journey.visitIds.length) {
      const remaining = validIds.map((id) => visitsByOriginalId.get(id)!);
      const rebuilt = recomputeJourneyFromVisits({ ...journey, visitIds: validIds }, remaining);
      if (!rebuilt) {
        summary.skippedJourneys++;
        continue;
      }
      journey = rebuilt;
    }
    journeys.push(journey);
  }

  const journeyIds = new Set(journeys.map((j) => j.id!));
  const visits = Array.from(visitsByOriginalId.values()).filter((v) => {
    if (v.journeyId === undefined || !journeyIds.has(v.journeyId)) {
      summary.skippedVisits++;
      return false;
    }
    return true;
  });

  if (mode === 'replace') {
    await replaceAllData(journeys, visits);
    summary.journeysImported = journeys.length;
    summary.visitsImported = visits.length;
    return summary;
  }

  // Merge: remap IDs so imported data is appended without overwriting anything.
  const existingVisits = await getAllVisits();
  const existingJourneys = await getAllJourneys();
  let nextVisitId = existingVisits.reduce((max, v) => Math.max(max, v.id ?? 0), 0) + 1;
  let nextJourneyId = existingJourneys.reduce((max, j) => Math.max(max, j.id ?? 0), 0) + 1;

  const journeyIdMap = new Map<number, number>();
  for (const j of journeys) {
    journeyIdMap.set(j.id!, nextJourneyId++);
  }
  const visitIdMap = new Map<number, number>();
  for (const v of visits) {
    visitIdMap.set(v.id!, nextVisitId++);
  }

  const remappedVisits: VisitRecord[] = visits.map((v) => ({
    ...v,
    id: visitIdMap.get(v.id!)!,
    journeyId: v.journeyId !== undefined ? journeyIdMap.get(v.journeyId) ?? v.journeyId : undefined,
    previousVisitId: v.previousVisitId !== undefined ? visitIdMap.get(v.previousVisitId) : undefined,
    nextVisitId: v.nextVisitId !== undefined ? visitIdMap.get(v.nextVisitId) : undefined,
    referrerVisitId: v.referrerVisitId !== undefined ? visitIdMap.get(v.referrerVisitId) : undefined,
    openerVisitId: v.openerVisitId !== undefined ? visitIdMap.get(v.openerVisitId) : undefined,
  }));

  const remappedJourneys: JourneyRecord[] = journeys.map((j) => ({
    ...j,
    id: journeyIdMap.get(j.id!)!,
    visitIds: j.visitIds.map((id) => visitIdMap.get(id)!).filter((id) => id !== undefined),
  }));

  await appendImportedData(remappedJourneys, remappedVisits);
  summary.journeysImported = remappedJourneys.length;
  summary.visitsImported = remappedVisits.length;
  return summary;
}
