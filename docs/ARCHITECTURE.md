# ClickTrace — Architecture

## Overview

```
┌──────────────────────────── Service worker (MV3) ───────────────────────────┐
│ chrome.webNavigation.onCommitted / onHistoryStateUpdated                   │
│ chrome.tabs.onUpdated / onRemoved / onCreated / onReplaced                 │
│ chrome.storage.onChanged                                                   │
│                                                                            │
│  service-worker.ts  ──►  journeys.ts (heuristics)                          │
│         │                 url.ts (normalize, search engines, exclusions)   │
│         ▼                                                                  │
│  db.ts  ──►  IndexedDB "clicktrace": visits, journeys, tabStates, meta     │
└────────────────────────────────────────────────────────────────────────────┘
          ▲ runtime message "clicktrace:data-changed" (after each write)
          │
┌─────────┴───────────┐   ┌───────────────────────────┐
│ popup.html           │   │ explorer.html             │
│ Popup.tsx            │   │ App.tsx + hash router     │
│ reads DB + search    │   │ Overview / Explore /      │
│ writes settings      │   │ Search / Journey /        │
└─────────────────────┘   │ Settings                  │
                          └───────────────────────────┘
         settings both sides: chrome.storage.local "clicktrace:settings"
```

## Data model

**VisitRecord** (`visits` store, auto-increment `id`):

| Field | Meaning |
| --- | --- |
| `url`, `normalizedUrl`, `title`, `domain` | Basic page identity. Normalized URL strips hash, tracking params (`utm_*`, `fbclid`, …), trailing slashes, sorts query keys — used for dedupe and back/forward matching. |
| `timestamp`, `lastVisitedAt`, `visitCount`, `isReload` | First commit time, last activity, how many reloads/reactivations were folded in. |
| `tabId`, `windowId`, `sessionId` | Origin tab; `sessionId` is per browser session. |
| `navigationType`, `qualifiers`, `isRedirect` | Chrome transition type (plus `spa`), transition qualifiers, client redirect flag. |
| `referrerVisitId`, `referrerUrl`, `referrerSource`, `openerVisitId` | Inferred discovery relationship (`same-tab`, `opener-tab`, `none`). |
| `previousVisitId`, `nextVisitId` | Sequence pointers within the tab. |
| `journeyId` | Owning journey. |
| `searchQuery`, `searchEngine` | Extracted from known search result URLs. |

**JourneyRecord** (`journeys` store): `visitIds[]`, `startTime`, `endTime`, `domains[]`, `entryDomain`,
`destinationDomain`, `title`, `searchQuery`, `searchEngine`, `linkedVisits`, `visitCount`, `confidence`,
`crossDomain`, timestamps.

**TabState** (`tabStates` store, key `tabKey = "${sessionId}:${tabId}"`): `currentVisitId`, `history[]`
(visit ID, normalized URL, domain, time), timestamps. Used to link same-tab steps, resolve opener tabs and
reactivate back/forward visits.

**Settings** (`chrome.storage.local` key `clicktrace:settings`): `trackingEnabled`, `retentionDays`,
`excludedDomains[]`, sanitized on every read/write.

Indexes: `visits.timestamp`, `visits.journeyId`, `visits.tabId`, `visits.domain`, `visits.normalizedUrl`;
`journeys.updatedAt`, `journeys.startTime`, `journeys.endTime`.

### Schema versioning

`DB_VERSION = 1`. `runMigrations(db, tx, oldVersion)` creates the stores when `oldVersion < 1` and has a
documented place for future steps (`if (oldVersion < 2) { … }`). `meta.schemaVersion` records the version.
Read paths sanitize every record (`sanitizeVisit`, `sanitizeJourney`, `sanitizeTabState`) so legacy or damaged
rows are repaired or skipped, never crashing a screen.

## Navigation pipeline (`service-worker.ts`)

1. `ensureInit()` (once per worker lifetime): load settings, obtain/create session ID in
   `chrome.storage.session` (clearing tab states on a new session), update badge, enforce retention.
