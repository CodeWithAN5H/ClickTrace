/**
 * Builds the Windows setup executable with NSIS 3.
 *
 * Usage: node scripts/build-installer.mjs   (npm run installer runs build first)
 *
 * NSIS lookup order:
 *   1. NSIS_MAKENSIS environment variable
 *   2. .cache/nsis/** /makensis.exe inside the project
 *   3. makensis on PATH
 *   4. Downloads NSIS 3.11 from SourceForge into .cache/ and extracts it
 */
import { spawnSync } from 'node:child_process';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  rmSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CACHE = join(ROOT, '.cache');
const NSIS_ZIP_URLS = [
  'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.11/nsis-3.11.zip',
  'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.10/nsis-3.10.zip',
  'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.09/nsis-3.09.zip',
];

function log(msg) {
  console.log(`[installer] ${msg}`);
}

function findIn(dir) {
  if (!existsSync(dir)) return null;
  const found = [];
  const walk = (current, depth) => {
    if (depth > 3) return;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.name.toLowerCase() === 'makensis.exe') found.push(full);
    }
  };
  walk(dir, 0);
  return found[0] ?? null;
}

function findNsis() {
  const env = process.env.NSIS_MAKENSIS;
  if (env && existsSync(env)) return env;
  const cached = findIn(join(CACHE, 'nsis'));
  if (cached) return cached;
  const common = [
    'C:/Program Files (x86)/NSIS/makensis.exe',
    'C:/Program Files/NSIS/makensis.exe',
  ];
  for (const path of common) if (existsSync(path)) return path;
  const probe = spawnSync('where', ['makensis'], { encoding: 'utf8' });
  if (probe.status === 0) {
    const first = probe.stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    if (first && existsSync(first)) return first;
  }
  return null;
}

async function downloadNsis() {
  mkdirSync(CACHE, { recursive: true });
  for (const url of NSIS_ZIP_URLS) {
    try {
      log(`Downloading NSIS from ${url}`);
      const response = await fetch(url, { redirect: 'follow' });
      if (!response.ok || !response.body) {
        log(`  failed: HTTP ${response.status}`);
        continue;
      }
      const zipPath = join(CACHE, 'nsis.zip');
      await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath));
      const size = statSync(zipPath).size;
      if (size < 500_000) {
        log(`  downloaded file is too small (${size} bytes), trying next mirror`);
        continue;
      }
      const target = join(CACHE, 'nsis');
      if (existsSync(target)) rmSync(target, { recursive: true, force: true });
      mkdirSync(target, { recursive: true });
      log('Extracting NSIS archive...');
      const extract = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${target.replace(/'/g, "''")}' -Force`,
        ],
        { encoding: 'utf8' },
      );
      if (extract.status !== 0) {
        log(`  extraction failed: ${extract.stderr || extract.stdout}`);
        continue;
      }
      const exe = findIn(target);
      if (exe) return exe;
    } catch (error) {
      log(`  download error: ${error.message}`);
    }
  }
  throw new Error(
    'Could not download NSIS. Install NSIS 3 and set NSIS_MAKENSIS, or place makensis.exe in .cache/nsis/.',
  );
}

async function main() {
  const distManifest = join(ROOT, 'dist', 'manifest.json');
  if (!existsSync(distManifest)) {
    throw new Error('dist/manifest.json is missing. Run "npm run build" first.');
  }
  const ico = join(ROOT, 'installer', 'assets', 'clicktrace.ico');
  if (!existsSync(ico)) {
    log('ICO file missing; generating icons...');
    const icons = spawnSync(process.execPath, [join(ROOT, 'scripts', 'make-icons.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    if (icons.status !== 0) throw new Error('Icon generation failed.');
  }

  let makensis = findNsis();
  if (!makensis) {
    makensis = await downloadNsis();
  }
  log(`Using NSIS: ${makensis}`);

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version || '1.0.0';
  const script = join('installer', 'clicktrace.nsi');

  const result = spawnSync(makensis, ['/V2', `/DVERSION=${version}`, script], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (result.error) throw result.error;
  if (output) console.log(output);
  if (result.status !== 0) {
    throw new Error(`makensis failed with exit code ${result.status}`);
  }

  const outFile = join(ROOT, 'installer', `ClickTrace-Setup-${version}.exe`);
  if (!existsSync(outFile)) throw new Error(`Expected installer was not created: ${outFile}`);
  const data = readFileSync(outFile);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const sizeMb = (data.length / (1024 * 1024)).toFixed(2);
  log(`Built: ${outFile}`);
  log(`Size: ${sizeMb} MB`);
  log(`SHA-256: ${sha256}`);
}

main().catch((error) => {
  console.error(`[installer] ${error.message}`);
  process.exit(1);
});
