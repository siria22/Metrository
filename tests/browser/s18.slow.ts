/**
 * Slow test: S18 in a real headless browser. Not collected by the fast suite (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/s18.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 *
 * Opens the real app page (index.html) with a fake GitHub built from the CC2 fixtures (s18-fake.ts) and a driver
 * (s18-driver.ts), at 360x800 and 1280x800, and once more at 360 in dark mode. Checks:
 *  - AC7-1: at 360px no horizontal scroll; map, Identity card, download button and top bar controls inside the width;
 *    the load panel (v3 S27, repository and token fields) and the download dialog too.
 *  - AC7-4 (automatic part): first screen guide, placeholder https://github.com/user/metrository (v3 AC1-1), building
 *    vitejs/vite gives a map, console errors 0. The example maps' rotation (v2 AC7-4) was replaced by v3 S26 (AC1-4):
 *    tests/browser/s26.slow.ts.
 *  - AC7-3: after switching to English the screen text has 0 Hangul (the 한국어 button name aside, OPEN FB15); the
 *    map keeps its viewBox and station marks while its head turns from Korean (노선, 파일 N개, …) to English (Lines,
 *    N files, …), diff DF13.
 *  - OPEN D6: back on a Korean screen, two touches spreading 80px to 240px zoom the map shown 3x, one touch then drags
 *    it, a mouse drag does not zoom (DF2 moved the zoom to the viewBox; tests/browser/zoom.slow.ts measures the rest
 *    of DF2).
 *  - SC4 growth view (S16): nothing outside the width at 360px.
 *  - SC2 controls panel and SC3 advanced settings (S15): panel, 고급 설정, file tree inside the width (under 1024px the
 *    v3 S27 bottom sheet, opened from the header row).
 *  - R31: in dark mode the page uses the dark tokens (canvas #0D0E16, card radius 6px); the map stays paper (D22).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';

/** A free port picked by the OS. Vite reads port 0 as its default 5173, which another dev server may hold. */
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

type Report = Record<string, any>;

let deliver: (body: string) => void = () => {};

const harness: Plugin = {
  name: 's18-harness',
  transformIndexHtml(html) {
    return html
      .replace('<script type="module" src="/src/ui/main.ts"></script>', '<script type="module" src="/tests/browser/s18-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>\n    <script type="module" src="/tests/browser/s18-driver.ts"></script>');
  },
  configureServer(s) {
    s.middlewares.use('/__s18_result', (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.end('ok');
        deliver(body);
      });
    });
  },
};

