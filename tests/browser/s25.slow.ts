/**
 * Slow test: S25 in a real headless browser. Not collected by the fast suite (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/s25.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 *
 * Opens the real app page with the CC2 fixture GitHub of s18-fake.ts, wrapped by s25-fake.ts (a token answers 401,
 * answers can be held), and the driver s25-driver.ts. Checks (PRD §4, denominators there):
 *  - AC1-1 at 360px (and 1280px): title, the six-language line under the repository field, the placeholder, the token
 *    field with no toggle, 노선도 만들기 under the token field and the guide link and as wide as the form, title and
 *    intro words not split over lines (word box line tops, SYSTEM §4-13), no horizontal scroll.
 *  - AC1-2: the link under the token field opens SC6 centred (2px, CASES RC15) in Korean with the GitHub menu names in
 *    English; Esc closes it and focus is back on the link; a wrong (fake) token shows the token error whose link opens
 *    the same overlay, and 닫기 gives focus back to that link; in English the guide has no Hangul.
 *  - AC1-3: with the GitHub answer held, the repository field, token field and button are disabled and dimmed, the
 *    steps are under the button and the button has not moved; after the map (back on SC1) and after a failure all
 *    three are unlocked.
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
  name: 's25-harness',
  transformIndexHtml(html) {
    return html
      .replace('<script type="module" src="/src/ui/main.ts"></script>', '<script type="module" src="/tests/browser/s18-fake.ts"></script>\n    <script type="module" src="/tests/browser/s25-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>\n    <script type="module" src="/tests/browser/s25-driver.ts"></script>');
  },
  configureServer(s) {
    // Steps the driver reached, printed so a page that stops answering shows where it stopped.
    s.middlewares.use('/__s25_log', (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.end('ok');
        if (process.env.S25_TRACE) console.log('  trace', body);
      });
    });
    s.middlewares.use('/__s25_result', (req, res) => {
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
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s25-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`s25.slow: browser exited early (code ${code})`))));
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`s25.slow: ${url} gave no result in 180 s`)), 180000).unref());
  const work = (async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    const t0 = Date.now();
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() - t0 > 20000) throw new Error('s25.slow: no DevTools port');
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
    console.error('s25.slow: no Chrome or Edge found; set CHROME_PATH');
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
  const MENUS_KO = 'https://docs.github.com/ko/';
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    if (addr.port === 5173 || addr.port === 4173) throw new Error('s25.slow: refused a reserved port');
    const base = `http://127.0.0.1:${addr.port}/`;
    const runs: [string, string, number][] = [
      ['layout-360', `${base}?s25=layout`, 360],
      ['layout-1280', `${base}?s25=layout`, 1280],
      ['guide-1280', `${base}?s25=guide`, 1280],
      ['guide-360', `${base}?s25=guide`, 360],
      ['lock-1280', `${base}?s25=lock`, 1280],
      ['lock-360', `${base}?s25=lock`, 360],
    ];
    // S25_ONLY=guide runs the runs whose name has that word (debugging); the suite runs them all.
    for (const [name, url, width] of runs.filter(([n]) => !process.env.S25_ONLY || n.includes(process.env.S25_ONLY))) {
      const r = await runPage(browser, url, width, false);
      console.log(name, JSON.stringify(r));
      check(!r.failure, `${name}: driver finished (${r.failure})`);
      check(r.errors?.length === 0, `${name}: console errors 0 (${r.errors?.slice(0, 3)})`);
      if (r.mode === 'layout') {
        check(r.page?.innerWidth === width, `${name}: viewport ${width}px (got ${r.page?.innerWidth})`);
        check(r.page?.scrollWidth <= r.page?.clientWidth && r.outside?.length === 0, `${name}: nothing wider than the screen (${r.outside?.slice(0, 3)})`);
        check(r.headline === '내 저장소는 어떤 모습일까요?', `${name}: title (${r.headline})`);
        check(r.intro?.length === 3, `${name}: three intro paragraphs (${r.intro?.length})`);
        for (const lang of ['TypeScript', 'JavaScript', 'Kotlin', 'Java', 'Python', 'Rust']) check(r.langs?.text?.includes(lang), `${name}: language line names ${lang}`);
        check(r.langs?.belowRepo && r.langs?.aboveToken, `${name}: language line under the repository field (${JSON.stringify(r.langs)})`);
        check(r.placeholder === 'https://github.com/user/metrository', `${name}: placeholder (${r.placeholder})`);
        check(r.token?.visible && r.token?.toggles === 0 && !r.token?.topToken, `${name}: token field shown with no toggle (${JSON.stringify(r.token)})`);
        check(r.order?.buildBelowToken && r.order?.buildBelowLink && r.order?.linkBelowToken, `${name}: 노선도 만들기 under the token field and the guide link (${JSON.stringify(r.order)})`);
        check(Math.abs(r.buildWidth?.build - r.buildWidth?.form) <= 1 && Math.abs(r.buildWidth?.left) <= 1, `${name}: 노선도 만들기 takes the form width (${JSON.stringify(r.buildWidth)})`);
        for (const [sel, words] of Object.entries(r.split ?? {})) check((words as string[]).length === 0, `${name}: ${sel} has no word split over lines (${(words as string[]).join(' ')})`);
        check(r.wordBreak === 'keep-all', `${name}: body word-break keep-all (${r.wordBreak})`);
        check(r.overflowWrap === 'break-word', `${name}: body overflow-wrap break-word (${r.overflowWrap})`);
      } else if (r.mode === 'guide') {
        const o = r.open1 ?? {};
        check(o.centreX <= 2, `${name}: overlay centred across (${o.centreX})`);
        check(o.centreY <= 2 || width < 1024, `${name}: overlay centred down (${o.centreY})`);
        check(o.role === 'dialog' && o.modal === 'true', `${name}: overlay is a modal dialog`);
        check(o.hangul > 0 && o.steps === 7, `${name}: Korean guide with seven steps (${o.hangul}, ${o.steps})`);
        check(o.menus?.length === 0, `${name}: GitHub menu names in English (${o.menus})`);
        check(o.focus === 'guide-close', `${name}: focus moves into the overlay (${o.focus})`);
        check(o.behindInert, `${name}: the screen under the overlay is inert`);
        check(o.create === 'https://github.com/settings/personal-access-tokens/new', `${name}: token page link (${o.create})`);
        check(String(o.docs).startsWith(MENUS_KO) && o.newTab === '_blank', `${name}: Korean docs link in a new tab (${o.docs})`);
        check(r.close1?.closed && r.close1?.focus === 'guide-open', `${name}: Esc closes and focus is back on the link (${JSON.stringify(r.close1)})`);
        check(String(r.tokenError?.text).startsWith('토큰으로 저장소를 열지 못했어요.') && r.tokenError?.belowButton, `${name}: token error under the button (${JSON.stringify(r.tokenError)})`);
        check(r.open2?.title === '토큰 발급 안내' && r.open2?.focus === 'guide-close', `${name}: the token error link opens the same overlay (${JSON.stringify(r.open2)})`);
        check(r.close2?.focus === 'guide-open-error', `${name}: 닫기 gives focus back to the error link (${r.close2?.focus})`);
        check(r.english?.hangul === 0 && String(r.english?.docs).startsWith('https://docs.github.com/en/'), `${name}: English guide, no Hangul, English docs (${JSON.stringify(r.english)})`);
      } else {
        const h = r.held ?? {};
        check(h.repo && h.token && h.build, `${name}: held answer locks repository field, token field and button (${JSON.stringify(h)})`);
        check(h.dimmed?.every((v: number) => v <= 0.5), `${name}: locked parts are dimmed (${h.dimmed})`);
        check(h.stepsBelow, `${name}: steps under the button (gap ${h.gap})`);
        check(h.moved <= 0.5, `${name}: button did not move (${h.moved}px)`);
        check(h.label === '노선도 만드는 중', `${name}: button says 노선도 만드는 중 (${h.label})`);
        check(!r.afterMap?.repo && !r.afterMap?.token && !r.afterMap?.build, `${name}: unlocked after the map (${JSON.stringify(r.afterMap)})`);
        check(r.heldFail?.repo && r.heldFail?.token && r.heldFail?.build, `${name}: locked while the failing build is held`);
        check(!r.afterFail?.repo && !r.afterFail?.token && !r.afterFail?.build && r.afterFail?.errorBelow, `${name}: unlocked after the failure, error under the button (${JSON.stringify(r.afterFail)})`);
      }
    }
    console.log(`s25.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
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
