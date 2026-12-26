/**
 * ClickTrace end-to-end test in real Microsoft Edge / Chromium (headless).
 * Loads the built extension from dist/, browses local test sites, and checks
 * IndexedDB + the UI for every scenario in master_prompt.md section 6.
 *
 * Run:  npm run build && npm run test:e2e
 */
import http from 'node:http';
import { chromium } from 'playwright-core';
import { existsSync, mkdtempSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = join(ROOT, 'dist');
const PORT = 4173;
const SHOT_DIR = process.env.SHOT_DIR || join(tmpdir(), 'clicktrace-shots');
mkdirSync(SHOT_DIR, { recursive: true });

function findBrowser() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('No Edge/Chrome executable found. Set EDGE_PATH.');
}

function html(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
}

const SITES = {
  'google.com': {
    '/search': () =>
      html(
        'flask python reddit tutorial - Google Search',
        `<h1>Search results</h1>
         <a id="res-forum" href="http://forum.clicktrace.test:${PORT}/thread">Best Flask tutorial - Reddit Discussion</a>
         <a id="res-repo" href="http://repo.clicktrace.test:${PORT}/docs">pallets/flask GitHub Repository</a>
         <a id="res-external" href="http://other.clicktrace.test:${PORT}/page" target="_blank">Other site</a>`,
      ),
  },
  'forum.clicktrace.test': {
    '/thread': () =>
      html(
        'Best Flask tutorial for Python? - Forum Discussion',
        `<h1>Best Flask tutorial for Python?</h1>
         <a id="forum-to-repo" href="http://repo.clicktrace.test:${PORT}/docs">GitHub repo from this thread</a>
         <a id="forum-newtab-docs" href="http://docs.clicktrace.test:${PORT}/home" target="_blank">Open docs in a new tab</a>
         <a id="forum-external" href="http://other.clicktrace.test:${PORT}/from-forum">Other site</a>`,
      ),
    '/redirect': () =>
      html(
        'Redirecting…',
        `<h1>Redirecting</h1><meta http-equiv="refresh" content="0;url=http://repo.clicktrace.test:${PORT}/redirected">`,
      ),
  },
  'repo.clicktrace.test': {
    '/docs': () =>
      html(
        'pallets/flask: GitHub repository for Python',
        `<h1>pallets/flask</h1><p>The Python micro framework repository.</p>
         <a id="repo-docs-link" href="http://docs.clicktrace.test:${PORT}/home">Flask documentation</a>`,
      ),
    '/redirected': () => html('Redirected destination - Repo Docs', '<h1>Redirected destination</h1>'),
  },
  'docs.clicktrace.test': {
    '/home': () =>
      html('Flask Documentation — Tutorial', '<h1>Flask Documentation Tutorial</h1><p>Guide and API reference.</p>'),
    '/spa': () =>
      html(
        'SPA Home',
        `<h1>Single page app</h1>
         <button id="spa-next" onclick="history.pushState({}, '', '/spa/page2'); document.title='SPA Page Two - Router'; document.getElementById('spa-state').textContent='page 2';">Go to page 2</button>
         <p id="spa-state">page 1</p>`,
      ),
    '/spa/page2': () => html('SPA Page Two - Router', '<h1>Page 2</h1>'),
  },
  'other.clicktrace.test': {
    '/page': () => html('Other Site — From Search', '<h1>Other site from search</h1>'),
    '/from-forum': () => html('Other Site — From Forum', '<h1>Other site from forum</h1>'),
  },
  'excluded.clicktrace.test': {
    '/page': () => html('Excluded Site', '<h1>Should never be recorded</h1>'),
  },
};