/** A page over the DevTools protocol: viewport and colour scheme are emulated, so 360px and dark mode are exact. */
async function runPage(browser: string, url: string, width: number, dark: boolean): Promise<Report> {
  const result = new Promise<string>((resolve) => (deliver = resolve));
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s18-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`s18.slow: browser exited early (code ${code})`))));
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`s18.slow: ${url} gave no result in 90 s`)), 90000).unref());
  const work = (async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    const t0 = Date.now();
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() - t0 > 20000) throw new Error('s18.slow: no DevTools port');
      await new Promise((r) => setTimeout(r, 100));
    }
    const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
    const ws = new WebSocket(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
    await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
    let id = 0;
    const pending = new Map<number, (v: unknown) => void>();
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id && pending.has(msg.id)) pending.get(msg.id)!(msg);
    };
    const send = (method: string, params: object = {}) =>
      new Promise((resolve) => {
        pending.set(++id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 1024 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    await send('Page.navigate', { url });
    const body = await result;
    ws.close();
    return JSON.parse(body) as Report;
  })();
  return Promise.race([work, timeout, exited]).finally(() => child.kill());
}

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('s18.slow: no Chrome or Edge found; set CHROME_PATH');
    return 2;
  }
  const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { port: await freePort(), strictPort: true, host: '127.0.0.1' }, plugins: [harness] });
  await server.listen();
  const failures: string[] = [];
  let asserts = 0;
  const check = (cond: unknown, what: string) => {
    asserts++;
    if (!cond) failures.push(what);
  };
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    if (addr.port === 5173) throw new Error('s18.slow: refused port 5173');
    const base = `http://127.0.0.1:${addr.port}/`;
    const runs: [string, string, number, boolean][] = [
      ['first-360', `${base}?s18=first`, 360, false],
      ['map-360', `${base}?repo=honojs/hono&s18=map`, 360, false],
      ['first-1280', `${base}?s18=first`, 1280, false],
      ['map-1280', `${base}?repo=honojs/hono&s18=map`, 1280, false],
      ['map-360-dark', `${base}?repo=honojs/hono&s18=map`, 360, true],
    ];
    for (const [name, url, width, dark] of runs) {
      const r = await runPage(browser, url, width, dark);
      console.log(name, JSON.stringify(r));
      check(!r.failure, `${name}: driver finished (${r.failure})`);
      check(r.page?.innerWidth === width, `${name}: viewport is ${width}px wide (got ${r.page?.innerWidth})`);
      check(r.page?.scrollWidth <= r.page?.clientWidth, `${name}: no horizontal scroll (scrollWidth ${r.page?.scrollWidth} > ${r.page?.clientWidth})`);
      check(r.outside?.length === 0, `${name}: no element outside the width (${r.outside?.slice(0, 5)})`);
      for (const [sel, ok] of Object.entries(r.inside ?? {})) check(ok, `${name}: ${sel} inside the width`);
      check(r.errors?.length === 0, `${name}: console errors 0 (${r.errors?.slice(0, 3)})`);
      if (r.mode === 'first') {
        // v3 AC1-1 replaces the v2 placeholder (S25, OPEN D7): the frame's example address.
        check(r.placeholder === 'https://github.com/user/metrository', `${name}: repository placeholder is https://github.com/user/metrository`);
        check(r.exampleLabel === '예시 노선도', `${name}: example slot is named (${r.exampleLabel})`);
        check(r.built?.stations > 0, `${name}: vitejs/vite builds a map (${r.built?.stations} stations)`);
      } else {
        check(r.tokenOutside?.length === 0, `${name}: token field inside the width (${r.tokenOutside?.slice(0, 3)})`);
        check(r.dialogOutside?.length === 0, `${name}: download dialog inside the width (${r.dialogOutside?.slice(0, 3)})`);
        for (const [sel, ok] of Object.entries(r.dialogInside ?? {})) check(ok, `${name}: dialog ${sel} inside the width`);
        check(r.locale?.lang === 'en' && r.locale?.koHangul > 0 && r.locale?.enHangul === 0, `${name}: English screen has 0 Hangul (${JSON.stringify(r.locale)})`);
        // Diff DF13: the language switch keeps the layout (frame and station marks) and redraws the head in English.
        const ml = r.mapLocale;
        check(ml?.sameStations && ml.ko.stations > 0 && ml.ko.stations === ml.en.stations && ml.ko.viewBox && ml.ko.viewBox === ml.en.viewBox,
          `${name}: the language switch keeps the map layout (${JSON.stringify(ml && { ko: [ml.ko.viewBox, ml.ko.stations], en: [ml.en.viewBox, ml.en.stations], same: ml.sameStations })})`);
        check(ml?.ko.legend === '노선' && /^파일 [\d,]+개, 역 [\d,]+개, 노선 [\d,]+개$/.test(ml.ko.stats) && ml.en.legend === 'Lines' && /^[\d,]+ files?, [\d,]+ stations?, [\d,]+ lines?$/.test(ml.en.stats),
          `${name}: the map head follows the screen language (${ml?.ko.legend}, ${ml?.ko.stats} -> ${ml?.en.legend}, ${ml?.en.stats})`);
        check(Math.abs(r.zoom?.pinched - 3) < 0.01, `${name}: two touches 80 -> 240px zoom 3x (got ${r.zoom?.pinched})`);
        check(r.zoom?.moved && r.zoom?.zoomedClass && r.zoom?.touchAction === 'none', `${name}: one touch drags the zoomed map (${JSON.stringify(r.zoom)})`);
        check(r.zoom?.scrollWidth <= r.page?.clientWidth, `${name}: zooming does not widen the page`);
        check(r.mouseIgnored, `${name}: a mouse drag does not zoom`);
        check(r.growthOutside?.length === 0 && r.growthScrollWidth <= r.growthClientWidth, `${name}: growth view inside the width (${r.growthOutside?.slice(0, 3)})`);
        for (const [sel, ok] of Object.entries(r.growthInside ?? {})) check(ok, `${name}: growth ${sel} inside the width`);
        for (const [sel, ok] of Object.entries(r.panelInside ?? {})) check(ok, `${name}: controls panel ${sel} inside the width`);
        check(r.advancedOutside?.length === 0 && r.advancedScrollWidth <= r.advancedClientWidth, `${name}: advanced settings inside the width (${r.advancedOutside?.slice(0, 5)})`);
        for (const [sel, ok] of Object.entries(r.advancedInside ?? {})) check(ok, `${name}: advanced ${sel} inside the width`);
        // DF41: the day theme (id paper) takes color/bg/primary/subtle.
        check(r.mapBg === '#F1EFFF', `${name}: map keeps the day theme (${r.mapBg})`);
      }
      if (dark) {
        check(r.page?.dark === true, `${name}: browser reports dark mode`);
        check(r.page?.bodyBg === 'rgb(13, 14, 22)' && r.page?.cardRadius === '6px', `${name}: dark tokens in use (${r.page?.bodyBg}, ${r.page?.cardRadius})`);
      } else {
        check(r.page?.bodyBg === 'rgb(249, 250, 252)' && r.page?.cardRadius === '10px', `${name}: light tokens in use (${r.page?.bodyBg}, ${r.page?.cardRadius})`);
      }
    }
    console.log(`s18.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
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
