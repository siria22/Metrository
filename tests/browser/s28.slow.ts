/**
 * Slow test: S28 files not fetched and files left off the map on the real SC2 and SC3 screen in a headless browser
 * (AC4-1 scope toggles whose fetches all fail, AC4-2 three failed files and 「현재 노선도에서 제외된 파일: n개」).
 * GitHub is faked in the page (tests/browser/s28.html); no request leaves the machine.
 *
 * Run: npx vite-node tests/browser/s28.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual location. Random port, never 5173.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer } from 'vite';

/** Vite's default port, held by another project's dev server. Never used here. */
const VITE_DEFAULT_PORT = 5173;

/** One port picked by the OS. */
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

/** A free port picked by the OS, never 5173. Vite reads port 0 as its default 5173, so port 0 is not passed to it. */
async function freePort(): Promise<number> {
  for (;;) {
    const port = await osPort();
    if (port !== VITE_DEFAULT_PORT) return port;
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

const base = (browser: string) => {
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s28-'));
  return { browser, args: ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--window-size=1440,1400'] };
};

function runPage(browser: string, url: string, result: Promise<string>): Promise<string> {
  const b = base(browser);
  const child = spawn(b.browser, [...b.args, url], { stdio: 'ignore' });
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('s28.slow: page gave no result in 90 s')), 90000).unref());
  const exited = new Promise<string>((_, reject) => child.on('exit', (code) => reject(new Error(`s28.slow: browser exited early (code ${code})`))));
  return Promise.race([result, timeout, exited]).finally(() => child.kill());
}

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('s28.slow: no Chrome or Edge found; set CHROME_PATH');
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
        name: 's28-result',
        configureServer(s) {
          s.middlewares.use('/__s28_result', (req, res) => {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => (res.end('ok'), deliver(body)));
          });
        },
      },
    ],
  });
  await server.listen();
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    if (addr.port === VITE_DEFAULT_PORT) throw new Error('s28.slow: refused port 5173');
    const page = `http://127.0.0.1:${addr.port}/tests/browser/s28.html?repo=o/fixture`;
    const body = JSON.parse(await runPage(browser, page, result));
    if (!Array.isArray(body)) throw new Error(`page error: ${body.error}`);
    const rows = body as { name: string; ok: boolean; detail?: string }[];
    const failed = rows.filter((r) => !r.ok);
    for (const r of failed) console.error(`FAIL ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
    console.log(`s28.slow: ${rows.length - failed.length}/${rows.length} assertions passed (${browser})`);
    return failed.length || !rows.length ? 1 : 0;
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