function startServer() {
  return new Promise((resolveServer) => {
    const server = http.createServer((req, res) => {
      const host = (req.headers.host || '').split(':')[0];
      const url = new URL(req.url || '/', `http://${host}`);
      const site = SITES[host];
      let handler = site?.[url.pathname];
      // Google search page handles any path so /search?q=... plus stray paths still serve results.
      if (!handler && host === 'google.com') handler = site?.['/search'];
      if (!handler && host === 'other.clicktrace.test') handler = () => html('Other Site', '<h1>Other</h1>');
      if (!handler && host === 'excluded.clicktrace.test') handler = () => html('Excluded Site', '<h1>Excluded</h1>');
      if (!handler) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html('Not found', '<h1>404</h1>'));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(handler());
    });
    server.listen(PORT, '127.0.0.1', () => resolveServer(server));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(label, fn, timeout = 9000, interval = 150) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
      last = value;
    } catch (error) {
      last = error;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for: ${label} (last: ${String(last)})`);
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function launch(userDataDir) {
  const executablePath = findBrowser();
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath,
    headless: true,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      `--host-resolver-rules=MAP *.clicktrace.test 127.0.0.1, MAP google.com 127.0.0.1`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=msEdgeFirstRunExperience,msEdgeSidebarV2',
    ],
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extensionId = new URL(sw.url()).host;
  return { context, sw, extensionId, executablePath };
}

async function readDb(page) {
  return page.evaluate(
    () =>
      new Promise((resolveRead, rejectRead) => {
        const req = indexedDB.open('clicktrace', 1);
        req.onerror = () => rejectRead(req.error);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('visits')) {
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
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(['visits', 'journeys', 'tabStates'], 'readonly');
            const visitsReq = tx.objectStore('visits').getAll();
            const journeysReq = tx.objectStore('journeys').getAll();
            const tabsReq = tx.objectStore('tabStates').getAll();
            tx.oncomplete = () => {
              resolveRead({
                visits: visitsReq.result || [],
                journeys: journeysReq.result || [],
                tabStates: tabsReq.result || [],
              });
              db.close();
            };
            tx.onerror = () => rejectRead(tx.error);
          } catch (error) {
            db.close();
            rejectRead(error);
          }
        };
      }),
  );
}

const results = [];
async function shot(page, name) {
  await page.waitForTimeout(850);
  await page.screenshot({ path: join(SHOT_DIR, name) });
}

async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error?.message || String(error) });
    console.log(`  FAIL  ${name}\n        ${error?.message || error}`);
  }
}

async function main() {
  const server = await startServer();
  const userDataDir = mkdtempSync(join(tmpdir(), 'clicktrace-profile-'));
  console.log(`Browser: ${findBrowser()}`);
  console.log(`Profile: ${userDataDir}`);
  console.log(`Screenshots: ${SHOT_DIR}`);

  let { context, extensionId } = await launch(userDataDir);
  let base = `chrome-extension://${extensionId}`;
  const explorerUrl = () => `${base}/explorer.html`;
  let ui = await context.newPage();
  await ui.goto(`${explorerUrl()}#/overview`);
  await ui.waitForSelector('.overview-page');

  let contentPage = null;
  let firstJourneyId = null;

  await step('0. Extension loads with manifest permissions tabs, webNavigation, storage only', async () => {
    const manifest = await ui.evaluate(() => chrome.runtime.getManifest());
    expect(manifest.manifest_version === 3, 'Manifest is not V3');
    expect(
      JSON.stringify([...manifest.permissions].sort()) === JSON.stringify(['storage', 'tabs', 'webNavigation']),
      `Unexpected permissions: ${JSON.stringify(manifest.permissions)}`,
    );
    expect(!manifest.host_permissions, 'Unexpected host permissions');
  });

  await step('1. Navigate between websites (Google search → forum → repo)', async () => {
    contentPage = await context.newPage();
    await contentPage.goto(`http://google.com:${PORT}/search?q=flask+python+reddit+tutorial`);
    await contentPage.bringToFront();
    await contentPage.click('#res-forum');
    await contentPage.waitForURL('**/thread');
    await contentPage.click('#forum-to-repo');
    await contentPage.waitForURL('**/docs');
    const db = await waitFor('search, forum and repo visits in one journey', async () => {
      const snap = await readDb(ui);
      const searchVisit = snap.visits.find((v) => v.domain === 'google.com');
      const forumVisit = snap.visits.find((v) => v.domain === 'forum.clicktrace.test');
      const repoVisit = snap.visits.find((v) => v.domain === 'repo.clicktrace.test');
      if (!searchVisit || !forumVisit || !repoVisit) return null;
      const journey = snap.journeys.find((j) => j.visitIds.length === 3);
      if (!journey) return null;
      return { snap, searchVisit, forumVisit, repoVisit, journey };
    });
    firstJourneyId = db.journey.id;
    expect(db.searchVisit.searchQuery === 'flask python reddit tutorial', `search query not extracted: ${db.searchVisit.searchQuery}`);
    expect(db.searchVisit.searchEngine === 'Google', 'search engine not detected');
    expect(db.searchVisit.navigationType === 'typed', `expected typed search, got ${db.searchVisit.navigationType}`);
    expect(db.forumVisit.referrerVisitId === db.searchVisit.id, 'forum referrer not linked to search');
    expect(db.forumVisit.referrerSource === 'same-tab', 'forum referrerSource not same-tab');
    expect(db.repoVisit.referrerVisitId === db.forumVisit.id, 'repo referrer not linked to forum');
    expect(Array.isArray(db.journey.domains) && db.journey.domains.length === 3, 'journey domains not updated');
    expect(db.journey.searchQuery === 'flask python reddit tutorial', 'journey searchQuery missing');
    expect(db.journey.title.startsWith('Search:'), `journey title should use the query: ${db.journey.title}`);
    await waitFor('titles captured for visits', async () => {
      const snap = await readDb(ui);
      const forum = snap.visits.find((v) => v.id === db.forumVisit.id);
      const repo = snap.visits.find((v) => v.id === db.repoVisit.id);
      return forum?.title.includes('Forum Discussion') && repo?.title.includes('GitHub repository');
    });
  });

  await step('2. Open a link in a new tab (opener relationship)', async () => {
    await contentPage.bringToFront();
    // Back/forward revisit: go back to the forum thread and verify the earlier visit is reactivated.
    await contentPage.goBack();
    await contentPage.waitForURL('**/thread');
    await sleep(350);
    const backDb = await readDb(ui);
    const repoVisitsBefore = backDb.visits.filter((v) => v.domain === 'repo.clicktrace.test' && v.url.endsWith('/docs'));
    expect(repoVisitsBefore.length === 1, 'back/forward created a duplicate visit');

    const [docsTab] = await Promise.all([
      context.waitForEvent('page'),
      contentPage.click('#forum-newtab-docs'),
    ]);
    await docsTab.waitForLoadState('domcontentloaded');
    const docsDb = await waitFor('docs visit opened from opener tab', async () => {
      const snap = await readDb(ui);
      const visit = snap.visits.find((v) => v.domain === 'docs.clicktrace.test' && v.url.endsWith('/home'));
      if (visit && visit.referrerSource === 'opener-tab') return { snap, visit };
      return null;
    });
    const forumVisit = docsDb.snap.visits.find((v) => v.domain === 'forum.clicktrace.test');
    expect(docsDb.visit.referrerVisitId === forumVisit.id, 'docs referrer is not the opener visit');
    expect(!!docsDb.visit.openerVisitId, 'openerVisitId missing');
    const journey = docsDb.snap.journeys.find((j) => j.id === firstJourneyId);
    expect(journey.visitIds.includes(docsDb.visit.id), 'docs visit was not appended to the opener journey');
    await docsTab.close();
  });

  await step('3. Refresh a page: folded into the existing visit, not a new discovery', async () => {
    await contentPage.bringToFront();
    await contentPage.click('#forum-to-repo');
    await contentPage.waitForURL('**/docs');
    await waitFor('new repo visit created', async () => {
      const snap = await readDb(ui);
      return snap.visits.filter((v) => v.domain === 'repo.clicktrace.test' && v.url.endsWith('/docs')).length === 2;
    });
    const before = await readDb(ui);
    const repoVisits = before.visits
      .filter((v) => v.domain === 'repo.clicktrace.test' && v.url.endsWith('/docs'))
      .sort((a, b) => b.id - a.id);
    const latest = repoVisits[0];
    await contentPage.reload();
    await contentPage.waitForLoadState('domcontentloaded');
    await waitFor('repo visitCount incremented on reload', async () => {
      const snap = await readDb(ui);
      const repo = snap.visits.find((v) => v.id === latest.id);
      return repo && repo.visitCount >= 2;
    });
    const after = await readDb(ui);
    const repoAfter = after.visits.filter((v) => v.domain === 'repo.clicktrace.test' && v.url.endsWith('/docs'));
    expect(repoAfter.length === 2, `refresh created duplicate visits: ${repoAfter.length}`);
    expect(after.visits.length === before.visits.length, 'reload added a new visit');
    await contentPage.close();
    contentPage = null;
  });

  await step('4. SPA navigation (history.pushState) is recorded as a linked step', async () => {
    const spaPage = await context.newPage();
    await spaPage.goto(`http://docs.clicktrace.test:${PORT}/spa`);
    await spaPage.bringToFront();
    await spaPage.click('#spa-next');
    await spaPage.waitForTimeout(300);
    const spaDb = await waitFor('SPA visit recorded', async () => {
      const snap = await readDb(ui);
      const spaVisit = snap.visits.find((v) => v.url.endsWith('/spa/page2'));
      if (!spaVisit) return null;
      const journey = snap.journeys.find((j) => j.id === spaVisit.journeyId);
      return { snap, spaVisit, journey };
    });
    expect(spaDb.spaVisit.navigationType === 'spa', `expected spa nav type, got ${spaDb.spaVisit.navigationType}`);
    expect(spaDb.journey.visitIds.length === 2, 'SPA step was not linked into the same journey');
    expect(spaDb.journey.visitIds[0] !== spaDb.journey.visitIds[1], 'SPA step re-used the same visit');
    await spaPage.close();
  });

  await step('5. Client redirect (meta refresh) links to the destination', async () => {
    const redirPage = await context.newPage();
    await redirPage.goto(`http://forum.clicktrace.test:${PORT}/redirect`);
    await redirPage.waitForURL('**/redirected', { timeout: 8000 });
    const finalUrl = redirPage.url();
    await redirPage.close();
    const redirDb = await waitFor('redirected visit recorded and linked', async () => {
      const snap = await readDb(ui);
      const target = snap.visits.find((v) => v.domain === 'repo.clicktrace.test' && v.url.endsWith('/redirected'));
      const source = snap.visits.find((v) => v.domain === 'forum.clicktrace.test' && v.url.endsWith('/redirect'));
      if (!target || !source) return null;
      return { snap, target, source };
    });
    expect(finalUrl.includes('/redirected'), 'browser did not follow meta refresh');
    expect(redirDb.target.journeyId === redirDb.source.journeyId, 'redirect destination is not in the same journey');
    expect(
      redirDb.target.referrerVisitId === redirDb.source.id || redirDb.target.previousVisitId === redirDb.source.id,
      'redirect destination has no link to the redirecting page',
    );
  });

  await step('6. Repeated visits to the same domain stay separate steps within a journey', async () => {
    const repeatPage = await context.newPage();
    await repeatPage.goto(`http://repo.clicktrace.test:${PORT}/docs`);
    await repeatPage.click('#repo-docs-link');
    await repeatPage.waitForURL('**/home');
    await repeatPage.waitForTimeout(300);
    await repeatPage.close();
    const db = await waitFor('repeated domain visits recorded', async () => {
      const snap = await readDb(ui);
      return snap.visits.filter((v) => v.domain === 'repo.clicktrace.test' && v.url.endsWith('/docs')).length >= 3
        ? snap
        : null;
    });
    const repeatJourneys = db.journeys.filter(
      (j) =>
        j.visitIds.length === 2 &&
        j.domains.includes('repo.clicktrace.test') &&
        j.domains.includes('docs.clicktrace.test') &&
        j.entryDomain === 'repo.clicktrace.test',
    );
    expect(repeatJourneys.length >= 1, 'repeated domain journey not found');
    expect(repeatJourneys[0].crossDomain === true, 'cross-domain journey flag not set');
  });

  await step('7. Closing and reopening tabs: tab state is cleaned up, new tab starts a new journey', async () => {
    await waitFor('tab states cleared after closing all content tabs', async () => {
      const snap = await readDb(ui);
      return snap.tabStates.length === 0;
    });
    const fresh = await context.newPage();
    await fresh.goto(`http://other.clicktrace.test:${PORT}/page`);
    await fresh.waitForLoadState('domcontentloaded');
    await waitFor('reopened tab recorded as a new typed journey', async () => {
      const snap = await readDb(ui);
      return snap.visits.some((v) => v.url.endsWith('/page') && v.navigationType === 'typed');
    });
    await fresh.close();
    await waitFor('tab states cleared again', async () => {
      const snap = await readDb(ui);
      return snap.tabStates.length === 0;
    });
  });

  // ---- UI checks with the data collected so far -----------------------------
  await step('8. Search UI finds the journey from a remembered description', async () => {
    await ui.bringToFront();
    await ui.goto(`${explorerUrl()}#/search?q=${encodeURIComponent('That tutorial I found on Reddit')}`);
    await ui.waitForSelector('.result-card');
    const cardText = await ui.locator('.result-card').first().innerText();
    expect(/flask|tutorial|reddit/i.test(cardText), `unexpected top result text: ${cardText}`);
    const pathText = await ui.locator('.result-card').first().locator('.trace-path').innerText();
    expect(
      pathText.includes('Google') && pathText.includes('forum.clicktrace.test'),
      `result path missing domains: ${pathText}`,
    );
    await shot(ui, 'search.png');

    // Typo tolerance in UI
    await ui.fill('.search-bar input', 'reddt');
    await ui.waitForTimeout(250);
    expect((await ui.locator('.result-card').count()) >= 1, 'typo query returned no result');

    // Time phrase in UI
    await ui.fill('.search-bar input', 'flask last week');
    await ui.waitForTimeout(250);
    expect((await ui.locator('.result-card').count()) >= 1, 'time-phrase query returned no result');
    const metaText = await ui.locator('.search-meta').innerText();
    expect(/Last 7 days/i.test(metaText), `time phrase not shown: ${metaText}`);
  });

  await step('9. Journey detail shows the timeline and opens the destination', async () => {
    await ui.goto(`${explorerUrl()}#/journey/${firstJourneyId}`);
    await ui.waitForSelector('.journey-hero');
    await waitFor('timeline steps rendered', async () => (await ui.locator('.tl-item').count()) >= 4);
    const heroText = await ui.locator('.journey-hero').innerText();
    expect(/Heuristic confidence/i.test(heroText), 'confidence label missing');
    const timelineText = await ui.locator('.timeline').innerText();
    expect(/flask python reddit tutorial/i.test(timelineText), 'search query missing from timeline');
    expect(/New tab/i.test(timelineText), 'new tab badge missing from timeline');
    expect(/Destination/i.test(timelineText), 'destination badge missing from timeline');
    await shot(ui, 'journey.png');

    const snapshot = await readDb(ui);
    const targetJourney = snapshot.journeys.find((j) => j.id === firstJourneyId);
    const destination = targetJourney.visitIds
      .map((id) => snapshot.visits.find((v) => v.id === id))
      .filter((v) => v && !v.isRedirect)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    const [opened] = await Promise.all([
      context.waitForEvent('page'),
      ui.getByRole('button', { name: /Open destination/i }).click(),
    ]);
    await opened.waitForLoadState('domcontentloaded');
    expect(
      opened.url() === destination.url,
      `destination opened wrong URL: ${opened.url()} expected ${destination.url}`,
    );
    await opened.close();
  });

  await step('10. Overview and Explore pages render real data', async () => {
    await ui.goto(`${explorerUrl()}#/overview`);
    await ui.waitForSelector('.journey-card');
    expect((await ui.locator('.journey-card').count()) >= 2, 'overview did not list journeys');
    const overviewText = await ui.locator('.stat-grid').innerText();
    expect(/Journeys/.test(overviewText), 'stat tiles missing');
    await shot(ui, 'overview.png');

    await ui.goto(`${explorerUrl()}#/explore`);
    await ui.waitForSelector('.graph-node');
    const nodes = await ui.locator('.graph-node').count();
    expect(nodes >= 4, `expected at least 4 graph nodes, got ${nodes}`);
    expect((await ui.locator('.graph-edge').count()) >= 3, 'expected graph edges');
    await ui.locator('.graph-node').first().click();
    await waitFor('node selection panel', async () => (await ui.locator('.side-journey').count()) >= 1);
    await shot(ui, 'explore.png');
  });

  await step('11. Pause and resume tracking', async () => {
    await ui.goto(`${explorerUrl()}#/settings`);
    await ui.waitForSelector('.settings-page');
    const toggle = ui.locator('button[role="switch"]');
    expect((await toggle.getAttribute('aria-checked')) === 'true', 'tracking should start enabled');
    await toggle.click();
    await waitFor('switch off', async () => (await toggle.getAttribute('aria-checked')) === 'false');

    const pausedPage = await context.newPage();
    await pausedPage.goto(`http://other.clicktrace.test:${PORT}/paused-page`);
    await pausedPage.waitForLoadState('domcontentloaded');
    await pausedPage.waitForTimeout(800);
    await pausedPage.close();
    let snap = await readDb(ui);
    expect(!snap.visits.some((v) => v.url.includes('paused-page')), 'paused page was recorded');
    const countWhilePaused = snap.visits.length;

    await ui.bringToFront();
    await toggle.click();
    await waitFor('switch on', async () => (await toggle.getAttribute('aria-checked')) === 'true');
    const resumedPage = await context.newPage();
    await resumedPage.goto(`http://other.clicktrace.test:${PORT}/resumed-page`);
    await resumedPage.waitForLoadState('domcontentloaded');
    await waitFor('resumed page recorded', async () => {
      const s = await readDb(ui);
      return s.visits.some((v) => v.url.includes('resumed-page'));
    });
    snap = await readDb(ui);
    expect(snap.visits.length > countWhilePaused, 'visits did not grow after resume');
    await resumedPage.close();
  });

  await step('12. Excluded domain is not recorded', async () => {
    await ui.bringToFront();
    await ui.waitForSelector('input[aria-label="Domain to exclude"]');
    await ui.fill('input[aria-label="Domain to exclude"]', 'excluded.clicktrace.test');
    await ui.waitForTimeout(150);
    await ui.getByRole('button', { name: /Exclude domain/i }).click();
    try {
      await waitFor('domain chip visible', async () => (await ui.locator('.domain-chip').count()) === 1, 4000);
    } catch (error) {
      const errorText = await ui.locator('.field-error').count()
        ? await ui.locator('.field-error').innerText()
        : '(no field error)';
      const value = await ui.locator('input[aria-label="Domain to exclude"]').inputValue();
      throw new Error(`${error.message}; input="${value}", fieldError=${errorText}`);
    }
    const excludedPage = await context.newPage();
    await excludedPage.goto(`http://excluded.clicktrace.test:${PORT}/page`);
    await excludedPage.waitForLoadState('domcontentloaded');
    await excludedPage.waitForTimeout(700);
    await excludedPage.close();
    const snap = await readDb(ui);
    expect(!snap.visits.some((v) => v.domain === 'excluded.clicktrace.test'), 'excluded domain was recorded');
    await shot(ui, 'settings.png');
  });

  await step('13. Popup renders recent journeys with real data', async () => {
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 384, height: 568 });
    await popup.goto(`${base}/popup.html`);
    await popup.waitForSelector('.journey-mini');
    expect((await popup.locator('.journey-mini').count()) >= 1, 'popup shows no journeys');
    const text = await popup.locator('.popup').innerText();
    expect(/visits/i.test(text), 'popup stats missing');
    await popup.fill('.popup-search input', 'flask reddit');
    await popup.waitForSelector('.result-mini');
    await shot(popup, 'popup-search.png');
    await popup.fill('.popup-search input', '');
    await popup.waitForSelector('.journey-mini');
    await shot(popup, 'popup.png');
    await popup.close();
  });

  // ---- Restart browser -----------------------------------------------------
  let snapshotBefore = null;
  await step('14. Data persists across a full browser restart', async () => {
    snapshotBefore = await readDb(ui);
    await context.close();
    const relaunched = await launch(userDataDir);
    context = relaunched.context;
    extensionId = relaunched.extensionId;
    base = `chrome-extension://${extensionId}`;
    const ui2 = await context.newPage();
    ui = ui2;
    for (const p of context.pages()) {
      if (p !== ui2) await p.close().catch(() => {});
    }
    await ui2.goto(`${base}/explorer.html#/overview`);
    await ui2.waitForSelector('.journey-card');
    const after = await readDb(ui2);
    expect(
      after.visits.length === snapshotBefore.visits.length,
      `visits changed after restart: ${after.visits.length} vs ${snapshotBefore.visits.length}`,
    );
    expect(after.journeys.length === snapshotBefore.journeys.length, 'journeys changed after restart');
    const idsBefore = snapshotBefore.journeys.map((j) => j.id).sort().join(',');
    const idsAfter = after.journeys.map((j) => j.id).sort().join(',');
    expect(idsBefore === idsAfter, 'journey IDs changed after restart');

    // Search still works after restart.
    await ui2.goto(`${base}/explorer.html#/search?q=${encodeURIComponent('github python')}`);
    await ui2.waitForSelector('.result-card');
    const text = await ui2.locator('.result-card').first().innerText();
    expect(/github/i.test(text), `post-restart search failed: ${text}`);
  });

  await step('15. Delete a journey from the journey detail view', async () => {
    const before = await readDb(ui);
    const targetJourney = before.journeys.find((j) => j.id === firstJourneyId);
    expect(!!targetJourney, 'target journey missing before delete');
    await ui.goto(`${base}/explorer.html#/journey/${firstJourneyId}`);
    await ui.waitForSelector('.journey-hero');
    await ui.locator('.hero-actions .btn.danger').click();
    await ui.waitForSelector('.modal');
    await ui.locator('.modal-foot .btn.danger').click();
    await waitFor('redirected to overview', async () => ui.url().includes('#/overview'));
    const after = await readDb(ui);
    expect(!after.journeys.some((j) => j.id === firstJourneyId), 'journey still exists after delete');
    const removedVisitIds = new Set(targetJourney.visitIds);
    expect(!after.visits.some((v) => removedVisitIds.has(v.id)), 'journey visits still exist after delete');
    expect(after.journeys.length === before.journeys.length - 1, 'unexpected journey count after delete');
  });

  await step('16. Export, clear all history, and import restore', async () => {
    await ui.goto(`${base}/explorer.html#/settings`);
    await ui.waitForSelector('.settings-page');
    const before = await readDb(ui);

    // Export
    const [download] = await Promise.all([
      ui.waitForEvent('download'),
      ui.getByRole('button', { name: /Export JSON/i }).click(),
    ]);
    const exportPath = join(SHOT_DIR, 'clicktrace-export.json');
    await download.saveAs(exportPath);
    const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
    expect(exported.format === 'clicktrace-export', 'export format mismatch');
    expect(exported.visits.length === before.visits.length, 'export visit count mismatch');
    expect(exported.journeys.length === before.journeys.length, 'export journey count mismatch');

    // Clear all
    await ui.getByRole('button', { name: /Clear all history/i }).click();
    await ui.waitForSelector('.modal');
    await ui.locator('.modal-foot .btn.danger').click();
    await waitFor('history cleared in DB', async () => {
      const snap = await readDb(ui);
      return snap.visits.length === 0 && snap.journeys.length === 0;
    });
    await ui.goto(`${base}/explorer.html#/overview`);
    await waitFor('overview shows empty state', async () => (await ui.locator('.empty-panel').count()) > 0);

    // Import restore (replace)
    await ui.goto(`${base}/explorer.html#/settings`);
    await ui.waitForSelector('.settings-page');
    await ui.setInputFiles('input[type="file"]', exportPath);
    await waitFor('file name shown', async () =>
      (await ui.locator('.file-name').innerText()).includes('clicktrace-export'),
    );
    await ui.selectOption('select[aria-label="Import mode"]', 'replace');
    await ui.getByRole('button', { name: /^Import$/ }).click();
    await waitFor('import finished', async () => {
      const snap = await readDb(ui);
      return snap.visits.length === before.visits.length && snap.journeys.length === before.journeys.length;
    });
    await ui.goto(`${base}/explorer.html#/overview`);
    await waitFor(
      'overview lists restored journeys',
      async () => (await ui.locator('.journey-card').count()) === before.journeys.length,
    );
  });

  await step('17. Popup pause button toggles tracking state', async () => {
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 384, height: 568 });
    await popup.goto(`${base}/popup.html`);
    await popup.waitForSelector('.status-pill');
    const before = await popup.locator('.status-pill').getAttribute('aria-pressed');
    await popup.locator('.status-pill').click();
    await waitFor('popup status changed', async () => {
      const pressed = await popup.locator('.status-pill').getAttribute('aria-pressed');
      return pressed !== before;
    });
    await popup.locator('.status-pill').click(); // restore recording
    await waitFor('popup status restored', async () => {
      const pressed = await popup.locator('.status-pill').getAttribute('aria-pressed');
      return pressed === before;
    });
    await popup.close();
  });

  await context.close();
  await new Promise((r) => server.close(r));

  const failed = results.filter((r) => !r.ok);
  console.log('\n=== E2E SUMMARY ===');
  console.log(`${results.length - failed.length}/${results.length} scenarios passed`);
  if (failed.length > 0) {
    for (const f of failed) console.log(`FAILED: ${f.name} — ${f.error}`);
  }
  console.log(`Screenshots: ${SHOT_DIR}`);
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('E2E ERROR:', error);
  process.exit(1);
});
