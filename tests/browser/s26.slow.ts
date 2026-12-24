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
 *  - Diff DF17 at 1280px: under the map four cards 유형, 도시 구성, 규모, 복잡도 with a picture each; the block ends
 *    where the text column ends. Diff DF23: no map image head, the paper holds the map and its line list only; the
 *    list shows exactly when the width the map leaves holds it (src/ui/examples.ts listPlace), and its folder names
 *    change when the station names change.
 *  - Diff DF23 at 1840×930: the list shows left of the map, one row per line with the map's colour, without touching the
 *    map; through the first change the map slot, the map drawing and the list keep their boxes; with
 *    prefers-reduced-motion no station moves during the first change while the list shows.
 *  - Diff DF24 at 1280×800, 1380×900, 1440×900 and 1840×930: the list sits in the map slot's bottom-left corner,
 *    LIST_PAD from both edges; the map stays centred unless that brings it within LIST_GAP of the list, and then
 *    moves right to LIST_GAP past it, without shrinking. Whether a width centres or moves follows from the card
 *    heights (the paper is the text column's height less the cards), so only the rule is held at every width, plus
 *    one width where the move really happens (1380×900, about 45px short of LIST_GAP when centred) and one where it
 *    stays centred (1840×930). Diff DF25 made the type card two lines, the paper shorter and the map smaller, and
 *    1440×900 stopped moving (scale 1.050 → 0.950). Diff DF28 took the examples' type card back to one line (they are
 *    classified, so no closeness line): the scales went back to 0.670 at 1280×800, 1.002 at 1360×900 and 1.050 at
 *    1440×900 and 1840×930, and 1280 and 1440 move again (4px, 15px). Diff DF32's longer token help made the text
 *    column, so the paper, 18px taller: 1360×900 reached scale 1.050 and its list no longer fit (5px short), so the
 *    moving width became 1380×900 (list fits with about 7px to spare; 1440×900 scale 1.097). If that width stops
 *    moving after a card or form change, pick a new width by measurement.
 *  - Every run pins prefers-color-scheme to dark: the dark set (style B) has tighter spacing, so the scheme changes
 *    the text column, the cards, the paper and the map scale, and an unpinned run follows the machine's setting.
 *  - AC1-4 with prefers-reduced-motion: no station moves during the first change, both pictures are seen half faded.
 *  - AC1-5: hovering a line thickens it, draws it last, fades the other lines and the stations off it to 0.14 over
 *    0.14 s, adds the same classes as hovering a line of the honojs/hono map; the rotation waits while it lasts.
 *    Touch taps (synthetic touch pointer events) latch, toggle off on the same line, off on a tap outside.
 *  - 360px: the slot is inside the width and 260px tall (Figma 폭 360 참고 189:710); the line list is hidden (DF23).
 *  - Diff DF27, DF28 at 360px and 1440×900, in Korean and in English: each of the three examples' type card has one
 *    note, the structure sentence, and it does not reach past its own box (lines read from each character's rect with
 *    a Range, tests/browser/lines.ts). The sentence names no type since DF28, so the type-name line-break checks DF27
 *    added here measured nothing and are gone (OPEN W7); s29.slow.ts keeps them for the screen identity card.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';
import { EXAMPLE_MAPS } from '../../src/design/examples';
import { LIST_GAP, LIST_PAD, exampleLineRows } from '../../src/ui/examples';
import { overflow, type LineSet } from './lines';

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

/** The map's scale without the list: the 480×380 map fitted into the slot inside the layer's inset. */
const fullScaleOf = (l: Report) => (l.fig ? Math.min((l.fig.width - 2 * l.inset) / 480, (l.fig.height - 2 * l.inset) / 380) : 0);

/**
 * DF24 from a driver listState: the list LIST_PAD from the map slot's left and bottom edges; the map box centred in the
 * slot, or, when centred it would come within LIST_GAP of the list, LIST_GAP right of the list. The SVG element spans
 * its layer and fits the 480×380 map box in its middle: that box is the map's.
 */
