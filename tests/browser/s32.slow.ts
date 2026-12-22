/**
 * Slow test (S32): sharing from the download dialog in a real headless browser, driven through the real screen
 * against a fake GitHub, a recording share sheet, a recording `window.open` and a fake clipboard
 * (tests/browser/s32.harness.ts; nothing reaches GitHub, X or Facebook). Not collected by the fast suite.
 *
 * Run: npx vite-node tests/browser/s32.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port, never 5173.
 *
 * Checks, PRD AC7-2 (public repository, 공유 수단 3개 plus the device share sheet): the dialog has 「링크 복사」,
 * 「X에 공유」, 「Facebook에 공유」 and 「다른 앱으로 공유」 in that order; the X `url`, the Facebook `u` and the copied text
 * are the link field's `?repo=sindresorhus/ky` address; X and Facebook open in a new tab through `window.open`; the
 * share sheet is called inside the click with the 2400x3600 poster PNG, without the file when `canShare` refuses it or
 * the poster is off; no share sheet, no button; the shared address opened fresh draws that repository's map.
 * PRD AC7-3 (private repository with a fake token, 공유 수단 전부): no link field, no copy button, no X, no Facebook,
 * no device share; no link or field on the page holds the token or the private repository's name; no share PNG made.
 * SYSTEM §4-11 and Figma SC5 (189:213, 189:257): the PNG error sits under the button row and above the share block,
 * the button row stays put; a failed copy selects the link field; the buttons are 8px apart, 8px under the field.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { screenCopy } from '../../src/design/copy';
import { facebookShareUrl, xShareUrl } from '../../src/ui/share';

/** Vite's default port, held by another project's dev server. Never used here. */
const VITE_DEFAULT_PORT = 5173;
const PREVIEW_PORT = 4173;

function osPort(): Promise<number> {
  return new Promise((done, fail) => {
    const s = netServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => (a && typeof a === 'object' ? done(a.port) : fail(new Error('no port'))));
    });
  });
}

/** A free port picked by the OS, never 5173 or 4173. Vite reads port 0 as its default 5173, so 0 is not passed. */
async function freePort(): Promise<number> {
  for (;;) {
    const port = await osPort();
    if (port !== VITE_DEFAULT_PORT && port !== PREVIEW_PORT) return port;
  }
}

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter((p): p is string => !!p);

