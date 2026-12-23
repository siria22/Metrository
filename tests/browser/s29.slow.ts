/**
 * Slow test: S29 identity card on the real app page in headless Chrome. Not collected by the fast suite
 * (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/s29.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 *
 * Builds the three unclassified fixtures (ky, hono, vite) and express from `?repo=` with the fake GitHub of
 * s18-fake.ts, at 1280 and 360 wide, and reads the card (Figma 아이덴티티 카드 173:4505, 복잡도 항목 153:1876):
 *  - AC3-1: title 「아이덴티티 카드」, four items in order, type named by the nearest type (DF6) over the unique-shape
 *    line (DF7) and the closeness line with one degree word (조금, 꽤, 상당히), city and scale with their D5 sentence,
 *    no `%` and no digit in those three, one picture each.
 *  - AC3-2 (screen): the comparison sentence the engine's G gives for that repository, no bar picture, five strip
 *    cards and one mark between the cards the G falls between, the caption and the comparison data source line.
 *  - Frame sizes: cards equal and 132:72, the mark bar 4 x 56, vite's cards 132 x 72 at 1280 (the frame's repository).
 *    At 360 the strip stays inside its item.
 *  - English screen: 「Somewhat close to …」 and 「… is as complex as the …」 forms, no Hangul in the card.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';
import { CITY_IDS, screenCopy } from '../../src/design/copy';
import { STRIP_G } from '../../src/design/strip';
import type { RawGraph } from '../../src/ir/types';
import { drawMap } from '../../src/pipeline/draw';
import { createEngine } from '../../src/pipeline/engine';
import type { CollectStats, CollectedSources } from '../../src/source/github';
import { identityCard, stripBefore } from '../../src/ui/card';
import type { Collection } from '../../src/ui/collect';
import { mapConfig, viewOf } from '../../src/ui/state';
import { loadFixture } from '../fixtures';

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
    markIndex: stripBefore(id.complexity.g, STRIP_G),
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
      check(JSON.stringify(k.slots) === JSON.stringify(['type', 'urban', 'scale', 'complexity']), `${name}: four items in order (${k.slots})`);
      // AC3-1 (unclassified fixtures; express is classified the same way but is not in AC3-1's denominator).
      const unclassifiedFixture = repo !== 'expressjs/express';
      if (unclassifiedFixture) {
        const t = items.type ?? {};
        check(t.name === '유형' && t.value === want.id.nearest, `${name}: type 유형 / ${want.id.nearest} (${t.name} / ${t.value})`);
        check(t.glosses?.[0] === ko.identity.unique, `${name}: unique-shape line first (${t.glosses?.[0]})`);
        const words = ['조금', '꽤', '상당히'].filter((w) => (t.glosses?.[1] ?? '').includes(` ${w} `));
        check(words.length === 1 && t.glosses?.[1]?.startsWith(`${want.id.nearest}에 `), `${name}: nearest type with one degree word (${t.glosses?.[1]})`);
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
      }
      // AC3-2 screen part.
      const c = k.complexity ?? {};
      // The fake GitHub serves bodies of import lines only, so line counts differ from the fixture's. For hono that
      // moves the base network's G from Beijing (Node, fixture line counts) to Osaka (browser); the other three read
      // the same G. hono is held to a well-formed sentence, the rest to the Node reading.
      const sameAsNode = repo !== 'honojs/hono';
      const forms = CITY_IDS.flatMap((city) => (['simpler', 'like', 'more'] as const).map((rel) => ko.identity.compare(repo, city, rel)));
      check(items.complexity?.name === '복잡도' && forms.includes(items.complexity?.value), `${name}: complexity item is a comparison sentence (${items.complexity?.value})`);
      if (sameAsNode) check(items.complexity?.value === want.koCard[3].value, `${name}: comparison sentence ${want.koCard[3].value} (${items.complexity?.value})`);
      check(c.pics === 0, `${name}: complexity item has no bar picture (${c.pics})`);
      check(c.cards === 5 && c.cardSvgs === 5 && c.marks === 1, `${name}: five strip cards and one mark (${c.cards}, ${c.cardSvgs}, ${c.marks})`);
      if (sameAsNode) check(c.markIndex === want.markIndex, `${name}: mark after ${want.markIndex} cards (G ${want.id.complexity.g.toFixed(3)}; got ${c.markIndex})`);
      check(c.repo === repo, `${name}: mark names the repository (${c.repo})`);
      check(c.caption === ko.identity.stripCaption, `${name}: strip caption (${c.caption})`);
      check(c.source === ko.identity.metroSource, `${name}: comparison data source line`);
      check(c.stripScroll && c.stripScroll.scrollWidth <= c.stripScroll.clientWidth, `${name}: strip fits its item (${JSON.stringify(c.stripScroll)})`);
      check(c.stripBox && c.itemBox && c.stripBox.left >= c.itemBox.left && c.stripBox.right <= c.itemBox.right, `${name}: strip inside the item`);
      check(k.cardBox && k.cardBox.right <= r.page.clientWidth + 0.5, `${name}: card inside the width`);
      // Cards share the row equally and keep the 132:72 drawing; the mark column is as wide as the repository name.
      const sizes = (c.cardBoxes ?? []) as { width: number; height: number }[];
      check(sizes.length === 5 && sizes.every((b) => Math.abs(b.width - sizes[0].width) < 0.5 && Math.abs(b.height - (b.width * 72) / 132) < 1), `${name}: cards equal and 132:72 (${sizes.map((b) => `${b.width}x${b.height}`)})`);
      check(c.bar?.width === 4 && c.bar?.height === 56, `${name}: mark bar 4 x 56 (${JSON.stringify(c.bar)})`);
      if (width === 1280) {
        // The frame's own repository: vite's name leaves the cards at the frame's 132 x 72.
        if (repo === 'vitejs/vite') check(sizes.every((b) => Math.abs(b.width - 132) <= 3 && Math.abs(b.height - 72) <= 2), `${name}: strip cards 132 x 72 as in Figma 173:4505 (${sizes.map((b) => `${b.width}x${b.height}`)})`);
      }
      // English screen.
      const e = r.en ?? {};
      const enItems: Record<string, any> = Object.fromEntries((e.items ?? []).map((i: any) => [i.slot, i]));
      check(JSON.stringify(enItems.type?.glosses) === JSON.stringify(want.enCard[0].glosses), `${name}: English type glosses (${enItems.type?.glosses})`);
      const enForms = CITY_IDS.flatMap((city) => (['simpler', 'like', 'more'] as const).map((rel) => en.identity.compare(repo, city, rel)));
      check(enForms.includes(enItems.complexity?.value), `${name}: English complexity item is a comparison sentence (${enItems.complexity?.value})`);
      if (sameAsNode) check(enItems.complexity?.value === want.enCard[3].value, `${name}: English comparison (${enItems.complexity?.value})`);
      check(e.complexity?.caption === en.identity.stripCaption && e.complexity?.source === en.identity.metroSource, `${name}: English caption and source line`);
      check(!hangul(JSON.stringify(e.items ?? []) + (e.complexity?.caption ?? '') + (e.complexity?.source ?? '')), `${name}: English card has no Hangul`);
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
