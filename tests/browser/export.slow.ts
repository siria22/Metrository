/**
 * Slow test: M7 export in a real headless browser (SYSTEM §2 M7 assertion, AC6-1 PNG part).
 * Not collected by the fast suite (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/export.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port, never 5173.
 *
 * Checks: poster PNG is 2400x3600; map-only PNG is twice the SVG size (aspect = chosen map
 * aspect); the canvas is not tainted, so `toBlob` yields a PNG; the SVG blob is the string as is.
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

interface Row {
  name: string;
  ok: boolean;
  error?: string;
  type?: string;
  bytes?: number;
  sig?: boolean;
  width?: number;
  height?: number;
  centre?: number[];
}

/** Opens `url` in a headless browser and resolves with what the page POSTs to /__export_result. */
function runPage(browser: string, url: string, result: Promise<string>): Promise<string> {
  const profile = mkdtempSync(join(tmpdir(), 'metrository-export-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, url];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('export.slow: page gave no result in 60 s')), 60000).unref());
  const exited = new Promise<string>((_, reject) => child.on('exit', (code) => reject(new Error(`export.slow: browser exited early (code ${code})`))));
  return Promise.race([result, timeout, exited]).finally(() => child.kill());
}

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('export.slow: no Chrome or Edge found; set CHROME_PATH');
    return 2;
  }
  let deliver: (body: string) => void = () => {};
  const result = new Promise<string>((resolve) => (deliver = resolve));
  const server = await createServer({
    root: process.cwd(),
    logLevel: 'error',
    server: { port: await freePort(), strictPort: true, host: '127.0.0.1' },
    plugins: [
      {
        name: 'export-result',
        configureServer(s) {
          s.middlewares.use('/__export_result', (req, res) => {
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
    if (addr.port === VITE_DEFAULT_PORT) throw new Error('export.slow: refused port 5173');
    const rows: Row[] = JSON.parse(await runPage(browser, `http://127.0.0.1:${addr.port}/tests/browser/export.html`, result));
    const by = new Map(rows.map((r) => [r.name, r]));
    const expect: [string, number, number][] = [
      ['poster', 2400, 3600],
      ['landscape', 2400, 1600],
      ['square', 1800, 1800],
    ];
    const failures: string[] = [];
    let asserts = 0;
    const check = (cond: boolean, what: string) => {
      asserts++;
      if (!cond) failures.push(what);
    };
    for (const [name, w, h] of expect) {
      const r = by.get(name);
      check(!!r && r.ok, `${name}: toBlob produced a file (${r?.error ?? 'missing'})`);
      if (!r || !r.ok) continue;
      check(r.type === 'image/png' && r.sig === true, `${name}: blob is a PNG (type ${r.type}, signature ${r.sig})`);
      check(r.width === w && r.height === h, `${name}: PNG is ${w}x${h} (got ${r.width}x${r.height})`);
      check(r.width! * 3 === r.height! * 2 || name !== 'poster', `${name}: poster aspect is 2:3`);
      // Centre of the artwork is the white station fill: the SVG was really drawn, not a blank canvas.
      check(!!r.centre && r.centre[0] > 240 && r.centre[1] > 240 && r.centre[2] > 240 && r.centre[3] === 255, `${name}: centre pixel is the drawn station (got ${r.centre})`);
    }
    check(by.get('svg')?.ok === true, 'svg: SVG blob equals the SVG string');
    console.log(JSON.stringify(rows));
    console.log(`export.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
    for (const f of failures) console.error(`FAIL ${f}`);
    return failures.length ? 1 : 0;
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
