/**
 * Makes public/og-image.png, the 1200x630 link-preview image (S6; RISKS K13), from scripts/site/preview.ts.
 * The PNG is committed; run this again only when the design, the copy or the tokens change.
 *
 * Run: npm run preview-image
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PREVIEW_IMAGE } from './site/meta';
import { MARK_LAYERS, PREVIEW_SIZE, previewSvg } from './site/preview';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

const browser = BROWSERS.find((p): p is string => !!p && existsSync(p));
if (!browser) {
  console.error('preview-image: no Chrome or Edge found; set CHROME_PATH');
  process.exit(1);
}

const mark = Object.fromEntries(
  [...new Set(MARK_LAYERS.map(([file]) => file))].map((file) => [file, readFileSync(join(ROOT, 'src/ui/assets', `${file}.svg`), 'utf8')]),
);
const work = mkdtempSync(join(tmpdir(), 'metrository-preview-'));
const svgPath = join(work, 'preview.svg');
writeFileSync(svgPath, previewSvg(mark));

const out = join(ROOT, 'public', PREVIEW_IMAGE.file);
const run = spawnSync(
  browser,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${PREVIEW_SIZE.width},${PREVIEW_SIZE.height}`,
    `--user-data-dir=${join(work, 'profile')}`,
    `--screenshot=${out}`,
    pathToFileURL(svgPath).href,
  ],
  { stdio: 'inherit', timeout: 60000 },
);
if (run.status !== 0 || !existsSync(out)) {
  console.error(`preview-image: browser failed (status ${run.status})`);
  process.exit(1);
}
const png = readFileSync(out);
console.log(`preview-image: ${out} ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}, ${png.length} bytes`);
