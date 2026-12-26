import type { JourneyRecord, NavigationType, Settings, TabState, VisitRecord } from '../lib/types';
import {
  clearTabStates,
  deleteTabState,
  getJourney,
  getTabState,
  getVisit,
  pruneToRetention,
  putTabState,
  saveJourney,
  saveVisit,
} from '../lib/db';
import {
  appendVisitToJourney,
  createJourneyForVisit,
  decideJourney,
  JOURNEY_GAP_MS,
  type JourneySource,
} from '../lib/journeys';
import {
  extractSearch,
  getDomain,
  isExcludedDomain,
  isMeaningfulTitle,
  isValidTrackableUrl,
  normalizeTransition,
  normalizeUrl,
} from '../lib/url';
import {
  DEFAULT_SETTINGS,
  isTrackingActive,
  loadSettings,
  sanitizeSettings,
  SETTINGS_KEY,
} from '../lib/settings';

const MAX_HISTORY = 80;
const DUPLICATE_WINDOW_MS = 2500;
const CLEANUP_EVERY_N_WRITES = 25;

const tabMemory = new Map<number, TabState>();
/** Tab IDs closed during this worker lifetime; late async writes must not revive their state. */
const closedTabs = new Set<number>();
let sessionId: string | null = null;
let settings: Settings = { ...DEFAULT_SETTINGS, excludedDomains: [] };
let initPromise: Promise<void> | null = null;
let writesSinceCleanup = 0;

function logError(context: string, error: unknown): void {
  console.warn(`[ClickTrace] ${context}:`, error);
}

function broadcast(kind: string, journeyId?: number, visitId?: number): void {
  try {
    const result = chrome.runtime.sendMessage({
      type: 'clicktrace:data-changed',
      kind,
      journeyId,
      visitId,
    }) as unknown;
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      (result as Promise<unknown>).catch(() => undefined);
    }
  } catch {
    // No UI is listening.
  }
}

async function updateBadge(): Promise<void> {
  try {
    await chrome.action.setBadgeText({ text: settings.trackingEnabled ? '' : 'II' });
    if (!settings.trackingEnabled) {
      await chrome.action.setBadgeBackgroundColor({ color: '#d79a4a' });
    }
    await chrome.action.setTitle({
      title: settings.trackingEnabled ? 'ClickTrace — tracking is on' : 'ClickTrace — tracking is paused',
    });
  } catch {
    // Badge is cosmetic.
  }
}

async function runCleanup(force = false): Promise<void> {
  if (!force && writesSinceCleanup < CLEANUP_EVERY_N_WRITES) return;
  writesSinceCleanup = 0;
  try {
    await pruneToRetention(settings.retentionDays, Date.now());
  } catch (error) {
    logError('retention cleanup failed', error);
  }
}

async function init(): Promise<void> {
  settings = await loadSettings();

  let sid: string | null = null;
  try {
    const stored = await chrome.storage.session.get('ctSessionId');
    sid = typeof stored?.ctSessionId === 'string' ? stored.ctSessionId : null;
    if (!sid) {
      sid = crypto.randomUUID();
      await chrome.storage.session.set({ ctSessionId: sid });
      // A new browser session means old tab IDs are meaningless.
      await clearTabStates();
    }
  } catch (error) {
    logError('session init failed', error);
    sid = sid ?? crypto.randomUUID();
  }
  sessionId = sid;
  tabMemory.clear();
  await updateBadge();
  await runCleanup(true);
}

