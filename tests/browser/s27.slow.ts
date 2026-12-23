/**
 * Slow test: S27 in a real headless browser. Not collected by the fast suite (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/s27.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 * S27_SHOT=<folder> also saves screenshots of each measured state there.
 *
 * Opens the real app page with the CC2 fixture GitHub of s18-fake.ts, wrapped by s25-fake.ts (a token answers 401,
 * answers can be held), and the driver s27-driver.ts. Checks (PRD §4, denominators there; CASES C-3 to C-7, D-1 to D-5):
 *  - AC2-1 (header row part; the image head is S23's): name, 성장 보기 left of 내려받기, the result line gone, and at
 *    the page bottom the row 1px or less under the top bar, at 1280 and 360; folding the panel adds 노선도 설정.
 *  - AC2-2: the top bar has 다른 저장소 불러오기 and no address field or 「토큰」 button; the panel has the repository
 *    field, the token field, the guide link and 노선도 만들기 over a scrim; a held answer locks the three and the
 *    header's 성장 보기 and 내려받기, progress under the panel button; unlocked after the map and after a failure.
 *  - AC2-3: every legend row with 「+n」 opens, by mouse hover, a tooltip with n+1 folders including the named one,
 *    the row text unchanged; touch taps latch and unlatch (SYSTEM §4-13, OPEN YT-20). All four fixture repositories.
 *  - AC2-4: at 360x800 no settings panel under the body; the header's 노선도 설정 opens a sheet whose bottom is the
 *    screen bottom, with 프리셋, 표시할 노선 수, 표시할 역 수, 테마, 비율, the map in view above it.
 *  - Diff DF33 at 360, 768, 1024, 1280 and 1440, on the map screen and back on the first screen: the brand button
 *    shows 「(v」 + major.minor of package.json + 「)」 right of the name on its line, smaller and in the secondary
 *    text colour; brand and screen language stay on one row (64px from 1024px) and nothing passes the screen edge.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';

/** Diff DF33: the label the top bar must show, from package.json's version (major.minor). */
const VERSION_LABEL = `(v${(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version.split('.').slice(0, 2).join('.')})`;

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
/** Set by runPage while a page runs: saves a screenshot when S27_SHOT names a folder. */
let shoot: (name: string) => Promise<void> = async () => {};

