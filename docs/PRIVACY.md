# ClickTrace — Privacy and Permissions

ClickTrace is local-first by design. It keeps browsing journey data in the browser's IndexedDB and settings in
`chrome.storage.local`. It contains no analytics, no telemetry, no remote logging and no external API calls.
No code path in the extension makes a network request (`fetch`, `XMLHttpRequest`, WebSocket or remote script
tags are not used). Fonts are bundled in the package; favicons are not downloaded — domain monograms are drawn
locally.

## Permissions

| Permission | Why ClickTrace needs it | What it does *not* allow |
| --- | --- | --- |
| `webNavigation` | Main-frame `onCommitted` gives URL, tab ID, transition type and qualifiers (link, typed, reload, redirect…). `onHistoryStateUpdated` detects SPA route changes. | Reading page content, injecting scripts, seeing other frames' content (sub-frames are ignored anyway). |
| `tabs` | `tabs.get` and `tabs.onUpdated` provide the page title, `openerTabId`, window ID and the incognito flag. `tabs.create` opens links from the explorer. | `tabs.executeScript` is never used; no script is injected. |
| `storage` | `chrome.storage.local` stores settings (pause, retention, excluded domains). `chrome.storage.session` stores the per-browser-session ID and tab mapping hints. | — |

**No host permissions** are requested. That means ClickTrace cannot read page DOM, forms, network requests or
cookies. `manifest.json` lists only the three permissions above and no `host_permissions` or content scripts.

## Data that is stored

For each recorded navigation (main frame, `http`/`https` only, while tracking is on, not incognito, not
excluded):

- Page URL, normalized URL (for dedupe), page title, domain
- Timestamp, last-visited timestamp, reload/view count
- Tab ID, window ID, browser session ID
- Navigation type (`link`, `typed`, `auto_bookmark`, `generated`, `form_submit`, `reload`, `spa`, …) and
  transition qualifiers (`client_redirect`, `forward_back`, …)
- Search engine name and search query when the URL is a known search-engine results page
- Inferred relationships: previous page in the tab, opener-tab page, referrer URL (inferred), redirect flag
- Journey membership and flags

Journey records store: start/end time, ordered visit IDs, domains, entry/destination domain, title, search query,
linked-step count and a confidence score.

Settings store: tracking on/off, retention days, excluded domains.

## Data that is never stored

- Page contents, text, screenshots or metadata from the page DOM
- Form data, passwords, keystrokes, clipboard contents
- Request bodies, headers, cookies or session tokens (ClickTrace never observes network traffic)
- Account, login or identity details
- Data from incognito windows (tabs with `incognito: true` are skipped even if the extension is enabled for
  incognito)
- Pages on excluded domains and their subdomains
- Anything on non-`http(s)` schemes such as `chrome://`, `edge://`, `file://` or other extensions' pages

## Honest note on referrer information

Browsers do not expose the HTTP `Referer` header to extensions without broad host permissions. ClickTrace does
not request those permissions. Instead, when a navigation has transition type `link` (or is an SPA/redirect
step), it infers the source from:

- the previous committed page in the same tab, or
- the current page of the tab that opened this tab (`openerTabId`), or
- nothing (address bar, bookmark, new tab), in which case a new journey starts.

The inferred relationship is stored with its source (`same-tab` / `opener-tab` / `none`) and displayed as a
heuristic in the journey view and in the confidence score. ClickTrace never claims to know the complete
browsing journey.

## Controls

- **Pause tracking:** stops recording immediately. Existing data is untouched. The toolbar badge shows `II`
  and the popup/sidebar show "Paused". While paused, the tab link chain is cleared so a later resumed link does
  not attach itself to pre-pause pages.
- **Excluded domains:** add `example.com` to skip that domain and all subdomains (e.g. `mail.example.com`).
  Existing records for it remain until deleted or pruned by retention.
- **Retention:** 7–365 days or keep forever. Pruning removes old visits and repairs or removes affected
  journeys. Pruning runs at startup, every 25 recorded visits, and when the setting changes.
- **Delete one journey:** removes the journey, its visits and references from other visits/tab pointers.
- **Clear all history:** removes visits, journeys and tab states. Settings remain.
- **Export / import:** JSON files are created and read locally by the browser. Imported files are validated and
  sanitized; invalid or orphan records are skipped and counted.

## Service worker lifecycle and durability

Manifest V3 service workers are stopped when idle. ClickTrace keeps no authoritative state in memory:

- Visits and journeys are written to IndexedDB before the UI is notified.
- Per-tab navigation state is persisted in IndexedDB (`tabStates`) on every visit and mirrored in memory only
  as a cache. On worker wakeup it is reloaded on demand.
- The browser-session ID is stored in `chrome.storage.session`, which is cleared by the browser on restart. A
  new session clears stale tab states, because tab IDs from the previous browser session are meaningless.
- On browser start/extension install the worker loads settings, clears stale session state when needed, and
  enforces retention.
- Late asynchronous writes for a tab that has closed are discarded (`closedTabs` guard).

## Incognito

The extension does not request incognito access. Even if a user enables "Allow in incognito", every handler
checks `tab.incognito` and skips recording.