async function ensureInit(): Promise<void> {
  if (!initPromise) {
    initPromise = init().catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

// ---------------------------------------------------------------------------
// Tab state helpers
// ---------------------------------------------------------------------------

function tabKeyFor(tabId: number): string {
  return `${sessionId ?? 'nosession'}:${tabId}`;
}

async function loadTabState(tabId: number): Promise<TabState | undefined> {
  const mem = tabMemory.get(tabId);
  if (mem && mem.sessionId === sessionId) return mem;
  if (mem) tabMemory.delete(tabId);
  const stored = await getTabState(tabKeyFor(tabId));
  if (stored && stored.sessionId === sessionId) {
    tabMemory.set(tabId, stored);
    return stored;
  }
  return undefined;
}

function createTabState(tabId: number, windowId?: number): TabState {
  const now = Date.now();
  return {
    tabKey: tabKeyFor(tabId),
    tabId,
    windowId,
    sessionId: sessionId ?? 'nosession',
    currentVisitId: undefined,
    history: [],
    lastActivity: now,
    createdAt: now,
  };
}

async function persistTabState(state: TabState): Promise<void> {
  if (closedTabs.has(state.tabId)) return;
  state.lastActivity = Math.max(state.lastActivity, Date.now());
  tabMemory.set(state.tabId, state);
  try {
    await putTabState(state);
  } catch (error) {
    logError('could not persist tab state', error);
  }
}

async function clearCurrentPointer(tabId: number): Promise<void> {
  const state = await loadTabState(tabId);
  if (!state || state.currentVisitId === undefined) return;
  state.currentVisitId = undefined;
  await persistTabState(state);
}

async function getTabInfo(tabId: number): Promise<chrome.tabs.Tab | null> {
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    return null;
  }
}

async function sourceFromVisit(visit: VisitRecord | undefined): Promise<JourneySource | null> {
  if (!visit || visit.id === undefined) return null;
  const journey =
    visit.journeyId !== undefined ? (await getJourney(visit.journeyId)) ?? null : null;
  return { visit, journey };
}

async function getOpenerVisit(openerTabId: number, tabId: number): Promise<VisitRecord | undefined> {
  if (openerTabId === tabId) return undefined;
  const state = await loadTabState(openerTabId);
  if (!state) return undefined;
  const visitId = state.currentVisitId ?? state.history[state.history.length - 1]?.visitId;
  if (visitId === undefined) return undefined;
  return getVisit(visitId);
}

async function touchJourneyForVisit(visit: VisitRecord): Promise<void> {
  if (visit.journeyId === undefined || visit.id === undefined) return;
  const journey = await getJourney(visit.journeyId);
  if (!journey) return;
  let changed = false;
  const isLast = journey.visitIds[journey.visitIds.length - 1] === visit.id;
  if (isLast && !journey.searchQuery && !visit.isRedirect) {
    const newTitle = visit.title || visit.domain;
    if (journey.title !== newTitle) {
      journey.title = newTitle;
      changed = true;
    }
    if (journey.destinationDomain !== visit.domain) {
      journey.destinationDomain = visit.domain;
      changed = true;
    }
  }
  if (changed) await saveJourney(journey);
}

// ---------------------------------------------------------------------------
// Recording a new visit
// ---------------------------------------------------------------------------

interface FinalizeParams {
  tabId: number;
  windowId?: number;
  tabInfo: chrome.tabs.Tab | null;
  rawUrl: string;
  normUrl: string;
  domain: string;
  navType: NavigationType;
  qualifiers: string[];
  isSpa: boolean;
  isRedirect: boolean;
  state: TabState;
  previous: JourneySource | null;
  opener: JourneySource | null;
  now: number;
}

async function finalizeVisit(params: FinalizeParams): Promise<void> {
  const { tabId, windowId, tabInfo, rawUrl, normUrl, domain, navType, qualifiers, isSpa, isRedirect, state, previous, opener, now } = params;

  const decision = decideJourney({
    navigationType: navType,
    qualifiers,
    isSpa,
    previous,
    opener,
    now,
  });

  const sourceVisit: VisitRecord | undefined =
    decision.sourceVisitId !== undefined
      ? previous?.visit.id === decision.sourceVisitId
        ? previous.visit
        : opener?.visit.id === decision.sourceVisitId
          ? opener.visit
          : undefined
      : undefined;

  const search = extractSearch(rawUrl);
  const tabTitle = isMeaningfulTitle(tabInfo?.title) ? tabInfo!.title.trim() : '';
  const title = tabTitle || search?.query || domain;

  const visit: VisitRecord = {
    url: rawUrl,
    normalizedUrl: normUrl,
    title: title.slice(0, 400),
    domain,
    timestamp: now,
    lastVisitedAt: now,
    tabId,
    windowId,
    sessionId: sessionId ?? 'nosession',
    navigationType: navType,
    qualifiers,
    source: 'webNavigation',
    isRedirect,
    isReload: navType === 'reload',
    referrerVisitId: decision.sourceVisitId,
    referrerUrl: sourceVisit?.url,
    referrerSource: decision.referrerSource,
    openerVisitId: opener?.visit.id,
    previousVisitId: previous?.visit.id,
    nextVisitId: undefined,
    journeyId: undefined,
    searchQuery: search?.query,
    searchEngine: search?.engine,
    visitCount: 1,
  };

  const visitId = await saveVisit(visit);
  visit.id = visitId;

  // Link the previous step in this tab to the new step.
  if (previous?.visit.id !== undefined) {
    previous.visit.nextVisitId = visitId;
    await saveVisit(previous.visit);
  }

  // Create or extend the journey.
  let journey: JourneyRecord;
  const sourceJourney =
    decision.sourceJourneyId !== undefined
      ? previous?.journey?.id === decision.sourceJourneyId
        ? previous.journey
        : opener?.journey?.id === decision.sourceJourneyId
          ? opener.journey
          : (await getJourney(decision.sourceJourneyId)) ?? null
      : null;

  if (decision.mode === 'append' && sourceJourney && sourceJourney.id !== undefined) {
    journey = appendVisitToJourney(sourceJourney, visit);
    await saveJourney(journey);
    visit.journeyId = journey.id;
    await saveVisit(visit);
  } else {
    journey = createJourneyForVisit(visit);
    const journeyId = await saveJourney(journey);
    journey.id = journeyId;
    visit.journeyId = journeyId;
    await saveVisit(visit);
  }

  // Update tab sequence state.
  state.currentVisitId = visitId;
  state.history = [...state.history, { visitId, normalizedUrl: normUrl, domain, timestamp: now }].slice(
    -MAX_HISTORY,
  );
  if (windowId !== undefined) state.windowId = windowId;
  await persistTabState(state);

  writesSinceCleanup += 1;
  await runCleanup(false);
  broadcast('visit', journey.id, visitId);

  // Titles often arrive after the commit event.
  scheduleTitleSync(tabId, visitId);
}

function scheduleTitleSync(tabId: number, visitId: number): void {
  setTimeout(() => {
    void (async () => {
      try {
        const state = await loadTabState(tabId);
        if (!state || state.currentVisitId !== visitId) return;
        const tab = await getTabInfo(tabId);
        if (!tab || tab.incognito || !isMeaningfulTitle(tab.title)) return;
        const visit = await getVisit(visitId);
        if (!visit || visit.id === undefined) return;
        if (tab.url && isValidTrackableUrl(tab.url) && normalizeUrl(tab.url) !== visit.normalizedUrl) return;
        const title = tab.title.trim().slice(0, 400);
        if (!title || title === visit.title) return;
        const updated = { ...visit, title };
        await saveVisit(updated);
        await touchJourneyForVisit(updated);
        broadcast('visit-updated', updated.journeyId, updated.id);
      } catch (error) {
        logError('title sync failed', error);
      }
    })();
  }, 1200);
}

// ---------------------------------------------------------------------------
// Navigation handlers
// ---------------------------------------------------------------------------

interface NavEvent {
  tabId: number;
  frameId: number;
  url: string;
  transitionType: string;
  transitionQualifiers: string[];
}

async function handleCommitted(event: NavEvent): Promise<void> {
  await ensureInit();
  const { tabId, frameId, url } = event;
  if (frameId !== 0 || tabId < 0) return;

  if (!isTrackingActive(settings)) {
    await clearCurrentPointer(tabId);
    return;
  }

  const tabInfo = await getTabInfo(tabId);
  if (!tabInfo) return;
  if (tabInfo.incognito) return;

  if (!isValidTrackableUrl(url)) {
    await clearCurrentPointer(tabId);
    return;
  }
  const domain = getDomain(url);
  if (!domain || isExcludedDomain(domain, settings.excludedDomains)) {
    await clearCurrentPointer(tabId);
    return;
  }

  const state = (await loadTabState(tabId)) ?? createTabState(tabId, tabInfo.windowId);
  const qualifiers = [...event.transitionQualifiers];
  const navType = normalizeTransition(event.transitionType, qualifiers);
  const normUrl = normalizeUrl(url);
  const now = Date.now();
  const currentVisit =
    state.currentVisitId !== undefined ? await getVisit(state.currentVisitId) : undefined;

  // 1. Reload: fold into the existing visit. A refresh is not a new discovery.
  if (navType === 'reload' && !qualifiers.includes('forward_back') && currentVisit && currentVisit.id !== undefined) {
    const visit: VisitRecord = {
      ...currentVisit,
      lastVisitedAt: now,
      visitCount: currentVisit.visitCount + 1,
      isReload: true,
    };
    if (isMeaningfulTitle(tabInfo.title)) visit.title = tabInfo.title.trim().slice(0, 400);
    await saveVisit(visit);
    await touchJourneyForVisit(visit);
    await persistTabState(state);
    broadcast('visit-updated', visit.journeyId, visit.id);
    return;
  }

  // 2. Back/forward: reactivate the earlier step instead of creating a duplicate.
  if (qualifiers.includes('forward_back')) {
    const history = state.history;
    let matchIndex = -1;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].normalizedUrl === normUrl) {
        matchIndex = i;
        break;
      }
    }
    if (matchIndex >= 0) {
      const target = await getVisit(history[matchIndex].visitId);
      if (target && target.id !== undefined) {
        const visit: VisitRecord = {
          ...target,
          lastVisitedAt: now,
          visitCount: target.visitCount + 1,
        };
        if (isMeaningfulTitle(tabInfo.title)) visit.title = tabInfo.title.trim().slice(0, 400);
        await saveVisit(visit);
        await touchJourneyForVisit(visit);
        state.history = history.slice(0, matchIndex + 1);
        state.currentVisitId = visit.id;
        await persistTabState(state);
        broadcast('visit-updated', visit.journeyId, visit.id);
        return;
      }
      // The old visit no longer exists (for example after pruning). Drop stale history.
      state.history = history.slice(0, Math.max(0, matchIndex));
    }
  }

  // 3. Duplicate commit guard (for example duplicated events around redirects).
  if (currentVisit && currentVisit.normalizedUrl === normUrl && now - currentVisit.lastVisitedAt < DUPLICATE_WINDOW_MS) {
    return;
  }

  // 4. Resolve discovery sources: same-tab previous step, then opener tab.
  let previous: JourneySource | null = null;
  if (currentVisit) previous = await sourceFromVisit(currentVisit);

  let opener: JourneySource | null = null;
  if (!previous && tabInfo.openerTabId !== undefined) {
    const openerVisit = await getOpenerVisit(tabInfo.openerTabId, tabId);
    if (openerVisit && now - openerVisit.lastVisitedAt <= JOURNEY_GAP_MS * 2) {
      opener = await sourceFromVisit(openerVisit);
    }
  }

  await finalizeVisit({
    tabId,
    windowId: tabInfo.windowId,
    tabInfo,
    rawUrl: url,
    normUrl,
    domain,
    navType,
    qualifiers,
    isSpa: false,
    isRedirect: qualifiers.includes('client_redirect'),
    state,
    previous,
    opener,
    now,
  });
}

