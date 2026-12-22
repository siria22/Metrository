/**
 * Slow test: SC4 growth view in a real headless browser (PRD AC5-1 on screen, S16).
 * Not collected by the fast suite (`tests/**\/*.test.ts`). GitHub is the growth fixture's fake; no real request.
 *
 * Run: npx vite-node tests/browser/growth.slow.ts
 *      npx vite-node tests/browser/growth.slow.ts --shots <dir>   (PNG of the four SC4 states, for a person to look at)
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Port: random.
 *
 * Checks (S30, CASES G-1 to G-4 on a fake history of 130 commits): 성장 보기 lists the latest 100 commits with one
 * request, rows of a message line and an 「author, date」 line without e-mail, 「더 보기」 at the end; the build is locked
 * below 2 picks and a 13th pick is refused; 3 picks give 3 stops, each a map with stations, the picked message on its
 * info line and no 「역 0」 or 「0 stations」; the compression caption; 「더 보기」 stacks the next page; the picker stands
 * right of the card at 1280px; closing and reopening fetches nothing; English SC4 has no Hangul; a rate limit keeps
 * the newest snapshot with a hollow placeholder, the rate-limit slot, the made count and 다시 시도.
 * S31 (PRD R26, AC6-1): that slot holds the 호출 한도 패널 (alert, title, 60 and 5,000 lines, refill time, two links,
 * 520px); the guide link opens SC6 and gives focus back; 토큰 넣기 opens a focused token field inside the panel; 다시
 * 시도 with the (fake) token finishes the same picks, and the token goes only to api.github.com, never into an address.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

const profile = () => mkdtempSync(join(tmpdir(), 'metrository-growth-'));
const BASE_ARGS = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check'];

/** Opens `url` in a headless browser and resolves with what the page POSTs to /__growth_result. */
function runPage(browser: string, url: string, result: Promise<string>): Promise<string> {
  const child = spawn(browser, [...BASE_ARGS, `--user-data-dir=${profile()}`, '--window-size=1280,1000', url], { stdio: 'ignore' });
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('growth.slow: page gave no result in 90 s')), 90000).unref());
  const exited = new Promise<string>((_, reject) => child.on('exit', (code) => reject(new Error(`growth.slow: browser exited early (code ${code})`))));
  return Promise.race([result, timeout, exited]).finally(() => child.kill());
}

/** One screenshot of a `?shot=` case at desktop width. */
function screenshot(browser: string, url: string, file: string): Promise<void> {
  return new Promise((done, fail) => {
    const args = [...BASE_ARGS, `--user-data-dir=${profile()}`, '--window-size=1280,1000', '--virtual-time-budget=15000', '--hide-scrollbars', `--screenshot=${file}`, url];
    const child = spawn(browser, args, { stdio: 'ignore' });
    const timer = setTimeout(() => (child.kill(), fail(new Error(`growth.slow: no screenshot for ${url}`))), 60000);
    child.on('exit', () => (clearTimeout(timer), done()));
  });
}

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('growth.slow: no Chrome or Edge found; set CHROME_PATH');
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
        name: 'growth-result',
        configureServer(s) {
          s.middlewares.use('/__growth_result', (req, res) => {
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
    const page = `http://127.0.0.1:${addr.port}/tests/browser/growth.html`;
    const shotsAt = process.argv.indexOf('--shots');
    if (shotsAt >= 0) {
      const dir = resolve(process.argv[shotsAt + 1] ?? '.');
      mkdirSync(dir, { recursive: true });
      for (const name of ['default', 'empty', 'loading', 'error']) await screenshot(browser, `${page}?shot=${name}`, join(dir, `sc4-${name}.png`));
      console.log(`growth.slow: screenshots in ${dir}`);
      return 0;
    }
    const rows: Row[] = JSON.parse(await runPage(browser, page, result));
    const failed = rows.filter((r) => !r.ok);
    console.log(JSON.stringify(rows));
    console.log(`growth.slow: ${rows.length - failed.length}/${rows.length} assertions passed (${browser})`);
    for (const f of failed) console.error(`FAIL ${f.name} ${JSON.stringify(f.detail ?? '')}`);
    return failed.length || rows.length < 30 ? 1 : 0;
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
