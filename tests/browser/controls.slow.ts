/**
 * Slow test: S15 SC2 map controls and SC3 advanced settings on the real screen in a headless browser
 * (AC2-1 request count, AC2-3 analysed count and examples row, IA rules for the panel). GitHub is faked in
 * the page (tests/browser/controls.html); no request leaves the machine.
 *
 * Run: npx vite-node tests/browser/controls.slow.ts
 * Screenshots: SHOTS=<folder> npx vite-node tests/browser/controls.slow.ts  (sc2, sc3, empty and refused states, 1440 wide)
 * Browser: CHROME_PATH, else Chrome or Edge at the usual location. Random port, never 5173.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
  const profile = mkdtempSync(join(tmpdir(), 'metrository-controls-'));
  return { browser, args: ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--window-size=1440,1400'] };
};

function runPage(browser: string, url: string, result: Promise<string>): Promise<string> {
  const b = base(browser);
  const child = spawn(b.browser, [...b.args, url], { stdio: 'ignore' });
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('controls.slow: page gave no result in 90 s')), 90000).unref());
  const exited = new Promise<string>((_, reject) => child.on('exit', (code) => reject(new Error(`controls.slow: browser exited early (code ${code})`))));
  return Promise.race([result, timeout, exited]).finally(() => child.kill());
}

function screenshot(browser: string, url: string, file: string): Promise<void> {
  const b = base(browser);
  const child = spawn(b.browser, [...b.args, '--virtual-time-budget=20000', `--screenshot=${file}`, url], { stdio: 'ignore' });
  return new Promise((ok, fail) => {
    const t = setTimeout(() => (child.kill(), fail(new Error(`screenshot ${file} timed out`))), 90000);
    child.on('exit', () => (clearTimeout(t), ok()));
  });
}

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('controls.slow: no Chrome or Edge found; set CHROME_PATH');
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
        name: 'controls-result',
        configureServer(s) {
          s.middlewares.use('/__controls_result', (req, res) => {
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
    if (addr.port === VITE_DEFAULT_PORT) throw new Error('controls.slow: refused port 5173');
    const page = `http://127.0.0.1:${addr.port}/tests/browser/controls.html?repo=o/fixture`;
    const shots = process.env.SHOTS;
    if (shots) {
      for (const s of ['sc2', 'sc3', 'empty', 'refused']) await screenshot(browser, `${page}&shot=${s}`, resolve(shots, `controls-${s}.png`));
      console.log(`controls.slow: screenshots in ${resolve(shots)}`);
      return 0;
    }
    const body = JSON.parse(await runPage(browser, page, result));
    if (!Array.isArray(body)) throw new Error(`page error: ${body.error}`);
    const rows = body as { name: string; ok: boolean; detail?: string }[];
    const failed = rows.filter((r) => !r.ok);
    for (const r of failed) console.error(`FAIL ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
    console.log(`controls.slow: ${rows.length - failed.length}/${rows.length} assertions passed (${browser})`);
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