2. `webNavigation.onCommitted` (main frame only):
   - Skip when paused, incognito, non-http(s), or excluded domain (and clear the tab's current pointer so a
     later page does not link across the gap).
   - **Reload** → update the current visit in place and return.
   - **Back/forward** → find the matching history entry, reactivate that visit, truncate forward history.
   - **Duplicate guard** for same normalized URL within 2.5 s.
   - Resolve sources: previous visit in tab first, otherwise opener tab's current visit.
   - `decideJourney()` → append / new with a human-readable reason.
   - Save visit, link `nextVisitId` on the previous visit, create/append journey, update tab history, broadcast,
     schedule a delayed title sync.
3. `webNavigation.onHistoryStateUpdated` → same path with navigation type `spa` (ignores same-URL replaceState;
   updates title if changed).
4. `tabs.onUpdated` → updates the current visit title when the tab still shows the same URL.
5. `tabs.onRemoved` → mark tab closed (blocks late writes), delete its tab state. `tabs.onReplaced` → move
   state to the new tab (prerender replacement).
6. `storage.onChanged` → refresh settings, update badge, prune to the new retention.
7. Runtime message listener clears the in-memory tab cache when the UI clears or replaces data.

Retention cleanup runs via `pruneToRetention(retentionDays)`: delete visits older than the cutoff, rebuild
affected journeys from their remaining visits (or delete empty ones), and repair tab pointers.

## Search pipeline (`search.ts`)

- `tokenize` / `rawTokens`: NFKD normalize, lowercase, split on non-alphanumerics; index side also adds
  camelCase variants.
- Query side removes stop words, drops TLD-only tokens, dedupes.
- `buildSearchIndex(journeys, visits)` creates one `SearchDoc` per journey: weighted field maps, combined term
  weights including stemmed variants, per-visit term maps (for highlighting), and a phrase string.
- `searchJourneys(index, request)`:
  1. Parse time phrases from the query; explicit `from`/`to` override; filter by time and domain.
  2. For each query term, `matchTermInTerms` returns the best of exact/stem, prefix, alias, fuzzy (bounded
     Damerau-Levenshtein).
  3. Score = weighted matches × coverage factor + all-matched bonus + phrase bonus + small recency boost.
  4. Sort by score (or newest for empty queries), then compute matched visits, matched fields (reasons),
     best snippet visit and normalized score for the returned top `limit`.

## UI

- **React 18** with a tiny hash router (`#/overview`, `#/explore`, `#/search?q=…`, `#/journey/:id`,
  `#/settings`). Hash routing lets the popup, overview and graph deep-link into the explorer tab.
- `useLiveData` and `useSettings` hooks subscribe to `chrome.runtime.onMessage`/`chrome.storage.onChanged`
  and debounce reloads, so views update live as pages are browsed.
- **Explore graph:** `buildDomainGraph` aggregates cross-domain transitions from linked steps (weight =
  number of transitions, journey IDs kept). `layoutGraph` runs a deterministic O(n²) force simulation
  synchronously; the React/SVG component supports drag, pan, wheel zoom, hover highlighting, click selection,
  keyboard selection and a side panel.
- **Styling:** CSS custom properties in `src/ui/tokens.css`, shared components in `src/ui/shared.css`,
  explorer styles in `src/explorer/explorer.css`, popup in `src/popup/popup.css`. Glass surfaces use controlled
  `backdrop-filter`, text contrast stays high, and all motion is disabled under `prefers-reduced-motion`.

## Build

Vite builds three Rollup entries from `popup.html`, `explorer.html` and
`src/background/service-worker.ts`. The service worker is emitted as `dist/service-worker.js` (ES module,
`"type": "module"` in the manifest) with shared library code split into `dist/assets/`. `public/` (manifest,
icons) is copied to `dist/`. `tsc --noEmit` runs as part of `npm run build`.
