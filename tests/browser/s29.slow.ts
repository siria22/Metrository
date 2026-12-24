/**
 * Slow test: S29 identity card on the real app page in headless Chrome. Not collected by the fast suite
 * (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/s29.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 *
 * Builds the three unclassified fixtures (ky, hono, vite) and express from `?repo=` with the fake GitHub of
 * s18-fake.ts, at 1280 and 360 wide, and reads the card (Figma 아이덴티티 카드 173:4505, 복잡도 항목 153:1876):
 *  - AC3-1: title 「아이덴티티 카드」, five cards in order (diff DF22), type named by the nearest type (DF6) over one
 *    line (DF39), the closeness with the nearest type's shape (DF25) and one degree word (조금, 꽤, 상당히) without the
 *    type name, city and scale with their D5 sentence, no `%` and no digit in those three, one picture each.
 *  - DF22: the complexity card 「복잡도」 with the G and its counts as its value (DF40: 「28: 역 140개, 노선 11개」), the
 *    sign line 「= 베이징」 (DF38) and the nearest city's drawing; type, city, scale and complexity two by two at 1280
 *    with equal heights per row, one column at 360, the comparison card under them at full width.
 *  - AC3-2 (screen) with ledger diff DF4: the comparison card's heading 「이 저장소는 …」 the engine's G gives for that
 *    repository, no name and no G line (DF22), no bar picture and no strip, a row of five pictures: the four
 *    comparison cities nearest the G in G order with this repository's map (no text in it, ▲ under it, spoken
 *    「이 저장소」) between the simpler and the more complex ones, each city named under its drawing, and the
 *    comparison data source line.
 *  - Sizes: pictures equal and 132:72; at 360 the row stays inside its item.
 *  - Diff DF28 (express, classified as Branching City): the type item is the type's name over one line, its structure
 *    sentence, with no closeness line, in Korean and English.
 *  - English screen: 「Somewhat close to …」 and 「This repository is as complex as the …」 forms, no Hangul in the card.
 *  - Diff DF27, also at 1440 and 1840 wide (ky, whose nearest type is the longest name): in both languages the type
 *    item's gloss lines break before a type name and never inside it (lines read from each character's rect with a
 *    Range, tests/browser/lines.ts), each name is one `span.keep`, and no gloss reaches past its own box.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';
import { CITY_IDS, screenCopy } from '../../src/design/copy';
import { CITY_ROWS } from '../../src/identity';
import { ARCHETYPES } from '../../src/identity/archetypes';
import type { RawGraph } from '../../src/ir/types';
import { drawMap } from '../../src/pipeline/draw';
import { createEngine } from '../../src/pipeline/engine';
import type { CollectStats, CollectedSources } from '../../src/source/github';
import { complexityRow, identityCard } from '../../src/ui/card';
import type { Collection } from '../../src/ui/collect';
import { mapConfig, viewOf } from '../../src/ui/state';
import { loadFixture } from '../fixtures';
import { nameCount, overflow, splitNames, type LineSet } from './lines';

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
  name: 's29-harness',
  transformIndexHtml(html) {
    return html
      .replace('<script type="module" src="/src/ui/main.ts"></script>', '<script type="module" src="/tests/browser/s18-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>\n    <script type="module" src="/tests/browser/s29-driver.ts"></script>');
  },
  configureServer(s) {
    s.middlewares.use('/__s29_result', (req, res) => {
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
  const profile = mkdtempSync(join(tmpdir(), 'metrository-s29-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`s29.slow: browser exited early (code ${code})`))));
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`s29.slow: ${url} gave no result in 90 s`)), 90000).unref());
  const work = (async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    const t0 = Date.now();
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() - t0 > 20000) throw new Error('s29.slow: no DevTools port');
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


const ko = screenCopy.ko;
const en = screenCopy.en;
const engine = createEngine();
const collectionOf = (raw: RawGraph): Collection => ({ raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources });
/** What the card should say for a fixture, from the same engine in Node. */
function expected(repo: string) {
  const raw = loadFixture(repo);
  const view = viewOf(collectionOf(raw), drawMap(engine, raw, mapConfig()));
  const id = view.identity;
  return {
    id,
    koCard: identityCard(id, ko, repo),
    enCard: identityCard(id, en, repo),
    row: complexityRow(id.complexity.g),
  };
}
const hangul = (s: string) => /[\u3131-\u318E\uAC00-\uD7A3]/.test(s);

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('s29.slow: no Chrome or Edge found; set CHROME_PATH');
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
    if (addr.port === 5173 || addr.port === 4173) throw new Error('s29.slow: refused a reserved port');
    const base = `http://127.0.0.1:${addr.port}/`;
    const runs: [string, number][] = [
      ['sindresorhus/ky', 1280],
      ['honojs/hono', 1280],
      ['vitejs/vite', 1280],
      ['expressjs/express', 1280],
      ['sindresorhus/ky', 360],
      ['honojs/hono', 360],
      ['vitejs/vite', 360],
      // DF27: the widths where 「Modular / Metropolis」 broke (1440) and the widest screen of the brief (1840).
      ['sindresorhus/ky', 1440],
      ['sindresorhus/ky', 1840],
    ];
    const only = process.env.S29_ONLY;
    for (const [repo, width] of runs.filter(([repo]) => !only || repo === only)) {
      const name = `${repo}@${width}`;
      const want = expected(repo);
      const r = await runPage(browser, `${base}?repo=${repo}`, width, false);
      console.log(name, JSON.stringify(r));
      check(!r.failure, `${name}: driver finished (${r.failure})`);
      check(r.errors?.length === 0, `${name}: console errors 0 (${r.errors?.slice(0, 3)})`);
      check(r.page?.scrollWidth <= r.page?.clientWidth, `${name}: no horizontal scroll`);
      const k = r.ko ?? {};
      const items: Record<string, any> = Object.fromEntries((k.items ?? []).map((i: any) => [i.slot, i]));
      check(k.title === '아이덴티티 카드', `${name}: title 아이덴티티 카드 (${k.title})`);
      check(JSON.stringify(k.slots) === JSON.stringify(['type', 'urban', 'scale', 'complexity', 'comparison']), `${name}: five cards in order (${k.slots})`);
      // DF22: two by two from 1024px with equal heights per row, one column under it; the comparison card at full width.
      const bx = (slot: string) => items[slot]?.box ?? {};
      const [ty, ur, sc, cp, cm] = ['type', 'urban', 'scale', 'complexity', 'comparison'].map(bx);
      if (width >= 1024) {
        check(k.gridColumns === 2, `${name}: grid of two columns (${k.gridColumns})`);
        check(ty.top === ur.top && ty.bottom === ur.bottom && sc.top === cp.top && sc.bottom === cp.bottom && ur.left > ty.left && sc.top > ty.top, `${name}: 유형 | 도시 구성 over 규모 | 복잡도, equal heights per row (${JSON.stringify([ty, ur, sc, cp])})`);
        check(cm.left === ty.left && cm.right === ur.right && cm.top > sc.bottom, `${name}: comparison card under the grid at full width (${JSON.stringify(cm)})`);
      } else {
        check(k.gridColumns === 1, `${name}: one column (${k.gridColumns})`);
        check([ur, sc, cp, cm].every((b, i) => b.left === ty.left && b.top > [ty, ur, sc, cp][i].top), `${name}: 유형, 도시 구성, 규모, 복잡도, comparison in one column`);
      }
      // AC3-1 (unclassified fixtures; express is classified the same way but is not in AC3-1's denominator).
      const unclassifiedFixture = repo !== 'expressjs/express';
      if (unclassifiedFixture) {
        const t = items.type ?? {};
        check(t.name === '유형' && t.value === want.id.nearest, `${name}: type 유형 / ${want.id.nearest} (${t.name} / ${t.value})`);
        // DF39: one line, the closeness with the nearest type's shape, no unique-shape line and no type name.
        check(t.glosses?.length === 1 && !(t.glosses?.[0] ?? '').includes(want.id.nearest), `${name}: one type line without the type name (${t.glosses})`);
        const words = ['조금', '꽤', '상당히'].filter((w) => (t.glosses?.[0] ?? '').includes(` ${w} `));
        check(words.length === 1 && t.glosses?.[0] === ko.identity.closeToShape(want.id.nearest, want.id.degree), `${name}: nearest type's shape and one degree word (${t.glosses?.[0]})`);
        check(JSON.stringify(t.glosses) === JSON.stringify(want.koCard[0].glosses), `${name}: type glosses as the engine reads (${t.glosses})`);
        for (const slot of ['urban', 'scale']) {
          const it = items[slot] ?? {};
          const sentence = slot === 'urban' ? ko.identity.urbanGloss(it.value) : ko.identity.scaleGloss(it.value);
          check(sentence && JSON.stringify(it.glosses) === JSON.stringify([sentence]), `${name}: ${slot} has its D5 sentence (${it.value}: ${it.glosses})`);
        }
        for (const slot of ['type', 'urban', 'scale']) {
          const it = items[slot] ?? {};
          const all = [it.name, it.value, ...(it.glosses ?? [])].join(' ');
          check(!/[%0-9]/.test(all), `${name}: ${slot} has no % and no digit (${all})`);
          check(it.pictures === 1, `${name}: ${slot} keeps its picture (${it.pictures})`);
        }
      } else {
        // DF28: a classified type is its name over its structure sentence alone; the closeness line would repeat the value.
        const t = items.type ?? {};
        const primary = want.id.archetype.primary;
        check(primary !== null && t.name === '유형' && t.value === want.id.combined, `${name}: type 유형 / ${want.id.combined} (${t.name} / ${t.value})`);
        check(primary !== null && JSON.stringify(t.glosses) === JSON.stringify([ko.identity.typeGloss(primary, want.id.archetype.secondary)]), `${name}: one line, the structure sentence (${t.glosses})`);
        check(!(t.glosses ?? []).some((g: string) => g.includes('가까워요')), `${name}: no closeness line (${t.glosses})`);
        check(t.pictures === 1, `${name}: type keeps its picture (${t.pictures})`);
      }
      // AC3-2 screen part.
      const c = k.complexity ?? {};
      // The fake GitHub serves a tree without package manifests and bodies of import lines only, so the browser finds
      // no workspace package and fewer modules than the fixture's. With the drawing budgets lifted (diff DF30) G counts
      // every module as a line: hono moves from Berlin (Node 49.6, 19 lines) to Mexico City (browser 32, 11 lines), vite
      // from Beijing (Node 28.1) to Osaka (browser 27.0), across the two cities' log midpoint but inside the same row.
      // ky and express read the same G. Their sentence is held to the Node reading; vite to Node's G within 2 and
      // Node's row; hono to a well-formed sentence.
      const sameAsNode = repo === 'sindresorhus/ky' || repo === 'expressjs/express';
      const nearNode = repo !== 'honojs/hono';
      const forms = CITY_IDS.flatMap((city) => (['simpler', 'like', 'more'] as const).map((rel) => ko.identity.compare(city, rel)));
      const cmp = items.comparison ?? {};
      check(cmp.names === 0 && forms.includes(cmp.value) && cmp.glosses?.length === 0, `${name}: comparison card is the sentence alone, no name and no G line (${cmp.names}, ${cmp.value}, ${cmp.glosses})`);
      if (sameAsNode) check(cmp.value === want.koCard[4].value, `${name}: comparison sentence ${want.koCard[4].value} (${cmp.value})`);
      // DF22: the complexity card, the G as a whole number and the sign line against the city its picture draws. DF40:
      // the G with the stations and lines it counted.
      const score = items.complexity ?? {};
      const sign = String(score.glosses?.[0] ?? '').charAt(0) as '=' | '≤' | '≥' | '<' | '>';
      check(score.name === '복잡도' && /^[\d,]+: 역 [\d,]+개, 노선 [\d,]+개$/.test(score.value ?? ''), `${name}: complexity card 복잡도 / G: 역 x개, 노선 y개 (${score.name} / ${score.value})`);
      if (sameAsNode) check(score.value === want.koCard[3].value, `${name}: complexity value ${want.koCard[3].value} (${score.value})`);
      check(score.pictures === 1 && k.scoreCity && score.glosses?.length === 1 && score.glosses[0] === ko.identity.sign(k.scoreCity, sign), `${name}: sign line against the drawn city (${k.scoreCity}: ${score.glosses})`);
      check(k.scoreCity === CITY_IDS.find((id) => cmp.value === ko.identity.compare(id, 'like') || cmp.value === ko.identity.compare(id, 'simpler') || cmp.value === ko.identity.compare(id, 'more')), `${name}: the card draws the city the heading names (${k.scoreCity})`);
      // The fake tree moves vite's G a little (28.1 in Node, 27.0 here) without changing the row.
      const shownG = Number(String(score.value ?? '').split(':')[0].replace(/,/g, ''));
      if (nearNode) check(Math.abs(shownG - want.id.complexity.g) <= 2, `${name}: G within 2 of Node's G ${want.id.complexity.g.toFixed(1)} (${score.value})`);
      check(c.pics === 0 && c.strips === 0, `${name}: complexity item has no bar picture and no strip (${c.pics}, ${c.strips})`);
      check(c.pictures === 5 && c.svgs === 5 && c.cities?.length === 4, `${name}: five pictures, four of them cities (${c.pictures}, ${c.svgs}, ${c.cities})`);
      // Four distinct cities in ascending G, the repository's map between the simpler and the more complex ones.
      const gOf = (id: string) => CITY_ROWS.find((row) => row.id === id)?.g ?? Number.NaN;
      const gs = (c.cities ?? []).map(gOf);
      check(new Set(c.cities).size === 4 && gs.every((g: number, i: number) => i === 0 || g > gs[i - 1]), `${name}: cities in ascending G (${c.cities})`);
      if (nearNode)
        check(
          JSON.stringify(c.cities) === JSON.stringify([...want.row.simpler, ...want.row.more]) && c.hereIndex === want.row.simpler.length,
          `${name}: row ${want.row.simpler} | map | ${want.row.more} (got ${c.cities}, map at ${c.hereIndex})`,
        );
      else check(c.hereIndex >= 0 && c.hereIndex <= 4, `${name}: the map sits in the row (${c.hereIndex})`);
      check(JSON.stringify(c.names) === JSON.stringify((c.cities ?? []).map((id: (typeof CITY_IDS)[number]) => ko.identity.cities[id])), `${name}: city names under the drawings (${c.names})`);
      check(c.hereMark === '▲' && c.hereLabel === ko.identity.here && c.hereTexts === 0, `${name}: ▲ 「이 저장소」 under a map without words (${c.hereMark}, ${c.hereLabel}, ${c.hereTexts})`);
      check(c.source === ko.identity.metroSource, `${name}: comparison data source line`);
      check(c.rowScroll && c.rowScroll.scrollWidth <= c.rowScroll.clientWidth, `${name}: row fits its item (${JSON.stringify(c.rowScroll)})`);
      check(c.rowBox && c.itemBox && c.rowBox.left >= c.itemBox.left && c.rowBox.right <= c.itemBox.right, `${name}: row inside the item`);
      check(k.cardBox && k.cardBox.right <= r.page.clientWidth + 0.5, `${name}: card inside the width`);
      // Pictures share the row equally and keep the 132:72 drawing.
      const sizes = (c.picBoxes ?? []) as { width: number; height: number }[];
      check(sizes.length === 5 && sizes.every((b) => Math.abs(b.width - sizes[0].width) < 0.5 && Math.abs(b.height - (b.width * 72) / 132) < 1), `${name}: pictures equal and 132:72 (${sizes.map((b) => `${b?.width}x${b?.height}`)})`);
      // English screen.
      const e = r.en ?? {};
      const enItems: Record<string, any> = Object.fromEntries((e.items ?? []).map((i: any) => [i.slot, i]));
      check(JSON.stringify(enItems.type?.glosses) === JSON.stringify(want.enCard[0].glosses), `${name}: English type glosses (${enItems.type?.glosses})`);
      if (!unclassifiedFixture) check(enItems.type?.glosses?.length === 1 && !/close to/i.test(enItems.type.glosses[0]), `${name}: English type has one line and no closeness line (DF28, ${enItems.type?.glosses})`);
      const enForms = CITY_IDS.flatMap((city) => (['simpler', 'like', 'more'] as const).map((rel) => en.identity.compare(city, rel)));
      check(enForms.includes(enItems.comparison?.value), `${name}: English comparison card is a comparison sentence (${enItems.comparison?.value})`);
      if (sameAsNode) check(enItems.comparison?.value === want.enCard[4].value, `${name}: English comparison (${enItems.comparison?.value})`);
      check(/^[\d,]+: [\d,]+ stations?, [\d,]+ lines?$/.test(enItems.complexity?.value ?? ''), `${name}: English complexity value G: x stations, y lines (${enItems.complexity?.value})`);
      check(enItems.complexity?.name === 'Complexity' && enItems.complexity?.glosses?.[0] === en.identity.sign(e.scoreCity, String(enItems.complexity?.glosses?.[0] ?? '').charAt(0) as '='), `${name}: English complexity card and sign line (${enItems.complexity?.glosses})`);
      check(
        JSON.stringify(e.complexity?.names) === JSON.stringify((e.complexity?.cities ?? []).map((id: (typeof CITY_IDS)[number]) => en.identity.cities[id])) &&
          e.complexity?.hereLabel === en.identity.here &&
          e.complexity?.source === en.identity.metroSource,
        `${name}: English city names, map label and source line`,
      );
      check(!hangul(JSON.stringify(e.items ?? []) + JSON.stringify(e.complexity?.names ?? []) + (e.complexity?.hereLabel ?? '') + (e.complexity?.source ?? '')), `${name}: English card has no Hangul`);
      // Diff DF27: the type item's gloss lines break before a type name, never inside it, and stay inside their box.
      for (const [lang, part] of [['ko', k], ['en', e]] as const) {
        const sets: LineSet[] = part.typeLines ?? [];
        // DF28: one gloss line under a classified type; DF39: one under an Unclassified type too.
        const lineSets = 1;
        check(sets.length === lineSets, `${name} ${lang}: ${lineSets} type gloss line set(s) (${sets.length})`);
        sets.forEach((s, i) => {
          const shown = s.lines.map((l) => `「${l.trim()}」`).join(' / ');
          check(splitNames(s.lines, ARCHETYPES).length === 0, `${name} ${lang}: type gloss ${i + 1} breaks before a type name, never inside (${shown})`);
          check(s.keeps === nameCount(s.lines.join(''), ARCHETYPES), `${name} ${lang}: type gloss ${i + 1} has one span.keep per type name (${s.keeps})`);
          check(overflow(s) === 0, `${name} ${lang}: type gloss ${i + 1} stays inside its box (text to ${s.textRight}, box to ${s.boxRight})`);
        });
        console.log(`${name} ${lang} DF27 lines: value ${(part.typeValue?.lines ?? []).map((l: string) => `「${l.trim()}」`).join(' / ')} | ${sets.map((s) => s.lines.map((l) => `「${l.trim()}」`).join(' / ')).join(' | ')}`);
      }
    }
    console.log(`s29.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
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
