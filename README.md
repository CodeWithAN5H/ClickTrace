# ClickTrace

**Local-first browsing journey memory — Chromium extension (Manifest V3).**

Traditional history stores single URLs. ClickTrace stores the links between them, so you can later ask
*"that GitHub repository I found through a Reddit discussion about Python"* and get the whole trail back:

```
Google Search → Reddit discussion → GitHub repository → Documentation
```

Everything runs offline after installation. There is no backend, no account, no telemetry and no external API.

---

## Screens

Real screenshots from the end-to-end test run (see [docs/screenshots](docs/screenshots)):

| Overview | Journey detail |
| --- | --- |
| ![Overview](docs/screenshots/overview.png) | ![Journey detail](docs/screenshots/journey.png) |

| Explore graph | Search |
| --- | --- |
| ![Explore](docs/screenshots/explore.png) | ![Search](docs/screenshots/search.png) |

| Settings | Popup |
| --- | --- |
| ![Settings](docs/screenshots/settings.png) | ![Popup](docs/screenshots/popup.png) |

---

## Quick start

Requirements: Node.js 20+ (tested on Node 24), npm 10+, Chrome 116+ or Edge 116+ (tested on Edge 159).

```bash
npm install
npm run build          # typecheck + build the extension into dist/
```

Load it in the browser:

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.
4. Pin ClickTrace from the extensions menu. Open the popup, then **Open explorer**.

For development with automatic rebuilds on save:

```bash
npm run dev            # vite build --watch
```

Reload the extension in `chrome://extensions` after a rebuild (and refresh open explorer tabs).

---

## Windows installer (.exe)

`installer/ClickTrace-Setup-1.0.0.exe` is a per-user Windows setup built with NSIS 3. It needs no administrator
rights and does not touch your browser profile.

Default install folder: `%LOCALAPPDATA%\Programs\ClickTrace`

| Item | What it is |
| --- | --- |
| `extension\` | The extension files (same content as `dist\`). Load this folder in the browser. |
| `docs\` | README, PRIVACY, LIMITATIONS, TESTING, ARCHITECTURE. |
| `guide.html` | Local setup guide. Shows the installed path and the computed extension ID. |
| `launch.cmd` | Fallback launcher: opens the explorer URL in Edge or Chrome, or the guide if no browser is found. |
| `installer\ClickTrace-Setup-1.0.0.exe` | The setup itself. |

What the setup does:

1. Copies the extension, docs and guide into the install folder.
2. Computes the Chromium extension ID for `<install folder>\extension`. For unpacked extensions, Chromium hashes
the absolute Windows path as UTF-16LE with SHA-256, takes the first 32 hex characters and maps hex digits `0–f` to
letters `a–p`. PowerShell does this during setup; the ID is stored in `install-info.js` and in the shortcuts.
3. Writes `install-info.js` (path, ID, explorer URL) for the guide and `launch.cmd`.
4. Creates shortcuts: Desktop **ClickTrace** (opens the guide), Start Menu **ClickTrace → ClickTrace Guide**,
**ClickTrace Explorer** (opens `chrome-extension://<id>/explorer.html` in Edge/Chrome) and **Uninstall ClickTrace**.
5. Adds an uninstall entry under Windows Settings → Apps.
6. Opens the setup guide on the Finish page (skipped in silent installs).

**One-time browser step.** Edge and Chrome do not let an installer silently load an unpacked extension. After setup,
the guide opens and shows how:

1. Open `edge://extensions` or `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the installed `extension` folder (the guide has a **Copy folder path** button).
4. Pin ClickTrace, then click **Open ClickTrace Explorer** in the guide (or use the Start Menu shortcut).

Silent install for scripts: `ClickTrace-Setup-1.0.0.exe /S /D=C:\Path\To\ClickTrace` (`/D=` must be last, no quotes).
Uninstall silently with `"<install folder>\Uninstall.exe" /S`. Uninstalling removes files, shortcuts and the registry
entry; browsing data in the browser profile is kept (clear it in ClickTrace Settings first if you want it gone).

Rebuild and test the setup:

```bash
npm run installer        # build dist/, then installer/ClickTrace-Setup-<version>.exe
npm run test:installer   # silent install + real Edge extension-ID check + silent uninstall
```

`scripts/build-installer.mjs` uses `NSIS_MAKENSIS` if set, then `.cache/nsis`, then `makensis` on PATH. If none
is found, it downloads NSIS 3.11 from SourceForge into `.cache/nsis`.

Notes: the setup is not code-signed, so Windows SmartScreen can warn on first run (More info → Run anyway).
The setup does not change browser policy and does not force-install the extension.

---

## What you can do

| Screen | What it does |
| --- | --- |
| **Popup** (`384 × 568`) | Quick search, top matches, recent journeys, stats, pause/resume, open explorer. |
| **Overview** | Quick search, activity summary, recent journeys with their domain path. |
| **Explore** | Interactive force-directed domain graph: drag nodes, scroll to zoom, click a node to inspect journeys through that domain; strongest connections list. |
| **Search** | Full-text search with time phrase parsing (`last week`, `yesterday`, `in the past 3 days`, …), domain filter, sort, highlighted matches and a relative score. |
| **Journey detail** | Chronological timeline of how a destination was reached, confidence badge, relationship notes, open any step or the destination, delete the journey. |
| **Settings** | Pause tracking, what is and is not stored, excluded domains, retention, export/import JSON, clear all history, permission explanation. |

---

## How journeys are reconstructed

Each main-frame navigation commit on an `http(s)` page becomes a **visit** (URL, title, domain, timestamp, tab,
navigation type). Visits are grouped into a **journey** with these heuristics (constants in
`src/lib/journeys.ts`):

1. **Continuation signals**
   - A link/form navigation from the previous page in the same tab appends to that page's journey.
   - A link opened in a new tab appends to the journey of the opener tab's current visit
     (`tabs.Tab.openerTabId`).
   - In-page SPA navigation (`webNavigation.onHistoryStateUpdated`) appends as a step.
   - Client redirect chains (meta refresh / JS redirect) stay in the same journey.
2. **New journey signals**
   - Typed URL, address bar, bookmark, keyword search (fresh intent).
   - A gap of more than **30 minutes** since the journey's last recorded step.
   - A journey longer than **80 steps**.
   - No source page (new tab without opener, restored session, first page after install).
   - The link is still recorded as an inferred referrer but starts a new journey after a gap.
3. **Not a new discovery**
   - **Reloads** update the existing visit (`lastVisitedAt`, `visitCount`, title) instead of adding a step.
   - **Back/forward** revisits reactivate the earlier step in that tab instead of duplicating it.
   - **Hash-only** changes are ignored.
   - Duplicate commits within 2.5 s are ignored.
4. **Search queries**
   - For known search engines (Google, Bing, DuckDuckGo, Brave, Startpage, Ecosia, Yahoo, Yandex, Kagi,
     YouTube, Reddit, GitHub, Stack Overflow, npm, PyPI) the query string is extracted from the URL and stored
     on the visit and journey. Journeys that start with a search get a title `Search: <query>`.

**Confidence** is the share of steps that have a recorded link or opener relationship. It is shown in the
journey header and explained in the UI. The browser does not expose the HTTP `Referer` header, so the source
page is always *inferred* from tab order, opener tabs and timing. ClickTrace never claims to know your complete
browsing history.

---

## Local search engine

`src/lib/search.ts` implements a fully local ranked search over stored journeys:

- Tokenization, diacritic normalization, camelCase index variants, English stop-word removal for queries.
- Light stemming (`tutorials → tutorial`, `libraries → library`).
- Prefix matching (`pass → password`).
- Fuzzy matching with bounded Damerau-Levenshtein distance (`gihub → github`, `falsk → flask`).
- A small hand-written alias list for descriptive words (e.g. *discussion → forum, reddit, ycombinator*;
  *documentation → docs, reference, api*).
- Field weights: search query (4.2) > page title (3.0) > domain (3.2) > URL path/search (1.5).
- Query coverage, phrase bonus, a small recency boost, time-phrase parsing and domain filtering.

This is **not semantic AI search**. It matches literal words, stems, prefixes, typos and aliases. An unknown
topic with no shared words returns no results, and the UI says so.

---

## Data management

- **Storage:** IndexedDB database `clicktrace` (versioned, with a migration hook) plus `chrome.storage.local`
  for settings. Tab state lives in IndexedDB keyed by browser session + tab ID; the session ID lives in
  `chrome.storage.session` so it resets on browser restart.
- **Retention:** configurable (7 / 30 / 90 / 180 / 365 days or forever). Old visits are pruned on startup,
  every 25 new visits, and when the setting changes. Journeys are rebuilt or removed when they lose steps.
- **Delete:** delete one journey (with its visits and unlinked references) or clear all history.
- **Export / import:** JSON export of journeys, visits and settings. Import supports **Replace** (wipe and
  restore with original IDs) and **Merge** (append with remapped IDs). Invalid/orphan records are skipped and
  counted. Corrupted rows in the database are sanitized or skipped on read.
- **Empty / outdated data:** empty states on every screen; sanitizers fill defaults for legacy records.

---

## Privacy and permissions

Permissions requested: **`tabs`**, **`webNavigation`**, **`storage`**. No host permissions, so ClickTrace
cannot read page contents, inject scripts, or access tabs' DOM.

- No network requests from the extension. Fonts are bundled locally. Favicons are not fetched; domain
  monograms are generated locally.
- Incognito tabs are skipped even if the extension is allowed in incognito.
- Paused tracking records nothing; excluded domains and their subdomains are skipped.
- Never stored: page contents, form data, passwords, keystrokes, cookies, request bodies.

See [docs/PRIVACY.md](docs/PRIVACY.md) for the full permission and privacy documentation.

---

## Testing

```bash
npm run typecheck      # TypeScript, strict
npm test               # Vitest unit tests (58 tests across 6 files)
npm run build          # builds dist/
npm run test:e2e       # real Edge/Chromium end-to-end test (18 scenarios)
npm run test:installer # Windows setup: silent install, Edge ID check, silent uninstall
```

The end-to-end test (`tests/e2e.mjs`) launches headless Microsoft Edge with the built extension, serves fake
sites on local `*.clicktrace.test` hosts (plus `google.com` mapped to loopback), and verifies tracking,
storage, search, UI, restart persistence, pause/resume, domain exclusion, deletion, export/import and the
popup. See [docs/TESTING.md](docs/TESTING.md) for results and the manual checklist.

---

## Known limitations

See [docs/LIMITATIONS.md](docs/LIMITATIONS.md). The most important ones:

- The HTTP `Referer` header is not available to extensions. Referrer relationships are inferred from tab
  sequence, opener tab and timing.
- Journeys are built online, one visit at a time. There is no retroactive merge/split editor.
- The 30-minute inactivity threshold can split journeys after long reads, and can join unrelated pages when
  the page sat open for a long time and a link was clicked.
- Hash-only SPA routing is treated as the same page.
- Search loads its index into memory per page; it is designed for typical personal history sizes, not
  hundreds of thousands of visits.
- No semantic embeddings. Search is lexical with the heuristics listed above.

---

## Project structure

```
popup.html / explorer.html     Vite HTML entries
public/manifest.json           MV3 manifest
public/icons/                  Generated PNG icons
src/background/service-worker.ts   Navigation tracking, journeys, retention, badge, messages
src/lib/                       Types, URL helpers, DB, journeys, search, graph, export/import, settings
src/popup/                     Compact popup React app
src/explorer/                  Full-page React app (pages + components + CSS)
src/ui/                        Shared tokens, components (Logo, Icons, TracePath), live hooks, formatting
tests/                         Vitest unit tests + Playwright API E2E test (tests/e2e.mjs)
scripts/make-icons.mjs         Dependency-free PNG + Windows .ico icon generator
scripts/build-installer.mjs    NSIS setup build script (downloads NSIS into .cache/ if needed)
installer/                     NSIS script, setup guide page, extension-ID script, generated .ico
installer/ClickTrace-Setup-1.0.0.exe   Windows setup (per-user)
docs/                          Privacy, testing results, limitations, architecture
```

## Development summary

Built in one pass as a complete V1:

- **Tracking:** `webNavigation.onCommitted` (+ `onHistoryStateUpdated`, `tabs.onUpdated` titles, `onRemoved`,
  `onReplaced`) with `webNavigation` transition types and qualifiers, duplicate guard, reload/back-forward
  folding, opener-tab linking, and a service-worker session model that survives worker suspension.
- **Storage:** IndexedDB with sanitizers, migrations hook, retention pruning, journey-aware deletion,
  export/import.
- **Journeys:** deterministic heuristic rules with readable reasons and confidence.
- **Search:** local weights, stemming, fuzziness, aliases, time phrases, filters, highlighting.
- **UI:** dark glass design system with bundled Inter and JetBrains Mono, custom timeline, force graph,
  hover/focus micro-interactions, reduced-motion support, responsive layouts down to compact widths.
- **Testing:** 58 unit tests and 18 real-browser E2E scenarios, all passing; screenshots reviewed during
  development.

This is V1. Manual journey editing, tags/notes, semantic retrieval and streaming indexes for very large
histories are deliberately left for a later version.
