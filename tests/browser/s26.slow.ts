/**
 * Slow test: S26 example maps in a real headless browser. Not collected by the fast suite (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/s26.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 *
 * Opens the real app page (index.html) with the S18 fake GitHub (s26-fake.ts) and a driver (s26-driver.ts):
 *  - AC1-4 at 1280px: three examples, the next every 6 s (5.5 to 6.5 s apart), the fourth is the first again; a
 *    station both examples have keeps its circle and name nodes, at least one moves, its name moves with it; the map
 *    slot has station names only; the first screen asks GitHub for nothing.
 *  - Diff DF17 at 1280px: above the map the map image head (sample repository, 노선 legend, Metrository, the English
 *    slogan), under it four cards 유형, 도시 구성, 규모, 복잡도 with a picture each; the head names the next sample when
 *    the station names change; the block ends where the text column ends.
 *  - AC1-4 with prefers-reduced-motion: no station moves during the first change, both pictures are seen half faded.
 *  - AC1-5: hovering a line thickens it, draws it last, fades the other lines and the stations off it to 0.14 over
 *    0.14 s, adds the same classes as hovering a line of the honojs/hono map; the rotation waits while it lasts.
 *    Touch taps (synthetic touch pointer events) latch, toggle off on the same line, off on a tap outside.
 *  - 360px: the slot is inside the width and 260px tall (Figma 폭 360 참고 189:710).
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
  name: 's26-harness',
  transformIndexHtml(html) {
    return html.replace(
      '<script type="module" src="/src/ui/main.ts"></script>',
      '<script type="module" src="/tests/browser/s26-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>\n    <script type="module" src="/tests/browser/s26-driver.ts"></script>',
    );
  },
  configureServer(s) {
    s.middlewares.use('/__s26_result', (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.end('ok');
        deliver(body);
      });
    });
  },
};

/** A page over the DevTools protocol: viewport and reduced motion are emulated. */
async function runPage(browser: string, url: string, width: number, reduced: boolean): Promise<Report> {
  const result = new Promise<string>((resolve) => (deliver = resolve));
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s26-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`s26.slow: browser exited early (code ${code})`))));
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`s26.slow: ${url} gave no result in 120 s`)), 120000).unref());
  const work = (async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    const t0 = Date.now();
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() - t0 > 20000) throw new Error('s26.slow: no DevTools port');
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
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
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
    console.error('s26.slow: no Chrome or Edge found; set CHROME_PATH');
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
    if (addr.port === 5173 || addr.port === 4173) throw new Error(`s26.slow: refused port ${addr.port}`);
    const base = `http://127.0.0.1:${addr.port}/`;

    const m = await runPage(browser, `${base}?s26=move`, 1280, false);
    console.log('move', JSON.stringify(m));
    check(!m.failure, `move: driver finished (${m.failure})`);
    check(m.label === '예시 노선도' && m.role === 'img', `slot is an image named 예시 노선도 (${m.role}, ${m.label})`);
    const sets: { at: number; names: string; repo: string }[] = m.sets ?? [];
    check(sets.length === 4, `A-2: four example name sets in 19.8 s (got ${sets.length}: ${sets.map((s) => s.at)})`);
    const gaps = sets.slice(2).map((s, i) => s.at - sets[i + 1].at);
    check(gaps.length === 2 && gaps.every((g) => g >= 5500 && g <= 6500), `A-2a: changes 5500-6500 ms apart (${gaps})`);
    check(sets[1]?.at >= 5500 && sets[1]?.at <= 7500, `A-2a: first change about 6 s after the screen (${sets[1]?.at})`);
    check(new Set(sets.slice(0, 3).map((s) => s.names)).size === 3, 'A-2b: the first three examples have different names');
    check(sets[3]?.names === sets[0]?.names, 'A-2c: the fourth example is the first again');
    check(m.shared?.length >= 1, `A-2d: a station name in both the first and second example (${m.shared})`);
    check(m.sameNodes === true, 'A-2e, A-2g: shared stations keep their circle and name nodes');
    check(m.moved?.length >= 1, `A-2f: a shared station moved more than 1px (${m.moved})`);
    check(m.namesFollow === true, 'A-2h: each moved station took its name with it');
    const text = String(m.allText ?? '');
    check(!/Lines|노선|Metrository|files|유형|도시 구성|규모|복잡도/.test(text), `DF17: the map slot itself has station names only (${text.slice(0, 80)})`);
    const sh = m.sheet ?? {};
    const head: string[] = sh.head ?? [];
    check(head.some((x) => /^user\//.test(x)) && head.includes('main') && head.includes('노선') && head.includes('Metrository') && head.includes('Every repository has its own world.'), `DF17: the head has the sample repository, branch, 노선, brand and English slogan (${head.slice(0, 8)})`);
    check(sh.headHidden === 'true' && sh.cardsHidden === 'true', 'DF17: head and cards are hidden from screen readers (the slot name speaks for the block)');
    check(JSON.stringify(sh.cardSlots) === JSON.stringify(['유형', '도시 구성', '규모', '복잡도']) && sh.cardPictures === 4 && sh.cardSets === 3, `DF17: four cards with a picture each, one set per example (${sh.cardSlots}, ${sh.cardPictures}, ${sh.cardSets})`);
    check(sh.cardValues?.[3]?.startsWith('<'), `DF17: the complexity card signs the example simpler than every city (${sh.cardValues})`);
    check(new Set(sets.slice(0, 3).map((s) => s.repo)).size === 3 && sets[3]?.repo === sets[0]?.repo, `DF17: the head names each example's sample as its names come in (${sets.map((s) => s.repo)})`);
    check(sh.col && sh.block && sh.block.top === sh.col.top && Math.abs(sh.block.bottom - sh.col.bottom) <= 1, `DF17: the block is as tall as the text column (${JSON.stringify(sh.col)} / ${JSON.stringify(sh.block)})`);
    check(m.githubOnFirst?.length === 0, `the first screen asks GitHub for nothing (${m.githubOnFirst})`);

    const ex = m.exampleHover ?? {};
    check(ex.widthAfter > ex.widthBefore, `A-4a: hovered line thicker (${ex.widthBefore} -> ${ex.widthAfter})`);
    check(ex.last === true, 'A-4b: hovered line drawn last among the lines');
    check(ex.otherLines?.length === 1 && ex.otherLines[0] === 0.14, `A-4c: other lines at 0.14 (${ex.otherLines})`);
    check(ex.offStations?.length === 1 && ex.offStations[0] === 0.14, `A-4d: stations off the line at 0.14 (${ex.offStations})`);
    check(ex.onStations?.length === 1 && ex.onStations[0] === 1, `stations on the line stay at 1 (${ex.onStations})`);
    check(ex.changed > 0 && ex.durations?.length === 1 && ex.durations[0] === '0.14s', `A-4e: changed elements take 0.14s (${ex.durations})`);
    check(m.heldWhileHovered === true, 'the example waits while a line is highlighted');
    check(m.afterLeave === false, 'leaving the example ends the highlight');
    const mp = m.mapHover ?? {};
    check(JSON.stringify(mp.added) === JSON.stringify(ex.added) && ex.added?.length > 0, `A-5a: same classes as the map (${ex.added} / ${mp.added})`);
    check(mp.durations?.length === 1 && mp.durations[0] === '0.14s', `A-5b: map changed elements take 0.14s (${mp.durations})`);
    check(mp.otherLines?.includes(0.14), `the map fades its other lines to 0.14 too (${mp.otherLines})`);

    const t = m.touch ?? {};
    check(t.tapped?.length === 1, `touch: a tap latches the line (${t.tapped})`);
    check(t.again?.length === 0, `touch: tapping the same line turns it off (${t.again})`);
    check(t.outside?.length === 0, `touch: a tap outside turns it off (${t.outside})`);
    check(t.other?.[2]?.length === 1 && t.other[2][0] === t.other[1], `touch: a tap on another line moves the highlight (${JSON.stringify(t.other)})`);
    check(t.station?.[1]?.length >= 1 && String(t.station[0]).split(' ').every((l: string) => t.station[1].includes(l)), `touch: a tap on a station lights its lines (${JSON.stringify(t.station)})`);
    check(t.stationAgain?.length === 0, 'touch: the same station again turns it off');
    check(m.errors?.length === 0, `move: console errors 0 (${m.errors?.slice(0, 3)})`);

    const r = await runPage(browser, `${base}?s26=reduce`, 1280, true);
    console.log('reduce', JSON.stringify(r));
    check(!r.failure, `reduce: driver finished (${r.failure})`);
    check(r.reduced === true, 'reduce: the page sees prefers-reduced-motion: reduce');
    check(r.first >= 5500 && r.first <= 6800 && r.firstEnd > r.first, `reduce: one change about 6 s in (${r.first}-${r.firstEnd})`);
    check(r.movedDuringFirst === 0, `A-3a: no station moved during the first change (${r.movedDuringFirst})`);
    check(r.outBetween >= 1, `A-3b: the leaving example seen half faded (${r.outBetween} samples)`);
    check(r.nextBetween >= 1, `A-3c: the next example seen half faded (${r.nextBetween} samples)`);
    check(r.errors?.length === 0, `reduce: console errors 0 (${r.errors?.slice(0, 3)})`);

    const n = await runPage(browser, `${base}?s26=narrow`, 360, false);
    console.log('narrow', JSON.stringify(n));
    check(!n.failure, `narrow: driver finished (${n.failure})`);
    check(n.width === 360 && n.box?.left >= 0 && n.box?.right <= 360, `narrow: slot inside 360px (${JSON.stringify(n.box)})`);
    check(Math.abs(n.box?.height - 260) < 1, `narrow: slot 260px tall (${n.box?.height})`);
    check(n.svg?.width > 280 && n.svg?.height > 200, `narrow: the drawing fills the slot (${JSON.stringify(n.svg)})`);
    check(n.scroll?.scrollWidth <= n.scroll?.clientWidth, 'narrow: no horizontal scroll');
  } finally {
    await server.close();
  }
  console.log(`s26.slow: ${asserts - failures.length}/${asserts} checks passed`);
  for (const f of failures) console.log(`FAIL ${f}`);
  return failures.length === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
