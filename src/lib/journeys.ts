import type { JourneyRecord, VisitRecord, NavigationType } from './types';

/**
 * Heuristic thresholds. These are documented in docs/LIMITATIONS.md.
 */
export const JOURNEY_GAP_MS = 30 * 60 * 1000; // 30 minutes of inactivity ends a journey
export const MAX_JOURNEY_VISITS = 80; // prevents runaway journeys from one long tab chain

/**
 * Navigations that express a fresh intent. They start a new journey even when a
 * previous page exists in the same tab. (Reloads are folded into the existing visit.)
 */
export const MANUAL_TRANSITIONS: ReadonlySet<NavigationType> = new Set([
  'typed',
  'auto_bookmark',
  'generated',
  'keyword',
  'keyword_generated',
]);

export interface JourneySource {
  visit: VisitRecord;
  journey: JourneyRecord | null;
}

export interface DecideJourneyInput {
  navigationType: NavigationType;
  qualifiers?: string[];
  isSpa?: boolean;
  previous?: JourneySource | null;
  opener?: JourneySource | null;
  now: number;
}

export interface JourneyDecision {
  mode: 'new' | 'append';
  reason: string;
  /** Visit used as the discovery source (undefined for manual navigations). */
  sourceVisitId?: number;
  sourceJourneyId?: number;
  referrerSource: 'same-tab' | 'opener-tab' | 'none';
}

export function decideJourney(input: DecideJourneyInput): JourneyDecision {
  const { navigationType, previous, opener, now } = input;
  const qualifiers = input.qualifiers ?? [];
  const isSpa = input.isSpa === true;
  const isRedirectChain = qualifiers.includes('client_redirect');

  const isManual = !isSpa && MANUAL_TRANSITIONS.has(navigationType);
  if (isManual && !(isRedirectChain && previous)) {
    return { mode: 'new', reason: `New intent: ${labelForNav(navigationType)}`, referrerSource: 'none' };
  }

  let source: JourneySource | null = null;
  let referrerSource: 'same-tab' | 'opener-tab' | 'none' = 'none';
  if (previous) {
    source = previous;
    referrerSource = 'same-tab';
  } else if (opener) {
    source = opener;
    referrerSource = 'opener-tab';
  }

  if (!source || !source.visit.id) {
    return {
      mode: 'new',
      reason: 'No referrer relationship (new tab, address bar or restored session)',
      referrerSource: 'none',
    };
  }

  const sourceVisitId = source.visit.id;
  const journey = source.journey;

  if (!journey || !journey.id || source.visit.journeyId !== journey.id) {
    return {
      mode: 'new',
      reason: 'Source page has no active journey',
      sourceVisitId,
      referrerSource,
    };
  }

  const gap = now - journey.endTime;
  if (gap > JOURNEY_GAP_MS) {
    return {
      mode: 'new',
      reason: 'Inactivity gap larger than 30 minutes',
      sourceVisitId,
      sourceJourneyId: journey.id,
      referrerSource,
    };
  }

  if (journey.visitIds.length >= MAX_JOURNEY_VISITS) {
    return {
      mode: 'new',
      reason: `Journey reached the ${MAX_JOURNEY_VISITS}-step limit`,
      sourceVisitId,
      sourceJourneyId: journey.id,
      referrerSource,
    };
  }

  let reason: string;
  if (isSpa) reason = 'In-page (SPA) navigation';
  else if (isRedirectChain) reason = 'Redirect chain';
  else if (referrerSource === 'opener-tab') reason = 'Link opened in a new tab from the opener page';
  else reason = 'Link from the previous page in the same tab';

  return {
    mode: 'append',
    reason,
    sourceVisitId,
    sourceJourneyId: journey.id,
    referrerSource,
  };
}

export function computeConfidence(linkedVisits: number, visitCount: number): number {
  if (visitCount <= 1) return 1;
  const ratio = linkedVisits / (visitCount - 1);
  return Math.max(0, Math.min(1, Math.round(ratio * 100) / 100));
}

export function createJourneyForVisit(visit: VisitRecord): JourneyRecord {
  const now = visit.timestamp;
  const search = visit.searchQuery;
  return {
    createdAt: now,
    startTime: now,
    endTime: now,
    updatedAt: now,
    visitIds: visit.id !== undefined ? [visit.id] : [],
    domains: [visit.domain],
    entryDomain: visit.domain,
    destinationDomain: visit.domain,
    title: search ? `Search: ${search}` : visit.title || visit.domain,
    searchQuery: visit.searchQuery,
    searchEngine: visit.searchEngine,
    linkedVisits: 0,
    visitCount: 1,
    confidence: 1,
    crossDomain: false,
  };
}

