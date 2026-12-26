/**
 * Installer smoke test for installer/ClickTrace-Setup-<version>.exe.
 *
 * 1. Runs the setup silently into a temp folder (no admin rights needed).
 * 2. Checks copied files, generated install-info.js, launch.cmd and shortcuts.
 * 3. Loads the installed extension in headless Edge and compares the real
 *    extension ID with the ID computed by the installer.
 * 4. Opens guide.html and checks that it shows the installed path and ID.
 * 5. Runs the uninstaller silently and checks that everything is removed.
 *
 * Usage: npm run test:installer
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version || '1.0.0';
const SETUP = join(ROOT, 'installer', `ClickTrace-Setup-${VERSION}.exe`);

const TMP = join(tmpdir(), 'clicktrace-installer-test');
const INSTALL_DIR = join(TMP, 'ClickTrace');
const EXT_DIR = join(INSTALL_DIR, 'extension');
const PROFILE_DIR = join(TMP, 'edge-profile');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function run(cmd, args, options = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000, ...options });
}

function findBrowser() {
  const candidates = [
    process.env.CLICKTRACE_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error('No Edge or Chrome found for the installer test.');
}

function powershell(script) {
  return run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]);
}

async function waitFor(predicate, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`  (timeout waiting for ${label})`);
  return false;
}

function desktopDir() {
  const res = powershell("[Console]::Out.Write([Environment]::GetFolderPath('Desktop'))");
  return res.status === 0 && res.stdout.trim() ? res.stdout.trim() : null;
}

function startMenuProgramsDir() {
  const res = powershell("[Console]::Out.Write([Environment]::GetFolderPath('Programs'))");
  return res.status === 0 && res.stdout.trim() ? res.stdout.trim() : null;
}

function shortcutInfo(lnkPath) {
  const script = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${lnkPath.replace(/'/g, "''")}'); [Console]::Out.Write($s.TargetPath + "|" + $s.Arguments)`;
  const res = powershell(script);
  if (res.status !== 0) return null;
  const [target, args] = res.stdout.split('|');
  return { target: target || '', args: args || '' };
}

function regKeyExists(key) {
  const res = run('reg', ['query', key]);
  return res.status === 0;
}

function countFiles(dir) {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countFiles(join(dir, entry.name));
    else count++;
  }
  return count;
}

async function runUninstaller() {
  const uninstaller = join(INSTALL_DIR, 'Uninstall.exe');
  if (!existsSync(uninstaller)) return false;
  run(uninstaller, ['/S']);
  const desktop = desktopDir();
  const startMenu = startMenuProgramsDir();
  const desktopLnk = desktop ? join(desktop, 'ClickTrace.lnk') : null;
  const startFolder = startMenu ? join(startMenu, 'ClickTrace') : null;
  const removed = await waitFor(
    () =>
      !existsSync(INSTALL_DIR) &&
      (!desktopLnk || !existsSync(desktopLnk)) &&
      (!startFolder || !existsSync(startFolder)) &&
      !regKeyExists('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ClickTrace'),
    25000,
    'uninstall to finish',
  );
  return removed;
}

async function main() {
  console.log('ClickTrace installer test');
  console.log(`  setup: ${SETUP}`);
  check('setup executable exists', existsSync(SETUP));

  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });

  // ---- 1. Silent install ---------------------------------------------------
  console.log('\n[1] Silent install');
  const install = run(SETUP, ['/S', `/D=${INSTALL_DIR}`], { timeout: 180000 });
  check('setup exits with code 0', install.status === 0, `status=${install.status} ${install.stderr || ''}`);
  await waitFor(() => existsSync(join(INSTALL_DIR, 'Uninstall.exe')), 15000, 'installer files');

  // ---- 2. File layout ------------------------------------------------------
  console.log('\n[2] Installed files');
  const expectedFiles = [
    'extension/manifest.json',
    'extension/popup.html',
    'extension/explorer.html',
    'extension/service-worker.js',
    'extension/icons/icon16.png',
    'extension/icons/icon32.png',
    'extension/icons/icon48.png',
    'extension/icons/icon128.png',
    'docs/README.md',
    'docs/PRIVACY.md',
    'docs/LIMITATIONS.md',
    'docs/TESTING.md',
    'docs/ARCHITECTURE.md',
    'tools/extension-id.ps1',
    'guide.html',
    'install-info.js',
    'launch.cmd',
    'clicktrace.ico',
    'Uninstall.exe',
  ];
  for (const rel of expectedFiles) {
    check(`installed ${rel}`, existsSync(join(INSTALL_DIR, rel)));
  }
  const assetsDir = join(EXT_DIR, 'assets');
  check(
    'extension assets copied',
    existsSync(assetsDir) && countFiles(assetsDir) >= 3,
    existsSync(assetsDir) ? `files=${countFiles(assetsDir)}` : 'assets folder missing',
  );
  const manifest = JSON.parse(readFileSync(join(EXT_DIR, 'manifest.json'), 'utf8'));
  check('manifest name is ClickTrace', manifest.name === 'ClickTrace', String(manifest.name));
  check('manifest version matches package', manifest.version === VERSION, `${manifest.version} vs ${VERSION}`);
  const distManifest = JSON.parse(readFileSync(join(ROOT, 'dist', 'manifest.json'), 'utf8'));
  check('installed manifest equals dist manifest', JSON.stringify(manifest) === JSON.stringify(distManifest));

  // ---- 3. Generated files --------------------------------------------------
  console.log('\n[3] Generated files');
  const infoSource = readFileSync(join(INSTALL_DIR, 'install-info.js'), 'utf8');
  let info = null;
  try {
    const sandbox = {};
    // eslint-disable-next-line no-new-func
    new Function('window', infoSource)(sandbox);
    info = sandbox.CLICKTRACE_INFO;
  } catch (error) {
    check('install-info.js parses', false, error.message);
  }
  check('install-info.js defines CLICKTRACE_INFO', !!info);
  if (info) {
    check('extensionPath points at installed extension', info.extensionPath === EXT_DIR, String(info.extensionPath));
    check('extensionId has 32 letters a-p', /^[a-p]{32}$/.test(info.extensionId), String(info.extensionId));
    check(
      'explorerUrl uses extensionId',
      info.explorerUrl === `chrome-extension://${info.extensionId}/explorer.html`,
      String(info.explorerUrl),
    );
    check('version is set', info.version === VERSION, String(info.version));
  }

  const launchCmd = existsSync(join(INSTALL_DIR, 'launch.cmd'))
    ? readFileSync(join(INSTALL_DIR, 'launch.cmd'), 'utf8')
    : '';
  check(
    'launch.cmd contains explorer URL',
    !!info && launchCmd.includes(`set "CT_URL=${info.explorerUrl}"`),
    launchCmd.split(/\r?\n/)[2] || '',
  );
  check('launch.cmd opens the guide as fallback', launchCmd.includes('guide.html'));

  // Registry + shortcuts.
  const regKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ClickTrace';
  const regQuery = run('reg', ['query', regKey, '/v', 'InstallLocation']);
  check('uninstall registry entry exists', regQuery.status === 0);
  check('registry InstallLocation matches', regQuery.stdout.replace(/\s+/g, ' ').includes(INSTALL_DIR));

  const desktop = desktopDir();
  const startMenu = startMenuProgramsDir();
  const desktopLnk = desktop ? join(desktop, 'ClickTrace.lnk') : null;
  const startFolder = startMenu ? join(startMenu, 'ClickTrace') : null;
  check('desktop shortcut exists', !!desktopLnk && existsSync(desktopLnk), String(desktopLnk));
  check(
    'start menu folder exists',
    !!startFolder && existsSync(startFolder) && statSync(startFolder).isDirectory(),
    String(startFolder),
  );
  const guideLnk = startFolder ? join(startFolder, 'ClickTrace Guide.lnk') : '';
  const explorerLnk = startFolder ? join(startFolder, 'ClickTrace Explorer.lnk') : '';
  const uninstallLnk = startFolder ? join(startFolder, 'Uninstall ClickTrace.lnk') : '';
  check('start menu guide shortcut exists', !!guideLnk && existsSync(guideLnk));
  check('start menu explorer shortcut exists', !!explorerLnk && existsSync(explorerLnk));
  check('start menu uninstall shortcut exists', !!uninstallLnk && existsSync(uninstallLnk));

  if (desktopLnk && existsSync(desktopLnk)) {
    const sc = shortcutInfo(desktopLnk);
    check(
      'desktop shortcut opens guide.html',
      !!sc && sc.target.toLowerCase() === join(INSTALL_DIR, 'guide.html').toLowerCase(),
      sc ? sc.target : 'could not read shortcut',
    );
  }
  if (explorerLnk && existsSync(explorerLnk)) {
    const sc = shortcutInfo(explorerLnk);
    const ok = !!sc && (sc.args === info.explorerUrl || sc.target.toLowerCase().endsWith('launch.cmd'));
    check('explorer shortcut targets browser with explorer URL', ok, sc ? `${sc.target} ${sc.args}` : '');
  }

  // ---- 4. Extension loads in Edge with the computed ID ---------------------
  console.log('\n[4] Extension load and ID check (headless Edge)');
  const browserPath = findBrowser();
  mkdirSync(PROFILE_DIR, { recursive: true });
  let context = null;
  try {
    context = await chromium.launchPersistentContext(PROFILE_DIR, {
      executablePath: browserPath,
      headless: true,
      args: [
        `--disable-extensions-except=${EXT_DIR}`,
        `--load-extension=${EXT_DIR}`,
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
    const realId = new URL(sw.url()).host;
    check('installed extension loads in Edge', /^[a-p]{32}$/.test(realId), realId);
    check(
      'installer-computed ID equals real Edge extension ID',
      !!info && realId === info.extensionId,
      `computed=${info?.extensionId} real=${realId}`,
    );
    const page = await context.newPage();
    const explorerUrl = info ? info.explorerUrl : `chrome-extension://${realId}/explorer.html`;
    await page.goto(explorerUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const title = await page.title();
    const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 400));
    check('installed explorer page opens and renders', bodyText.length > 0 && !/ERR_/.test(bodyText), `${title}`);
  } catch (error) {
    check('installed extension loads in Edge', false, error.message);
  } finally {
    if (context) await context.close();
  }

  // ---- 5. Guide page -------------------------------------------------------
  console.log('\n[5] Setup guide page');
  let browser = null;
  try {
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const page = await browser.newPage();
    await page.goto(pathToFileURL(join(INSTALL_DIR, 'guide.html')).href, { waitUntil: 'load' });
    const guidePath = await page.locator('#ext-path').textContent();
    const guideId = await page.locator('#ext-id').textContent();
    const guideHref = await page.locator('#open-explorer').getAttribute('href');
    const warningHidden = await page.locator('#id-warning').isHidden();
    check('guide shows installed extension path', guidePath === EXT_DIR, String(guidePath));
    check('guide shows computed extension ID', !!info && guideId === info.extensionId, String(guideId));
    check('guide explorer link matches URL', !!info && guideHref === info.explorerUrl, String(guideHref));
    check('guide has no ID warning', warningHidden);
    const stepText = await page.locator('.card').nth(1).innerText();
    check('guide mentions Load unpacked and Developer mode', /Load unpacked/i.test(stepText) && /Developer mode/i.test(stepText));
  } catch (error) {
    check('guide page renders', false, error.message);
  } finally {
    if (browser) await browser.close();
  }

  // ---- 6. Uninstall --------------------------------------------------------
  console.log('\n[6] Silent uninstall');
  const removed = await runUninstaller();
  check('uninstaller removes files, shortcuts and registry entry', removed);
  check('extension folder removed', !existsSync(EXT_DIR));
  const remainingReg = regKeyExists(regKey);
  check('uninstall registry entry removed', !remainingReg);
  if (existsSync(INSTALL_DIR)) {
    console.log(`  remaining in install dir: ${readdirSync(INSTALL_DIR).join(', ')}`);
  }

  // Clean temp files.
  rmSync(TMP, { recursive: true, force: true });

  console.log(`\nInstaller test: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log(`Failed checks: ${failures.join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch(async (error) => {
  console.error('Installer test crashed:', error);
  try {
    await runUninstaller();
  } catch {
    // ignore
  }
  process.exitCode = 1;
});
