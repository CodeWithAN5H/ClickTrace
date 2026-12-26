# ClickTrace — Test Results

Test date: December 26, 2026
Environment: Windows, Node.js v24.21.0, npm 11.19.0, Microsoft Edge 159 (Playwright-core 1.5x, headless)

## Commands

```bash
npm run typecheck    # tsc --noEmit (strict)                     PASS
npm test             # vitest run (unit tests)                   PASS — 58/58
npm run build        # tsc --noEmit && vite build                PASS
npm run test:e2e     # node tests/e2e.mjs (real Edge + dist/)    PASS — 18/18
npm run test:installer # node tests/test-installer.mjs (setup)   PASS — 52/52
```

## 1. Unit tests (Vitest, fake-indexeddb) — 58 tests

| File | Tests | Covers |
| --- | --- | --- |
| `tests/url.test.ts` | 8 | URL validation (http/https only), domain extraction, normalization (tracking params, fragments, trailing slash), search-engine query extraction, domain exclusion validation and matching. |
| `tests/journeyLogic.test.ts` | 14 | `decideJourney` heuristics (typed, link, opener tab, client redirect, 30-minute gap, 80-step limit, SPA, bookmark, no source), journey creation/append, destination vs redirect, confidence, recomputation after pruning, labels. |
| `tests/search.test.ts` | 15 | Stop-word removal, stemming, camelCase index tokens, time phrases, natural-language queries, ranking, prefix/fuzzy/alias matching, domain/time filters, empty query, no fabricated semantic matches, matched visits. |
| `tests/db.test.ts` | 11 | IndexedDB CRUD, sorting, per-journey visits, stats, clear all, journey deletion + unlinking, retention pruning (visits, journeys, tab state), zero/negative retention, sanitizing corrupted/legacy records. |
| `tests/exportImport.test.ts` | 5 | Export payload, replace import, merge import with ID remapping, format/version rejection, invalid/orphan record skipping. |
| `tests/settings.test.ts` | 5 | Default settings, no mutation of defaults, duplicate excluded domains, retention clamping, tracking state. |

Result: **58 passed, 0 failed** (6 files).

## 2. End-to-end test in real Edge — `tests/e2e.mjs`

The test launches a persistent headless Edge profile with the unpacked extension from `dist/`, serves local test
sites through a Node HTTP server (`*.clicktrace.test` mapped to loopback, plus `google.com` mapped to loopback
for search-query extraction), drives real clicks/reloads/back navigation, and checks IndexedDB plus the UI.

| # | Scenario (master_prompt §6) | What is verified | Result |
| --- | --- | --- | --- |
| 0 | Manifest | MV3, permissions exactly `tabs`, `webNavigation`, `storage`; no host permissions | PASS |
| 1 | Navigate between websites | Google search → forum → repo recorded as one journey; search query/engine extracted; `referrerVisitId`/`referrerSource` chain; titles captured | PASS |
| 2 | Open links in new tab | Middle/target `_blank` link gets `referrerSource: opener-tab`, `openerVisitId`, appended to opener's journey; back/forward revisit does not duplicate visits | PASS |
| 3 | Refresh pages | Reload increments `visitCount` on the existing visit; visit count unchanged | PASS |
| 4 | SPA navigation | `history.pushState` creates a linked `spa` visit in the same journey; URL change gets its own step | PASS |
| 5 | Redirects | Meta-refresh client redirect: destination recorded and linked to the redirecting page in the same journey | PASS |
| 6 | Repeated domain visits | Second visit to the same domain from a typed URL creates a separate visit and journey; cross-domain flag set | PASS |
| 7 | Close/reopen tabs | Tab state cleared after closing tabs; new tab typed navigation starts a new journey | PASS |
| 8 | Search UI | `#/search?q=That tutorial I found on Reddit` returns the real journey with highlighted matches and path; typo query works; `flask last week` parsed as Last 7 days | PASS |
| 9 | Journey detail | Timeline shows steps, search query, New tab and Destination badges, confidence; "Open destination" opens the exact destination URL | PASS |
| 10 | Overview & Explore | Overview lists journeys and stats; Explore renders graph nodes/edges and node-selection panel with journeys | PASS |
| 11 | Pause / resume | Paused page is not recorded; resumed page is recorded and visits grow | PASS |
| 12 | Excluded domain | Adding `excluded.clicktrace.test` in Settings; visiting it adds no records | PASS |
| 13 | Popup | Recent journeys and stats render; inline search shows top matches; popup search with real data | PASS |
| 14 | Restart browser | Close and relaunch Edge with the same profile: visit count, journey count and IDs are identical; search still works | PASS |
| 15 | Delete journey | Journey detail delete → confirm modal → journey and its visits removed, other journeys intact | PASS |
| 16 | Export / clear / import | Export JSON contains all data; Clear all history empties DB and shows empty overview; Replace import restores exact counts | PASS |
| 17 | Popup pause | Popup status button toggles tracking state and back | PASS |

