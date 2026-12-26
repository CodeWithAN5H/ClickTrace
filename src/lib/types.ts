export type NavigationType =
  | 'link'
  | 'typed'
  | 'auto_bookmark'
  | 'auto_subframe'
  | 'manual_subframe'
  | 'generated'
  | 'auto_toplevel'
  | 'form_submit'
  | 'reload'
  | 'keyword'
  | 'keyword_generated'
  | 'spa'
  | 'unknown';

export type ReferrerSource = 'same-tab' | 'opener-tab' | 'none';

export interface VisitRecord {
  id?: number;
  url: string;
  normalizedUrl: string;
  title: string;
  domain: string;
  timestamp: number;
  lastVisitedAt: number;
  tabId: number;
  windowId?: number;
  sessionId: string;
  navigationType: NavigationType;
  qualifiers: string[];
  source: 'webNavigation' | 'tabs-fallback';
  isRedirect: boolean;
  isReload: boolean;
  referrerVisitId?: number;
  referrerUrl?: string;
  referrerSource: ReferrerSource;
  openerVisitId?: number;
  previousVisitId?: number;
  nextVisitId?: number;
  journeyId?: number;
  searchQuery?: string;
  searchEngine?: string;
  visitCount: number;
}

export interface JourneyRecord {
  id?: number;
  createdAt: number;
  startTime: number;
  endTime: number;
  updatedAt: number;
  visitIds: number[];
  domains: string[];
  entryDomain: string;
  destinationDomain: string;
  title: string;
  searchQuery?: string;
  searchEngine?: string;
  linkedVisits: number;
  visitCount: number;
  confidence: number;
  crossDomain: boolean;
}

export interface TabHistoryEntry {
  visitId: number;
  normalizedUrl: string;
  domain: string;
  timestamp: number;
}

export interface TabState {
  tabKey: string;
  tabId: number;
  windowId?: number;
  sessionId: string;
  currentVisitId?: number;
  history: TabHistoryEntry[];
  lastActivity: number;
  createdAt: number;
}

export interface Settings {
  trackingEnabled: boolean;
  retentionDays: number;
  excludedDomains: string[];
}

export interface ExportPayload {
  app: 'ClickTrace';
  format: 'clicktrace-export';
  version: number;
  exportedAt: string;
  settings: Settings;
  journeys: JourneyRecord[];
  visits: VisitRecord[];
}

export interface DataStats {
  visits: number;
  journeys: number;
  domains: number;
  earliest?: number;
  latest?: number;
}
