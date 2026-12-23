/**
 * Slow test: S31 호출 한도 패널 on SC1 in a real headless browser (PRD R26, AC6-1; CASES H-1 to H-3).
 * Not collected by the fast suite (`tests/**\/*.test.ts`). GitHub is a fake that answers every api.github.com request
 * with a spent limit; no real request. The SC4 panel is checked in tests/browser/growth.slow.ts.
 *
 * Run: npx vite-node tests/browser/s31.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Port: random.
 *
 * Checks at 1280px: after 노선도 만들기 the alert 「현재 환경에서의 호출 한도를 모두 소모했어요.」 stands under the button,
 * the panel 20px under it and as wide as the form, its title, the 60 and 5,000 lines, the refill time (x-ratelimit-reset
 * in local 「오전/오후 h:mm」), two links; 토큰 넣기 focuses the GitHub 토큰 (PAT) field; the guide link opens SC6 and
 * focus comes back on close; English has no Hangul; a secondary limit (retry-after) gives the line without a time.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer } from 'vite';

/** A free port picked by the OS. Vite treats port 0 as its default 5173, which another dev server may hold. */
function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const s = netServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => (a && typeof a === 'object' ? done(a.port) : fail(new Error('no port'))));
    });
  });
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

interface Row {
  name: string;
  ok: boolean;
  detail?: unknown;
}

const profile = () => mkdtempSync(join(tmpdir(), 'metrository-s31-'));
const BASE_ARGS = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check'];

/** Opens `url` in a headless browser and resolves with what the page POSTs to /__s31_result. */
function runPage(browser: string, url: string, result: Promise<string>): Promise<string> {
  const child = spawn(browser, [...BASE_ARGS, `--user-data-dir=${profile()}`, '--window-size=1280,1000', url], { stdio: 'ignore' });
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('s31.slow: page gave no result in 90 s')), 90000).unref());
  const exited = new Promise<string>((_, reject) => child.on('exit', (code) => reject(new Error(`s31.slow: browser exited early (code ${code})`))));
  return Promise.race([result, timeout, exited]).finally(() => child.kill());
}

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('s31.slow: no Chrome or Edge found; set CHROME_PATH');
    return 2;
  }
  let deliver: (body: string) => void = () => {};
  const result = new Promise<string>((r) => (deliver = r));
  const server = await createServer({
    root: process.cwd(),
    logLevel: 'error',
    server: { port: await freePort(), strictPort: true, host: '127.0.0.1' },
    plugins: [
      {
        name: 's31-result',
        configureServer(s) {
          s.middlewares.use('/__s31_result', (req, res) => {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              res.end('ok');
              deliver(body);
            });
          });
        },
      },
    ],
  });
  await server.listen();
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    if (addr.port === 5173 || addr.port === 4173) throw new Error('s31.slow: refused a reserved port');
    const page = `http://127.0.0.1:${addr.port}/tests/browser/s31.html`;
    const rows: Row[] = JSON.parse(await runPage(browser, page, result));
    const failed = rows.filter((r) => !r.ok);
    console.log(JSON.stringify(rows));
    console.log(`s31.slow: ${rows.length - failed.length}/${rows.length} assertions passed (${browser})`);
    for (const f of failed) console.error(`FAIL ${f.name} ${JSON.stringify(f.detail ?? '')}`);
    return failed.length || rows.length < 18 ? 1 : 0;
  } finally {
    await server.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