async function handleHistoryState(event: { tabId: number; frameId: number; url: string }): Promise<void> {
  await ensureInit();
  const { tabId, frameId, url } = event;
  if (frameId !== 0 || tabId < 0) return;
  if (!isTrackingActive(settings)) return;

  const tabInfo = await getTabInfo(tabId);
  if (!tabInfo || tabInfo.incognito) return;
  if (!isValidTrackableUrl(url)) return;
  const domain = getDomain(url);
  if (!domain || isExcludedDomain(domain, settings.excludedDomains)) {
    await clearCurrentPointer(tabId);
    return;
  }

  const state = await loadTabState(tabId);
  if (!state) return; // This tab has no tracked page yet.

  const normUrl = normalizeUrl(url);
  const now = Date.now();
  const currentVisit =
    state.currentVisitId !== undefined ? await getVisit(state.currentVisitId) : undefined;

  if (currentVisit && currentVisit.id !== undefined && currentVisit.normalizedUrl === normUrl) {
    // replaceState on the same document URL: same step, maybe a new title.
    if (isMeaningfulTitle(tabInfo.title) && tabInfo.title.trim() !== currentVisit.title) {
      const updated = { ...currentVisit, title: tabInfo.title.trim().slice(0, 400), lastVisitedAt: now };
      await saveVisit(updated);
      await touchJourneyForVisit(updated);
      broadcast('visit-updated', updated.journeyId, updated.id);
    }
    return;
  }

  const previous = currentVisit ? await sourceFromVisit(currentVisit) : null;
  await finalizeVisit({
    tabId,
    windowId: tabInfo.windowId,
    tabInfo,
    rawUrl: url,
    normUrl,
    domain,
    navType: 'spa',
    qualifiers: [],
    isSpa: true,
    isRedirect: false,
    state,
    previous,
    opener: null,
    now,
  });
}