const harness: Plugin = {
  name: 's27-harness',
  transformIndexHtml(html) {
    return html
      .replace('<script type="module" src="/src/ui/main.ts"></script>', '<script type="module" src="/tests/browser/s18-fake.ts"></script>\n    <script type="module" src="/tests/browser/s25-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>\n    <script type="module" src="/tests/browser/s27-driver.ts"></script>');
  },
  configureServer(s) {
    // Steps the driver reached, printed so a page that stops answering shows where it stopped.
    s.middlewares.use('/__s27_shot', (req, res) => {
      const name = new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? 'shot';
      void shoot(name).finally(() => res.end('ok'));
    });
    s.middlewares.use('/__s27_result', (req, res) => {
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
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s27-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`s27.slow: browser exited early (code ${code})`))));
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`s27.slow: ${url} gave no result in 180 s`)), 180000).unref());
  const work = (async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    const t0 = Date.now();
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() - t0 > 20000) throw new Error('s27.slow: no DevTools port');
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
    const folder = process.env.S27_SHOT;
    shoot = async (name) => {
      if (!folder) return;
      const shotMsg = (await send('Page.captureScreenshot', { format: 'png' })) as { result?: { data: string } };
      mkdirSync(folder, { recursive: true });
      if (shotMsg.result) writeFileSync(join(folder, `${name}${dark ? '-dark' : ''}.png`), Buffer.from(shotMsg.result.data, 'base64'));
    };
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
    console.error('s27.slow: no Chrome or Edge found; set CHROME_PATH');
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
  const near = (a: number, b: number, d = 1) => Math.abs(a - b) <= d;
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    if (addr.port === 5173 || addr.port === 4173) throw new Error('s27.slow: refused a reserved port');
    const base = `http://127.0.0.1:${addr.port}/`;
    const map = (repo: string, mode: string) => `${base}?repo=${repo}&s27=${mode}`;
    const runs: [string, string, number][] = [
      ['head-1280', map('honojs/hono', 'head'), 1280],
      ['head-360', map('honojs/hono', 'head'), 360],
      ['load-1280', map('honojs/hono', 'load'), 1280],
      ['load-360', map('honojs/hono', 'load'), 360],
      ['tip-hono', map('honojs/hono', 'tip'), 1280],
      ['tip-vite', map('vitejs/vite', 'tip'), 1280],
      ['tip-express', map('expressjs/express', 'tip'), 1280],
      ['tip-ky', map('sindresorhus/ky', 'tip'), 1280],
      ['tip-hono-360', map('honojs/hono', 'tip'), 360],
      ['sheet-360', map('honojs/hono', 'sheet'), 360],
      // Diff DF33: the version label at the five widths (two-row top bar under 1024px).
      ...[360, 768, 1024, 1280, 1440].map((w): [string, string, number] => [`version-${w}`, map('honojs/hono', 'version'), w]),
    ];
    let plusRows = 0;
    // S27_ONLY=load runs the runs whose name has that word (debugging); the suite runs them all.
    for (const [name, url, width] of runs.filter(([n]) => !process.env.S27_ONLY || n.includes(process.env.S27_ONLY))) {
      const r = await runPage(browser, url, width, false);
      console.log(name, JSON.stringify(r));
      check(!r.failure, `${name}: driver finished (${r.failure})`);
      check(r.errors?.length === 0, `${name}: console errors 0 (${r.errors?.slice(0, 3)})`);
      if (r.top) {
        check(r.top.inputs === 0, `${name}: C-3a no address field in the top bar (${r.top.inputs})`);
        check(r.top.token === 0, `${name}: C-3b no 「토큰」 button (${r.top.token})`);
        check(r.top.load === 1, `${name}: C-3c 다른 저장소 불러오기 in the top bar (${r.top.load})`);
      }
      if (r.mode === 'head') {
        const h = r.head ?? {};
        check(h.name === 'honojs/hono', `${name}: header name (${h.name})`);
        check(h.growth === '성장 보기' && h.download === '내려받기', `${name}: header buttons (${h.growth}, ${h.download})`);
        check(h.order, `${name}: D-1e 성장 보기 left of 내려받기`);
        check(h.sameRow, `${name}: name and buttons on one row from 1024px`);
        check(width < 1024 ? h.settingsShown : !h.settingsShown, `${name}: 노선도 설정 in the row only under 1024px or with the panel folded (${h.settingsShown})`);
        check(r.resultText === 0 && r.resultLine === 0, `${name}: D-1f no result line (${r.resultText}, ${r.resultLine})`);
        const s = r.scrolled ?? {};
        check(s.y > 0 && near(s.y, s.max), `${name}: scrolled to the bottom (${s.y}/${s.max})`);
        check(near(s.headTop, s.barBottom), `${name}: D-1a header row under the top bar at the bottom (${s.headTop} vs ${s.barBottom})`);
        if (width >= 1024) check(JSON.stringify(r.folded?.keys) === JSON.stringify(['controls-open', 'growth-open', 'download']), `${name}: folded panel puts 노선도 설정 first (${r.folded?.keys})`);
      } else if (r.mode === 'version') {
        for (const screen of ['map', 'first'] as const) {
          const v = r[screen] ?? {};
          check(v.text === VERSION_LABEL && v.inBrand, `${name} ${screen}: DF33 the brand shows ${VERSION_LABEL} (${v.text}, in brand ${v.inBrand})`);
          check(v.rightOfName && v.sameLine && v.verLines === 1, `${name} ${screen}: DF33 the version sits right of the name on its line, unwrapped (${v.rightOfName}, ${v.sameLine}, ${v.verLines})`);
          check(v.smaller && v.colour, `${name} ${screen}: DF33 smaller than the name, in the secondary text colour (${v.smaller}, ${v.colour})`);
          check(v.brandAndLangRow && (width < 1024 || near(v.barHeight, 64, 0.5)), `${name} ${screen}: DF33 brand and screen language on one row, the bar 64px from 1024px (${v.brandAndLangRow}, ${v.barHeight})`);
          check(v.insideBar && v.scroll, `${name} ${screen}: DF33 nothing in the top bar past the screen, no horizontal scroll (${v.insideBar}, ${v.scroll})`);
        }
      } else if (r.mode === 'load') {
        const p = r.panel ?? {};
        check(p.repo === 'load-repo' && p.token === 'load-token' && p.tokenType === 'password', `${name}: C-4 repository and token fields (${p.repo}, ${p.token})`);
        check(p.link === 1 && p.build === 1, `${name}: C-4 guide link and 노선도 만들기 (${p.link}, ${p.build})`);
        check(p.scrim && p.scrimHit && p.barOnTop && near(p.scrimOpacity, 0.32, 0.001), `${name}: scrim under the top bar (${p.scrimHit}, ${p.barOnTop}, ${p.scrimOpacity})`);
        check(p.expanded === 'true', `${name}: button says the panel is open`);
        check(p.box.left >= 0 && p.box.right <= width && near(p.box.top, p.barBottom + 4, 13), `${name}: panel under the top bar inside the screen (${JSON.stringify(p.box)})`);
        if (width >= 1024) check(near(p.box.width, 400) && near(p.box.right, p.buttonRight), `${name}: panel 400px, right edge on the button's (${p.box.width}, ${p.box.right} vs ${p.buttonRight})`);
        const h = r.held ?? {};
        check(h.repo && h.token && h.build, `${name}: C-5 panel fields and button locked (${JSON.stringify(h)})`);
        check(h.growth && h.download, `${name}: C-5 header 성장 보기 and 내려받기 locked (${h.growth}, ${h.download})`);
        check(h.label === '노선도 만드는 중' && h.progressBelow && !h.noticeAboveMap && h.panelOpen, `${name}: progress under the panel button only (${JSON.stringify(h)})`);
        const a = r.after ?? {};
        check(a.name === 'expressjs/express' && !a.growth && !a.download, `${name}: C-6 new map, header unlocked (${JSON.stringify(a)})`);
        check(!a.panelOpen && !a.scrim, `${name}: a new map closes the panel and the scrim`);
        const o = r.reopened ?? {};
        check(!o.repo && !o.token && !o.build && !o.link, `${name}: C-7 panel unlocked (${JSON.stringify(o)})`);
        const hf = r.heldFail ?? {};
        check(hf.repo && hf.build && hf.growth, `${name}: locked while the failing build is held`);
        const f = r.failed ?? {};
        check(String(f.text).startsWith('저장소를 찾지 못했어요.') && f.below && !f.noticeAboveMap, `${name}: error under the panel button (${JSON.stringify(f)})`);
        check(!f.repo && !f.build && !f.growth && f.name === 'expressjs/express', `${name}: unlocked after the failure, previous map kept`);
        check(r.tokenError?.link && r.tokenError?.below, `${name}: token error carries the guide link under it (${JSON.stringify(r.tokenError)})`);
        check(r.closing?.focus === 'load-open', `${name}: scrim, button and Esc close it, focus back on the button (${r.closing?.focus})`);
      } else if (r.mode === 'tip') {
        for (const row of r.plus ?? []) {
          plusRows++;
          const what = `${name} ${row.line} 「${row.text}」`;
          check(row.shown && row.focusing, `${what}: hover shows the tooltip and the highlight`);
          check(row.count, `${what}: D-3 ${row.n + 1} folders (${row.folders.length}: ${row.folders.join(', ')})`);
          check(row.named, `${what}: D-3 the named folder is listed`);
          check(row.unchanged, `${what}: D-3 row text unchanged`);
          check(String(row.title).endsWith(`노선에 묶인 폴더 ${row.folders.length}개`), `${what}: title (${row.title})`);
          check(row.inView, `${what}: tooltip inside the screen`);
        }
        check(r.afterLeave?.hidden && !r.afterLeave?.focusing, `${name}: leaving the map hides it`);
        const t = r.touch ?? {};
        check(t.on1 && t.off1 && t.on2 && t.offOutside, `${name}: touch tap latches, tapping again or outside unlatches (${JSON.stringify(t)})`);
      } else {
        const b = r.before ?? {};
        check(b.visibleSlider === 0, `${name}: D-4 no 표시할 노선 수 slider under the body (${b.visibleSlider})`);
        check(b.settings === 1 && JSON.stringify(b.buttons) === JSON.stringify(['노선도 설정', '성장 보기', '내려받기']), `${name}: D-4 header 노선도 설정, 성장 보기, 내려받기 (${b.buttons})`);
        check(b.nameAlone, `${name}: name on its own line over the buttons`);
        const o = r.open ?? {};
        check(o.shown && near(o.bottom, 800), `${name}: D-5 sheet bottom on the screen bottom (${o.bottom})`);
        for (const l of ['프리셋', '표시할 노선 수', '표시할 역 수', '테마', '비율']) check(o.labels?.includes(l), `${name}: D-5 sheet has ${l}`);
        check(o.mapAbove, `${name}: D-5 map in view above the sheet (map ${o.mapTop}-${o.mapBottom}, sheet top ${o.top})`);
        check(o.handle, `${name}: sheet handle`);
        check(!r.closed?.shown, `${name}: 닫기 closes the sheet`);
      }
    }
    if (!process.env.S27_ONLY) check(plusRows > 0, `legend rows with +n measured: ${plusRows}`);
    console.log(`s27.slow: ${asserts - failures.length}/${asserts} assertions passed, ${plusRows} +n legend rows (${browser})`);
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