Result: **18 passed, 0 failed**.

Screenshots taken during the run were reviewed for layout, typography and readability (Overview, Explore,
Search, Journey detail, Settings, Popup and popup search). Issues found during review were fixed: graph labels
clipped at the viewport edge (padding/gravity tuned), and a settings bug where `sanitizeSettings` could mutate
`DEFAULT_SETTINGS.excludedDomains` and duplicate excluded domains (fixed with a fresh array, covered by
`tests/settings.test.ts`). During E2E development the fuzzy matcher was also fixed to use a proper third DP row
for adjacent-letter transpositions (`falsk → flask`), and tab-close races were fixed with a `closedTabs` guard.

Reproduce (screenshots default to the OS temp dir; override with `SHOT_DIR`):

```bash
npm run build
npm run test:e2e
# SHOT_DIR=./shots npm run test:e2e   # optional
```

The E2E test picks Edge/Chrome automatically; set `EDGE_PATH` or `CHROME_PATH` to override. It uses a fresh
temporary profile each run and removes nothing from your real browser profile.

## 3. Windows installer test — `tests/test-installer.mjs` (52 checks)

The test runs `installer/ClickTrace-Setup-1.0.0.exe` silently into a temp folder
(`%TEMP%\clicktrace-installer-test\ClickTrace`), checks the result, then runs the uninstaller silently.

| Area | Checks | Result |
| --- | --- | --- |
| Silent install | Setup exits 0; extension, docs, tools, guide, launcher, icon and `Uninstall.exe` copied; manifest equals `dist/manifest.json`; hashed assets copied | PASS |
| Generated files | `install-info.js` parses and has the extension path, a 32-letter `a–p` ID, matching explorer URL and version; `launch.cmd` has the URL and guide fallback | PASS |
| Shortcuts and registry | Uninstall registry key with `InstallLocation`; Desktop shortcut opens `guide.html`; Start Menu folder with Guide, Explorer and Uninstall shortcuts; Explorer shortcut launches the found browser with the explorer URL | PASS |
| Real browser ID | Installed extension loaded in headless Edge; Edge's service-worker extension ID equals the ID computed during setup; `chrome-extension://<id>/explorer.html` opens and renders | PASS |
| Guide page | Opened from `file://` in headless Edge: shows the installed path, computed ID, matching explorer link, no warning, and the Load unpacked / Developer mode steps | PASS |
| Silent uninstall | Install folder, Desktop shortcut, Start Menu folder and registry entry removed | PASS |

Result: **52 passed, 0 failed**. Reproduce with `npm run installer` and `npm run test:installer`.

Not covered by the automated installer test: the interactive wizard pages (Welcome, Directory, Finish and the
Finish-page “Open the setup guide” action) and the installed setup's SmartScreen warning, because they need a
real desktop click-through. Silent install uses the same install section. The uninstall button inside the
interactive wizard was not clicked; silent uninstall runs the same uninstall section.

## 4. Manual checklist (after loading `dist/` unpacked)

1. Open `edge://extensions`, load unpacked `dist/`, pin the extension.
2. Browse a search engine, open a result, follow a link from a forum, open a link in a new tab.
3. Open the popup → recent journeys and inline search show the new journey.
4. Click **Open explorer** → Overview, Explore (drag/zoom nodes), Search with `tutorial reddit`, Journey detail
   → **Open destination**.
5. Reload a page and confirm the journey does not gain a duplicate step.
6. Restart the browser and confirm the journeys remain.
7. Pause tracking in the popup or sidebar, visit a page, confirm it is not recorded, then resume.
8. Add a domain in Settings → Excluded domains, visit it, confirm it is not recorded.
9. Settings → Export JSON, Clear all history, confirm empty states, Import (Replace), confirm data returns.

## Not covered by automated tests

- Chrome (only Edge was available on this machine); both use the same Chromium MV3 APIs.
- Real-world remote sites, corporate proxies and network quirks (the test uses local hosts only).
- Incognito mode (cannot be automated in Playwright; the `tab.incognito` check is in the worker).
- Very large histories (performance of the in-memory search index and graph beyond a few hundred journeys).
- `prefers-reduced-motion`, screen readers and high-contrast display modes were implemented but not
  instrumented in automated tests.