async function handleTabUpdated(
  tabId: number,
  changeInfo: chrome.tabs.TabChangeInfo,
  tab: chrome.tabs.Tab,
): Promise<void> {
  if (tab.incognito) return;
  if (!changeInfo.title || !isMeaningfulTitle(changeInfo.title)) return;
  await ensureInit();
  if (!isTrackingActive(settings)) return;

  const state = await loadTabState(tabId);
  if (!state || state.currentVisitId === undefined) return;
  const visit = await getVisit(state.currentVisitId);
  if (!visit || visit.id === undefined) return;

  // Ignore late title events from a page the tab is no longer showing.
  const tabUrl = tab.url || changeInfo.url;
  if (tabUrl && isValidTrackableUrl(tabUrl) && normalizeUrl(tabUrl) !== visit.normalizedUrl) return;

  const title = changeInfo.title.trim().slice(0, 400);
  if (!title || title === visit.title) return;

  const updated: VisitRecord = { ...visit, title };
  await saveVisit(updated);
  await touchJourneyForVisit(updated);
  broadcast('visit-updated', updated.journeyId, updated.id);
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  void ensureInit().catch((error) => logError('onInstalled init failed', error));
});

chrome.runtime.onStartup.addListener(() => {
  void ensureInit().catch((error) => logError('onStartup init failed', error));
});