type Result = Record<string, unknown> & { error?: string };

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('s32.slow: no Chrome or Edge found; set CHROME_PATH');
    return 2;
  }
  const results: Record<string, Result> = {};
  let done: () => void = () => {};
  const finished = new Promise<void>((resolve) => (done = resolve));
  const port = await freePort();
  const server = await createServer({
    root: process.cwd(),
    logLevel: 'error',
    server: { port, strictPort: true, host: '127.0.0.1' },
    plugins: [
      {
        name: 's32-harness',
        transformIndexHtml: (html) => html.replace('<script type="module" src="/src/ui/main.ts">', '<script type="module" src="/tests/browser/s32.harness.ts"></script>\n    <script type="module" src="/src/ui/main.ts">'),
        configureServer(s) {
          s.middlewares.use('/__s32_result', (req, res) => {
            const phase = new URL(req.url ?? '', 'http://x').searchParams.get('phase') ?? '?';
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              res.end('ok');
              results[phase] = JSON.parse(body);
              if (phase === 'B' || results[phase].error) done();
            });
          });
        },
      },
    ],
  });
  await server.listen();
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s32-'));
  let child: ReturnType<typeof spawn> | null = null;
  try {
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--lang=en-US', '--window-size=1280,1000', `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/`];
    child = spawn(browser, args, { stdio: 'ignore' });
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('s32.slow: page gave no result in 120 s')), 120000).unref());
    const exited = new Promise<never>((_, reject) => child!.on('exit', (code) => reject(new Error(`s32.slow: browser exited early (code ${code})`))));
    await Promise.race([finished, timeout, exited]);
  } finally {
    child?.kill();
    await server.close();
  }

  const a = results.A ?? {};
  const b = results.B ?? {};
  const ko = screenCopy.ko.download;
  const en = screenCopy.en.download;
  const failures: string[] = [];
  let asserts = 0;
  const check = (cond: boolean, what: string) => {
    asserts++;
    if (!cond) failures.push(what);
  };
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const link = typeof a.link === 'string' ? a.link : '';
  const param = (url: unknown, key: string) => (typeof url === 'string' ? new URL(url).searchParams.get(key) : null);
  const repoText = ko.shareText('sindresorhus/ky');

  check(!a.error, `phase A ran (${a.error ?? ''})`);
  check(!b.error && 'stations' in b, `phase B ran (${b.error ?? 'missing'})`);
  // AC7-2: the four routes and the one address.
  check(link === `http://127.0.0.1:${port}/?repo=sindresorhus/ky`, `share link is <page>?repo=sindresorhus/ky (got ${link})`);
  check(same(a.keys, ['copy-link', 'share-x', 'share-facebook', 'share-device']), `share buttons in Figma order (got ${a.keys})`);
  check(same(a.labels, [ko.copyLink, ko.shareX, ko.shareFacebook, ko.shareDevice]), `share button labels (got ${a.labels})`);
  check(a.xHref === xShareUrl(link, repoText), `X link is the intent address (got ${a.xHref})`);
  check(param(a.xHref, 'url') === link && param(a.xHref, 'text') === repoText && param(a.xHref, 'hashtags') === 'Metrository', 'X url decodes to the link, text and hashtag per OPEN D6');
  check(a.facebookHref === facebookShareUrl(link) && param(a.facebookHref, 'u') === link, `Facebook u decodes to the link (got ${a.facebookHref})`);
  check(same(a.xTarget, ['_blank', 'noopener noreferrer']), `share links open a new tab (got ${a.xTarget})`);
  check(same(a.opens, [[a.xHref, '_blank', 'noopener,noreferrer'], [a.facebookHref, '_blank', 'noopener,noreferrer']]), `X and Facebook clicks open their address in a new tab (got ${JSON.stringify(a.opens)})`);
  check(a.pageStayed === true, 'the page itself stays on a share click');
  check(same(a.copied, [link]) && a.copyStatus === ko.copied, `「링크 복사」 copies the same link (got ${a.copied}, ${a.copyStatus})`);
  // Device share (SYSTEM §4-11, OPEN YT-21).
  check(a.lockedAtOpen === true, '「다른 앱으로 공유」 is locked while the poster PNG is not made');
  check(a.sharesRightAfterClick === 1, `share is called inside the click, before any await (got ${a.sharesRightAfterClick})`);
  const withFile = a.shareWithFile as { title?: string; text?: string; url?: string; files?: { name: string; type: string; size: number }[] | null } | undefined;
  check(withFile?.title === 'Metrository' && withFile?.text === repoText && withFile?.url === link, `share sheet gets the D6 title, text and the link (got ${JSON.stringify(withFile)})`);
  check(withFile?.files?.length === 1 && withFile.files[0].type === 'image/png' && withFile.files[0].name === 'sindresorhus-ky.png' && withFile.files[0].size > 0, 'share sheet gets one image/png file');
  check(same(a.shareFileSize, [2400, 3600]), `the shared PNG is the 2400x3600 poster (got ${a.shareFileSize})`);
  const noFiles = a.shareNoFiles as typeof withFile;
  check(noFiles?.url === link && noFiles?.files === null, `canShare refusing files: the link alone (got ${JSON.stringify(noFiles)})`);
  const mapOnly = a.shareMapOnly as typeof withFile;
  check(a.mapOnlyReady === true && mapOnly?.url === link && mapOnly?.files === null, `map alone: ready at once, link alone (got ${JSON.stringify(mapOnly)})`);
  check(same(a.mapOnlyKeys, a.keys), 'map alone keeps the link and the four buttons (Figma 189:313)');
  check(same(a.noSheetKeys, ['copy-link', 'share-x', 'share-facebook']), `no share sheet: no 「다른 앱으로 공유」 (got ${a.noSheetKeys})`);
  check(param(a.enXHref, 'text') === en.shareText('sindresorhus/ky') && param(a.enXHref, 'url') === link, `English screen: English X text (got ${a.enXHref})`);
  check(same(a.enLabels, [en.copyLink, en.shareX, en.shareFacebook, en.shareDevice]), `English share labels (got ${a.enLabels})`);
  // Layout (Figma SC5 189:213, 189:257).
  // `space/2` is 8 in the light mode and 6 in the dark mode (src/design/tokens.ts); the page follows the browser's mode.
  check([8, 6].includes(a.space2 as number) && a.fieldToButtons === a.space2 && a.buttonGap === a.space2, `buttons space/2 under the field and apart (got ${a.fieldToButtons}, ${a.buttonGap}, space/2 ${a.space2})`);
  check(Array.isArray(a.buttonHeights) && (a.buttonHeights as number[]).every((h) => h >= 44), `share buttons are at least 44px high (got ${a.buttonHeights})`);
  check(a.shareInsideDialog === true, 'share buttons stay inside the dialog at 1280px');
  check(a.alertAfterButtons === true && same(a.alertOrder, [true, true, true]), `PNG error under the button row, above the divider and the share block (got ${a.alertAfterButtons}, ${a.alertOrder})`);
  check(a.buttonRowStayed === true, 'the button row does not move when the error shows');
  check(typeof a.alertText === 'string' && a.alertText === screenCopy.ko.export.pngFailed(2400, 3600), `PNG error text (got ${a.alertText})`);
  check(a.copyFailedStatus === ko.copyFailed && a.copyFailedFocus === true, `failed copy: message and the link field focused (got ${a.copyFailedStatus}, ${a.copyFailedFocus})`);
  const sel = (a.copyFailedSelection as number[] | undefined) ?? [];
  check(sel[0] === 0 && sel[1] === sel[2] && sel[2] > 0, `failed copy selects the whole link (got ${sel})`);
  // AC7-3: private repository.
  check(same(a.privatePresent, []), `private dialog has no share route (got ${a.privatePresent})`);
  check(a.privateReason === ko.privateReason, `private dialog shows the reason (got ${a.privateReason})`);
  check(a.privateHrefToken === false, 'no link or field on the private dialog page holds the token');
  check(a.privateHrefRepo === false, 'no link or field on the private dialog page holds acme/secret');
  check(a.privateOpensOrShares === 0 && a.anyOpenHasToken === false, 'nothing opened or shared for the private repository');
  check(a.privateEncodes === 0, `no share PNG made for a private repository (got ${a.privateEncodes} encodes)`);
  // AC7-2: the shared address opened fresh draws the map.
  check(b.search === '?repo=sindresorhus/ky' && (b.stations as number) >= 1, `shared address draws sindresorhus/ky (got ${b.search}, ${b.stations} stations)`);

  console.log(JSON.stringify({ A: a, B: b }));
  console.log(`s32.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
  for (const f of failures) console.error(`FAIL ${f}`);
  return failures.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