function corner(l: Report) {
  const map = 480 * l.scale;
  const mapLeft = l.svg.left + (l.svg.width - map) / 2;
  const centre = l.fig.left + (l.fig.width - map) / 2;
  const clear = l.list.left + l.list.width + LIST_GAP;
  const pad = [l.list.left - l.fig.left, l.fig.top + l.fig.height - l.list.top - l.list.height].map((v) => Math.round(v * 10) / 10);
  const centred = centre >= clear - 0.5;
  const ok = pad.every((v) => Math.abs(v - LIST_PAD) < 0.6) && Math.abs(mapLeft - (centred ? centre : clear)) < 1;
  return { ok, centred, pad, mapLeft: Math.round(mapLeft * 10) / 10, centre: Math.round(centre * 10) / 10, clear: Math.round(clear * 10) / 10 };
}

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
async function runPage(browser: string, url: string, width: number, reduced: boolean, height = 800): Promise<Report> {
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
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1024 });
    // The colour scheme is pinned (dark, the scheme every earlier run of this test had on its machine): style B's
    // spacing moves the paper and the map scale, which the DF24 widths depend on.
    await send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' },
        { name: 'prefers-color-scheme', value: 'dark' },
      ],
    });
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
  /** Diff DF27, DF28: the type cards' note lines of one run, both languages, all three examples. */
  const checkTypeNotes = (run: string, notes: Partial<Record<'ko' | 'en', LineSet[][]>> = {}) => {
    for (const lang of ['ko', 'en'] as const) {
      const sets = notes[lang] ?? [];
      // DF28: the examples are classified, so one type note each (the structure sentence, no closeness line).
      check(sets.length === 3 && sets.every((set) => set.length === 1), `DF28 ${run} ${lang}: one type note in each of the three examples (${sets.map((set) => set.length)})`);
      sets.forEach((set, i) =>
        set.forEach((s, j) => {
          check(overflow(s) === 0, `DF27 ${run} ${lang}: example ${i + 1} type note ${j + 1} stays inside its box (text to ${s.textRight}, box to ${s.boxRight})`);
        }),
      );
      console.log(`DF27 ${run} ${lang} type notes: ${sets.map((set) => set.map((s) => s.lines.map((l) => `「${l.trim()}」`).join(' / ')).join(' | ')).join(' || ')}`);
    }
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
    const sets: { at: number; names: string; lines: string }[] = m.sets ?? [];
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
    const paperText = String(sh.paperText ?? '');
    check(sh.heads === 0 && JSON.stringify(sh.paperParts) === JSON.stringify(['example-lines' + (sh.list?.shown ? '' : ' example-lines-off'), 'example']) && !/user\/|Metrository|Every repository|노선|파일|역 \d/.test(paperText), `DF23: no head over the map, the paper holds the line list and the map only (${sh.heads}, ${sh.paperParts}, ${paperText.slice(0, 60)})`);
    check(sh.list?.hidden === 'true' && sh.cardsHidden === 'true', 'DF17, DF23: line list and cards are hidden from screen readers (the slot name speaks for the block)');
    check(JSON.stringify(sh.cardSlots) === JSON.stringify(['유형', '도시 구성', '규모', '복잡도']) && sh.cardPictures === 4 && sh.cardSets === 3, `DF17: four cards with a picture each, one set per example (${sh.cardSlots}, ${sh.cardPictures}, ${sh.cardSets})`);
    // DF40: the complexity value is the score 「7: 역 14개, 노선 5개」, its note the relation in words (DF22, DF47).
    check(/^\d+: 역 \d+개, 노선 \d+개$/.test(sh.cardValues?.[3] ?? ''), `DF40: the complexity card value is the G with its counts (${sh.cardValues})`);
    check(sh.cardNotes?.[3]?.length === 1 && sh.cardNotes[3][0] === '"홍콩"보다 단순함', `DF17, DF47: the complexity card says the example is simpler than every city (${JSON.stringify(sh.cardNotes?.[3])})`);
    const rowsOf = (i: number) => exampleLineRows(EXAMPLE_MAPS[i]).map((row) => row.name).join(',');
    check([0, 1, 2, 0].every((ex, i) => sets[i]?.lines === rowsOf(ex)), `DF23: the line list names each example's lines as its station names come in (${sets.map((s) => s.lines)})`);
    const fits = (l: Report) => l.fig && l.list && (l.fig.width - l.list.width - LIST_GAP - 480 * l.scale) / 2 >= LIST_PAD;
    check(sh.list && sh.list.shown === !!fits(sh.list), `DF23: at 1280 the list shows exactly when it fits beside the map (${JSON.stringify(sh.list)})`);
    const c1280 = sh.list ? corner(sh.list) : null;
    check(!sh.list?.shown || c1280?.ok, `DF24: at 1280 the list sits in the slot's bottom-left corner and the map is centred or just clears it (${JSON.stringify(c1280)})`);
    check(!sh.list?.shown || Math.abs(sh.list.scale - fullScaleOf(sh.list)) < 0.002, `DF24: at 1280 the list does not shrink the map (scale ${sh.list?.scale}, without the list ${sh.list ? fullScaleOf(sh.list).toFixed(3) : '-'})`);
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
    check(n.list?.shown === false && n.list?.scale > 0 && !fits(n.list), `DF23: at 360 the map fills the width and the line list is hidden (${JSON.stringify(n.list)})`);
    checkTypeNotes('360', n.typeNotes);

    const w = await runPage(browser, `${base}?s26=wide`, 1840, false, 930);
    console.log('wide', JSON.stringify(w));
    check(!w.failure, `wide: driver finished (${w.failure})`);
    const f = w.first ?? {};
    check(f.shown === true && f.hidden === 'true' && fits(f), `DF23: at 1840×930 the line list shows, hidden from screen readers (${JSON.stringify(f)})`);
    const c1840 = f.list && f.fig && f.svg ? corner(f) : null;
    check(c1840?.ok && c1840.centred, `DF24: at 1840×930 the list sits LIST_PAD from the slot's left and bottom edges and the map stays centred, clear of it (${JSON.stringify(c1840)})`);
    check(Math.abs(f.scale - fullScaleOf(f)) < 0.002, `DF23: the list does not shrink the map (scale ${f.scale}, without the list ${fullScaleOf(f).toFixed(3)})`);
    const rows: { line: string; name: string; swatch: string }[] = w.rows ?? [];
    const lastShown = EXAMPLE_MAPS[1];
    check(rows.map((row) => row.name).join(',') === exampleLineRows(lastShown).map((row) => row.name).join(',') && rows.every((row) => row.swatch && row.swatch === w.strokes?.[row.line]), `DF23: one row per line of the example shown, each in the colour the map draws it (${JSON.stringify(rows)} / ${JSON.stringify(w.strokes)})`);
    check(w.nameSets === 2 && w.pairs === 2 && JSON.stringify(w.lists) === JSON.stringify([rowsOf(0), rowsOf(1)]), `DF23: the list changes in the same moment as the station names (${w.nameSets} name sets, ${w.pairs} pairs, ${w.lists})`);
    check(w.boxes?.fig === 1 && w.boxes?.svg === 1 && w.boxes?.list === 1 && JSON.stringify(w.boxes?.shown) === '["true"]', `DF23: map slot, map box and list keep their boxes through the change (${JSON.stringify(w.boxes)})`);
    check(w.scroll?.scrollWidth <= w.scroll?.clientWidth, 'wide: no horizontal scroll');
    check(w.errors?.length === 0, `wide: console errors 0 (${w.errors?.slice(0, 3)})`);

    const p = await runPage(browser, `${base}?s26=place`, 1440, false, 900);
    console.log('place 1440', JSON.stringify(p));
    const pl = p.list ?? {};
    check(!p.failure && pl.shown === true && pl.hidden === 'true' && fits(pl), `DF24: at 1440×900 the line list shows, hidden from screen readers (${p.failure}, ${JSON.stringify(pl)})`);
    // The rule only: centred after DF25's two-line type card, moving again (15px) since DF28 took the card back to one line.
    const c1440 = pl.list && pl.fig && pl.svg ? corner(pl) : null;
    check(c1440?.ok, `DF24: at 1440×900 the list sits in the slot's bottom-left corner and the map is centred, or LIST_GAP right of the list when centring would come closer (${JSON.stringify(c1440)})`);
    check(Math.abs(pl.scale - fullScaleOf(pl)) < 0.002, `DF24: at 1440×900 the list does not shrink the map (scale ${pl.scale}, without the list ${fullScaleOf(pl).toFixed(3)})`);
    check(p.scroll?.scrollWidth <= p.scroll?.clientWidth, 'place 1440: no horizontal scroll');
    check(p.errors?.length === 0, `place 1440: console errors 0 (${p.errors?.slice(0, 3)})`);
    checkTypeNotes('1440', p.typeNotes);

    // A width where the move really happens (measured after DF32: centred, the map would sit about 45px short of
    // LIST_GAP from the list, and the list fits with about 7px to spare; 1360 no longer fits the list).
    const q = await runPage(browser, `${base}?s26=place`, 1380, false, 900);
    console.log('place 1380', JSON.stringify(q));
    const ql = q.list ?? {};
    check(!q.failure && ql.shown === true && fits(ql), `DF24: at 1380×900 the line list shows (${q.failure}, ${JSON.stringify(ql)})`);
    const c1380 = ql.list && ql.fig && ql.svg ? corner(ql) : null;
    check(c1380?.ok && !c1380.centred, `DF24: at 1380×900 the centred map would come within LIST_GAP of the corner list, so it moves right to LIST_GAP past it (${JSON.stringify(c1380)})`);
    check(Math.abs(ql.scale - fullScaleOf(ql)) < 0.002, `DF24: at 1380×900 moving the map does not shrink it (scale ${ql.scale}, without the list ${fullScaleOf(ql).toFixed(3)})`);
    check(q.scroll?.scrollWidth <= q.scroll?.clientWidth, 'place 1380: no horizontal scroll');
    check(q.errors?.length === 0, `place 1380: console errors 0 (${q.errors?.slice(0, 3)})`);

    const wr = await runPage(browser, `${base}?s26=reduce`, 1840, true, 930);
    console.log('wide reduce', JSON.stringify(wr));
    check(!wr.failure && wr.list?.shown === true, `wide reduce: driver finished with the list shown (${wr.failure}, ${JSON.stringify(wr.list)})`);
    check(wr.first >= 5500 && wr.firstEnd > wr.first && wr.movedDuringFirst === 0, `DF23 with A-3a: no station moved during the first change while the list shows (${wr.first}-${wr.firstEnd}, ${wr.movedDuringFirst})`);
    check(wr.errors?.length === 0, `wide reduce: console errors 0 (${wr.errors?.slice(0, 3)})`);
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