chrome.webNavigation.onCommitted.addListener((details) => {
  void handleCommitted({
    tabId: details.tabId,
    frameId: details.frameId,
    url: details.url,
    transitionType: details.transitionType,
    transitionQualifiers: [...details.transitionQualifiers],
  }).catch((error) => logError('onCommitted failed', error));
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  void handleHistoryState({
    tabId: details.tabId,
    frameId: details.frameId,
    url: details.url,
  }).catch((error) => logError('onHistoryStateUpdated failed', error));
});

// Hash-only changes (anchors) stay on the same visit and are intentionally ignored.

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  void handleTabUpdated(tabId, changeInfo, tab).catch((error) => logError('tabs.onUpdated failed', error));
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id !== undefined) closedTabs.delete(tab.id);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  closedTabs.add(tabId);
  tabMemory.delete(tabId);
  void (async () => {
    try {
      await ensureInit();
      await deleteTabState(tabKeyFor(tabId));
    } catch (error) {
      logError('tab cleanup failed', error);
    }
  })();
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  void (async () => {
    try {
      await ensureInit();
      const state = await loadTabState(removedTabId);
      if (state) {
        const moved: TabState = { ...state, tabId: addedTabId, tabKey: tabKeyFor(addedTabId) };
        await persistTabState(moved);
        tabMemory.delete(removedTabId);
        await deleteTabState(tabKeyFor(removedTabId));
      }
    } catch (error) {
      logError('tab replace failed', error);
    }
  })();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message && typeof message === 'object' && (message as { type?: string }).type === 'clicktrace:clear-memory') {
    tabMemory.clear();
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[SETTINGS_KEY]) return;
  settings = sanitizeSettings(changes[SETTINGS_KEY].newValue);
  void updateBadge();
  void pruneToRetention(settings.retentionDays, Date.now()).catch((error) =>
    logError('retention cleanup failed', error),
  );
  broadcast('settings');
});

// Warm up early so the first navigation is fast.
void ensureInit().catch((error) => logError('startup init failed', error));
