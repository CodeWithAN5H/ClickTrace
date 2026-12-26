# ClickTrace — Known Limitations (V1)

## Tracking and journey reconstruction

1. **Referrer is inferred, not observed.** The HTTP `Referer` header is not available without broad host
   permissions (not requested). The source page is inferred from same-tab order, `openerTabId`, redirects and
   timing. Journeys are explicitly labelled as heuristic and show a confidence value.
2. **Online-only grouping.** Visits are attached to journeys when they are recorded. There is no retroactive
   merge, split or manual edit of journeys yet. If a heuristic made a wrong call, the user can delete the
   journey or ignore the extra step.
3. **30-minute gap threshold.** A journey ends if the next link click happens more than 30 minutes after the
   journey's last recorded step. Reading an article for longer than 30 minutes before clicking a link will
   start a new journey (the referrer is still stored and shown). Conversely, a page left open in a tab for
   under 30 minutes can chain unrelated links.
4. **80-step cap.** A single journey is capped at 80 steps to avoid runaway chains. A further link starts a new
   journey while still recording the referrer.
5. **Reloads and back/forward are folded.** Reloads increment `visitCount` on the existing visit. Back/forward
   reactivates an earlier visit of the same tab instead of creating a duplicate. Hash-only changes are ignored.
   This keeps journeys clean but means revisits are not separate timeline entries.
6. **SPA detection is limited to `history.pushState`/`replaceState`.** Routes driven only by hash changes look
   like anchor jumps and are not recorded as new steps. Soft route changes done without calling the History
   API cannot be observed (no content scripts are injected). The page title update may arrive slightly late;
   the worker re-syncs the title ~1.2 s after the commit.
7. **Only main-frame `http(s)` navigations are recorded.** Sub-frames, `file://`, browser pages, PDFs viewed
   via built-in viewers and other extension pages are skipped. Downloads and `blob:`/`data:` URLs are skipped.
8. **Opener relationships depend on the browser.** `openerTabId` can be absent for windows opened by OS
   gestures, some `window.open(..., 'noopener')` cases or tabs restored after a crash/restart. Those pages then
   start a new journey. Tabs moved between windows are not tracked specially.
9. **Restored sessions.** After a full browser restart, the session ID is new and tab states are cleared.
   Restored tabs are recorded as new visits (usually typed/reload-like) and start new journeys. Previously
   recorded journeys remain intact.
10. **Search-engine detection uses a fixed host/path list.** Unusual regional domains or self-hosted search
    pages are not recognised as searches; their query still appears in the URL/title text for search.
11. **Multiple rapid navigations:** commits within 2.5 seconds with the same normalized URL are treated as
    duplicates. Server-side redirects that never commit are only visible on the final URL (marked with the
    `client_redirect` / `server_redirect` qualifier as provided by the browser).
12. **Titles.** A title that arrives after the commit is captured by `tabs.onUpdated` and a delayed sync. If a
    tab is closed instantly, the stored title can fall back to the domain or search query.

## Search

1. **Lexical, not semantic.** No embeddings or AI. An alias list of 16 groups helps map words such as
   *discussion*, *tutorial*, *docs*, *repo*, *video*, *news*, *shopping* to common site vocabulary, but phrasing
   with no shared words or aliases returns no results. The UI states this explicitly.
2. **Index is built in memory per page.** `buildSearchIndex` loads journeys and visits from IndexedDB into
   memory when the popup/explorer page opens or data changes. This is fast for typical personal histories
   (thousands of visits) and is not designed for hundreds of thousands of visits or streaming indexes.
3. **Light stemmer, English stop words.** Stemming is conservative (plurals, `-ing`, `-ed`) and stop words are
   English-focused. Other languages are matched literally (diacritics are normalised).
4. **Fuzzy matching is bounded.** Only query terms of length ≥ 5 use fuzzy matching (edit distance 1, or 2 for
   terms of length ≥ 8) against indexed tokens of similar length. Quality is lower than exact matches.
5. **Time phrases are simple.** Supported phrases: `today`, `yesterday`, `last/past/this week|month|year`,
   `last/past N days|weeks|months`, `recently` (14 days). A UI time filter overrides the phrase. Ranges are
   rolling windows (e.g. "last week" = last 7 days), not calendar weeks.
6. **Relevance score** is relative to the top result (0–100), not a probability.

## UI and platform

1. **Chromium only.** Built for Chrome/Edge MV3 (minimum 116 because of `chrome.storage.session` usage).
   Firefox/Safari are not supported.
2. **No toolbar badge count.** The badge only shows `II` while paused.
3. **Favicons** are not shown; domain monograms are generated locally to avoid network requests.
4. **Graph size.** The domain graph is capped at 60 nodes by activity to stay readable. Dense histories are
   summarised rather than fully drawn.
5. **Search results** are capped at 40 cards; there is no pagination yet. Overview lists the 12 most recent
   journeys; popup lists 5.
6. **Export size.** Exports include all visits and journeys in one JSON file without compression.
7. **Import settings.** Settings stored in an export file are not applied on import; local settings stay in
   control.
8. **Windows setup needs one manual browser step.** Edge and Chrome do not let an installer silently load an
   unpacked extension. After setup, the user must load the installed `extension` folder once from the
   extensions page in Developer mode. The setup does not change browser policy or force-install the extension.
   The setup `.exe` is not code-signed, so Windows SmartScreen can show a warning on first run.
9. **Extension ID depends on the install path.** Chromium computes the ID of an unpacked extension from its
   folder path with SHA-256. If the folder is moved or renamed, load it again; the shortcuts then point to the
   old ID. Reinstall or rerun setup to update them.

## Possible next steps

- Manual edit tools: merge/split/rename journeys, add notes/tags.
- Side panel instead of a separate tab.
- Background indexing / paging for very large histories.
- Optional local embedding model or on-device semantic search (explicitly opt-in).
- Calendar-aware time filters and saved searches.
- Firefox port (WebExtensions differences in `webNavigation` and `storage.session`).
