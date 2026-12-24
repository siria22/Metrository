/**
 * Slow test (S17): the download dialog in a real headless browser, driven through the real screen against a fake
 * GitHub (tests/browser/dialog.harness.ts; no request leaves the page). Not collected by the fast suite.
 *
 * Run: npx vite-node tests/browser/dialog.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location.
 *
 * Checks, PRD AC6-1 (default settings, screen language Korean): the SVG file and the PNG file are posters, the SVG
 * is 1200x1800 and the PNG 2400x3600 (2:3), the poster QR holds the link the dialog shows, 「링크 복사」 copies that
 * link. diff DF11: 이미지 언어 starts on 한국어 (the screen language), the preview and the SVG file are Korean; after
 * English is picked their text elements hold no Hangul, and the pick holds for the next dialog. Map alone: no QR, size line with the aspect and twice the SVG size.
 * PRD AC1-2, the parts a machine can see (the real-token check stays with Sirius): with a fake token the private
 * repository is fetched from api.github.com only with the Authorization header; the token is in no request
 * address, not in the address bar, localStorage, sessionStorage or cookies, not in the downloaded SVG; the dialog
 * has no link field, no copy button, no QR and shows the reason; after a reload the token field is empty.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { screenCopy } from '../../src/design/copy';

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
    console.error('dialog.slow: no Chrome or Edge found; set CHROME_PATH');
    return 2;
  }
  const results: Record<string, Result> = {};
  let done: () => void = () => {};
  const finished = new Promise<void>((resolve) => (done = resolve));
  const server = await createServer({
    root: process.cwd(),
    logLevel: 'error',
    // A random high port: Vite reads port 0 as its default 5173, where another dev server may be running.
    server: { port: 20000 + Math.floor(Math.random() * 20000), strictPort: false, host: '127.0.0.1' },
    plugins: [
      {
        name: 'dialog-harness',
        transformIndexHtml: (html) => html.replace('<script type="module" src="/src/ui/main.ts">', '<script type="module" src="/tests/browser/dialog.harness.ts"></script>\n    <script type="module" src="/src/ui/main.ts">'),
        configureServer(s) {
          s.middlewares.use('/__dialog_result', (req, res) => {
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
  const profile = mkdtempSync(join(tmpdir(), 'metrository-dialog-'));
  let child: ReturnType<typeof spawn> | null = null;
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--lang=en-US', `--user-data-dir=${profile}`, `http://127.0.0.1:${addr.port}/`];
    child = spawn(browser, args, { stdio: 'ignore' });
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('dialog.slow: page gave no result in 90 s')), 90000).unref());
    const exited = new Promise<never>((_, reject) => child!.on('exit', (code) => reject(new Error(`dialog.slow: browser exited early (code ${code})`))));
    await Promise.race([finished, timeout, exited]);
  } finally {
    child?.kill();
    await server.close();
  }

  const a = results.A ?? {};
  const b = results.B ?? {};
  const ko = screenCopy.ko;
  const failures: string[] = [];
  let asserts = 0;
  const check = (cond: boolean, what: string) => {
    asserts++;
    if (!cond) failures.push(what);
  };
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const noLeak = (l: unknown) => same(l, { address: false, localStorage: false, sessionStorage: false, cookie: false });

  check(!a.error, `phase A ran (${a.error ?? ''})`);
  check(!b.error && 'tokenFieldAfterReload' in b, `phase B ran (${b.error ?? 'missing'})`);
  // AC6-1
  check(same(a.posterSize, [1200, 1800]), `preview is the 1200x1800 poster (got ${a.posterSize})`);
  check(a.linkEndsWithRepo === true && a.linkStartsWithPage === true, 'share link is <page>?repo=sindresorhus/ky');
  check(a.qrIsLink === true, 'preview QR holds the dialog link');
  check(same(a.imageLangPressed, ['image-lang-ko']), `image language starts on the screen language 한국어 (got ${a.imageLangPressed})`);
  check((a.previewHangulKo as number) > 5 && a.dateTextKo === '2026-12-19', `Korean preview with the date (the bare date since diff DF46) (got ${a.previewHangulKo}, ${a.dateTextKo})`);
  check((a.svgFileHangulKo as number) > 5, `Korean SVG file (got ${a.svgFileHangulKo} Hangul texts)`);
  check(same(a.imageLangPressedAfter, ['image-lang-en']), `English picked (got ${a.imageLangPressedAfter})`);
  check(a.previewHangul === 0, `English preview text elements have no Hangul (got ${a.previewHangul})`);
  check(a.dateText === '2026-12-19', `poster date from the one last-commit read, the bare date since diff DF46 (got ${a.dateText})`);
  check(a.sizeText === ko.dialog.posterSize, `size line is the poster size (got ${a.sizeText})`);
  check(a.reasonShownPublic === false, 'no private-repository reason for a public repository');
  check(a.copiedIsLink === true && a.copyStatus === ko.download.copied, `「링크 복사」 copies the link and says so (got ${a.copyStatus})`);
  check(same(a.svgFileSize, [1200, 1800]), `SVG file is the 1200x1800 poster (got ${a.svgFileSize})`);
  check(a.svgFileQrIsLink === true, 'SVG file QR holds the dialog link');
  check(a.svgFileHangul === 0, `English SVG file text elements have no Hangul (got ${a.svgFileHangul})`);
  check(same(a.privateImageLang, ['image-lang-en']), `the English pick holds for the next dialog (got ${a.privateImageLang})`);
  check(a.svgFileHasDate === true, 'SVG file has the date line');
  check(same(a.pngSize, [2400, 3600]), `PNG file is 2400x3600, 2:3 (got ${a.pngSize})`);
  // Map alone
  const mw = (a.mapOnlySvgSize as number[] | undefined) ?? [0, 0];
  check(a.mapOnlyQr === false, 'map-only preview has no QR');
  check(a.mapOnlySizeText === ko.download.mapSize('auto', mw[0] * 2, mw[1] * 2), `map-only size line names the aspect and twice the SVG size (got ${a.mapOnlySizeText})`);
  // AC1-2 machine parts
  check((a.privateRequests as number) > 0 && a.privateRawRequests === 0 && a.privateAuthorized === true, 'private repository: api.github.com only, every request with the token header');
  check(a.tokenInAnyUrl === false, 'token in no request address');
  check(noLeak(a.leaksAfterBuild), `token not in address, localStorage, sessionStorage, cookie after the build (${JSON.stringify(a.leaksAfterBuild)})`);
  check(a.privateLinkField === false && a.privateCopyButton === false, 'private dialog: no link field, no copy button');
  check(a.privateReason === ko.download.privateReason, 'private dialog shows the reason');
  check(a.privateQr === false && a.privateScanHint === false, 'private poster preview: no QR, no scan hint');
  check(a.privatePosterHelp === ko.download.posterHelpPrivate, 'private poster help leaves the QR out');
  check(a.privateSvgQr === false && a.privateSvgToken === false, 'private SVG file: no QR, no token');
  check(noLeak(a.leaksWithDialog), 'token not in the four places with the dialog open');
  check(b.tokenFieldAfterReload === '', 'token field is empty after a reload');
  check(noLeak(b.leaksAfterReload), 'token not in the four places after a reload');

  console.log(JSON.stringify({ A: a, B: b }));
  console.log(`dialog.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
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