export function appendVisitToJourney(journey: JourneyRecord, visit: VisitRecord): JourneyRecord {
  const visitIds = visit.id !== undefined ? [...journey.visitIds, visit.id] : [...journey.visitIds];
  const domains = journey.domains.includes(visit.domain) ? journey.domains : [...journey.domains, visit.domain];
  const linkedVisits = journey.linkedVisits + (visit.referrerVisitId !== undefined ? 1 : 0);
  const visitCount = visitIds.length;

  let searchQuery = journey.searchQuery;
  let searchEngine = journey.searchEngine;
  if (!searchQuery && visit.searchQuery) {
    searchQuery = visit.searchQuery;
    searchEngine = visit.searchEngine;
  }

  let destinationDomain = journey.destinationDomain;
  let destinationTitle = journey.title;
  if (!visit.isRedirect) {
    destinationDomain = visit.domain;
    destinationTitle = visit.title || visit.domain;
  }

  return {
    ...journey,
    visitIds,
    domains,
    startTime: Math.min(journey.startTime, visit.timestamp),
    endTime: Math.max(journey.endTime, visit.timestamp),
    updatedAt: Math.max(journey.updatedAt, visit.timestamp),
    destinationDomain,
    title: searchQuery ? `Search: ${searchQuery}` : destinationTitle,
    searchQuery,
    searchEngine,
    linkedVisits,
    visitCount,
    confidence: computeConfidence(linkedVisits, visitCount),
    crossDomain: domains.length > 1,
  };
}

/**
 * Rebuild a journey's derived fields from its visit list. Used after pruning,
 * import repair and migration of older records.
 */
export function recomputeJourneyFromVisits(
  journey: JourneyRecord,
  visits: VisitRecord[],
): JourneyRecord | null {
  const sorted = visits
    .filter((v) => typeof v.id === 'number')
    .sort((a, b) => a.timestamp - b.timestamp || (a.id ?? 0) - (b.id ?? 0));
  if (sorted.length === 0) return null;

  const domains: string[] = [];
  for (const v of sorted) if (v.domain && !domains.includes(v.domain)) domains.push(v.domain);

  let destination = sorted[0];
  for (const v of sorted) if (!v.isRedirect) destination = v;
  const searchVisit = sorted.find((v) => !!v.searchQuery);
  const linkedVisits = sorted.filter((v, index) => index > 0 && v.referrerVisitId !== undefined).length;
  const visitCount = sorted.length;
  const startTime = sorted[0].timestamp;
  const endTime = sorted.reduce((max, v) => Math.max(max, v.timestamp), startTime);

  return {
    ...journey,
    visitIds: sorted.map((v) => v.id!),
    domains,
    entryDomain: sorted[0].domain,
    destinationDomain: destination.domain,
    startTime,
    endTime,
    updatedAt: endTime,
    title: searchVisit?.searchQuery
      ? `Search: ${searchVisit.searchQuery}`
      : destination.title || destination.domain || 'Untitled journey',
    searchQuery: searchVisit?.searchQuery,
    searchEngine: searchVisit?.searchEngine,
    linkedVisits,
    visitCount,
    confidence: computeConfidence(linkedVisits, visitCount),
    crossDomain: domains.length > 1,
  };
}

const NAV_TYPE_LABELS: Record<NavigationType, string> = {
  link: 'Link click',
  typed: 'Typed URL',
  auto_bookmark: 'Bookmark',
  auto_subframe: 'Subframe',
  manual_subframe: 'Subframe',
  generated: 'Address bar',
  auto_toplevel: 'Opened link',
  form_submit: 'Form submit',
  reload: 'Reload',
  keyword: 'Search keyword',
  keyword_generated: 'Search keyword',
  spa: 'In-page navigation',
  unknown: 'Navigation',
};

export function labelForNav(type: NavigationType): string {
  return NAV_TYPE_LABELS[type] ?? 'Navigation';
}

export function stepDetail(visit: VisitRecord): string {
  if (visit.searchQuery) return `${visit.searchEngine ?? 'Search'}: “${visit.searchQuery}”`;
  if (visit.qualifiers.includes('client_redirect') || visit.isRedirect) return 'Redirect';
  if (visit.navigationType === 'spa') return 'In-page navigation';
  if (visit.referrerSource === 'opener-tab') return 'Opened in a new tab from the opener page';
  if (visit.navigationType === 'link') {
    return visit.referrerVisitId !== undefined ? 'Clicked a link on the previous page' : 'Link navigation';
  }
  if (visit.navigationType === 'typed' || visit.navigationType === 'generated') return 'Typed in the address bar';
  if (visit.navigationType === 'auto_bookmark') return 'Opened from a bookmark';
  if (visit.navigationType === 'form_submit') return 'Submitted a form';
  if (visit.navigationType === 'auto_toplevel') return 'Opened from another page or script';
  if (visit.navigationType === 'reload') return 'Reload';
  return labelForNav(visit.navigationType);
}

export function journeyDurationMs(journey: JourneyRecord): number {
  return Math.max(0, journey.endTime - journey.startTime);
}

/**
 * A journey is "multi-step" when it has at least two visits.
 */
export function isMultiStep(journey: JourneyRecord): boolean {
  return journey.visitCount >= 2;
}
