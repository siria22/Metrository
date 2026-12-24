/**
 * Slow test: diff rows DF35 to DF41 (docs/v3-screen-polish/ledger/diff.md) on the real app page in headless Chrome.
 * Not collected by the fast suite (`tests/**\/*.test.ts`). The rules and strings are held in Node by
 * tests/df35-41.test.ts; this file measures what only the page shows.
 *
 * Run (from an upper-case drive path, OPEN W11): npx vite-node tests/browser/df35-41.slow.ts
 * Browser: CHROME_PATH, else Chrome or Edge at the usual Windows, macOS or Linux location. Random port.
 *
 * Builds ky, hono and vite from `?repo=` with the fake GitHub of s18-fake.ts at 360, 768 and 1440 wide (and hono at
 * 1440 in dark mode), in the day and the night theme, in Korean and in English, and reads:
 *  - DF35: the comparison sentence stands space/4 above its row of drawings (16px, 12px in the dark token set), where
 *    it stood space/2 (8px, 6px).
 *  - DF42 (replaces DF36): the complexity card's city picture is the comparison row's day drawing on the picture tile,
 *    the same in both map themes.
 *  - DF43: the four grid cards' pictures (type, city, scale, complexity) have one box, equal width and height at 4:3,
 *    and the computed corner radius radius/xs (3px) on all four corners.
 *  - DF37: the comparison row draws water in the theme's water colour.
 *  - DF40: the complexity value 「G: 역 x개, 노선 y개」 / 「G: x stations, y lines」 stays inside its box, breaking only
 *    between its units (the G, each count with its noun).
 *  - DF41: the map is on the day background #F1EFFF in the day theme; the two theme buttons are a sun and a moon of
 *    the same size, named 낮 테마 / 밤 테마 (Day theme / Night theme) by tooltip and accessible name, equally wide,
 *    the icon in the button's text colour at 3:1 or more on its background.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';
import { CITY_SKETCHES, cityArt } from '../../src/design/city-art';
import { screenCopy, type CityId } from '../../src/design/copy';
import { tokens } from '../../src/design/tokens';
import { scoreUnits } from '../../src/render/poster';
import type { RawGraph } from '../../src/ir/types';
import { drawMap } from '../../src/pipeline/draw';
import { createEngine } from '../../src/pipeline/engine';
import type { CollectStats, CollectedSources } from '../../src/source/github';
import { identityCard } from '../../src/ui/card';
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
  name: 'df3541-harness',
  transformIndexHtml(html) {
    return html.replace(
      '<script type="module" src="/src/ui/main.ts"></script>',
      '<script type="module" src="/tests/browser/s18-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>\n    <script type="module" src="/tests/browser/df35-41-driver.ts"></script>',
    );
  },
  configureServer(s) {
    s.middlewares.use('/__df3541_result', (req, res) => {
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
  const profile = mkdtempSync(join(tmpdir(), 'metrository-df3541-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`df35-41.slow: browser exited early (code ${code})`))));
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`df35-41.slow: ${url} gave no result in 90 s`)), 90000).unref());
  const work = (async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    const t0 = Date.now();
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() - t0 > 20000) throw new Error('df35-41.slow: no DevTools port');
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
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 1024 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    await send('Page.navigate', { url });
    const body = await result;
    ws.close();
    return JSON.parse(body) as Report;
  })();
  return Promise.race([work, timeout, exited]).finally(() => child.kill());
}

// ---- colour arithmetic (WCAG 2) ----
const channels = (c: string): number[] => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
const luminance = (c: string) => {
  const [r, g, b] = channels(c).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const engine = createEngine();
const collectionOf = (raw: RawGraph): Collection => ({ raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources });
const nodeCard = (repo: string, lang: 'ko' | 'en') => {
  const raw = loadFixture(repo);
  return identityCard(viewOf(collectionOf(raw), drawMap(engine, raw, mapConfig())).identity, screenCopy[lang], repo);
};
const identity = tokens.palette.identity;
const VALUE = { ko: /^[\d,]+: 역 [\d,]+개, 노선 [\d,]+개$/, en: /^[\d,]+: [\d,]+ stations?, [\d,]+ lines?$/ };

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('df35-41.slow: no Chrome or Edge found; set CHROME_PATH');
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
    if (addr.port === 5173 || addr.port === 4173) throw new Error('df35-41.slow: refused a reserved port');
    const base = `http://127.0.0.1:${addr.port}/`;
    const runs: [string, number, boolean][] = [
      ['sindresorhus/ky', 360, false],
      ['sindresorhus/ky', 768, false],
      ['sindresorhus/ky', 1440, false],
      ['honojs/hono', 360, false],
      ['honojs/hono', 1440, false],
      ['vitejs/vite', 360, false],
      ['honojs/hono', 1440, true],
    ];
    const gaps: string[] = [];
    const boxes: string[] = [];
    for (const [repo, width, dark] of runs) {
      const name = `${repo}@${width}${dark ? ' dark' : ''}`;
      const r = await runPage(browser, `${base}?repo=${repo}`, width, dark);
      check(!r.failure, `${name}: driver finished (${r.failure})`);
      check(r.errors?.length === 0, `${name}: console errors 0 (${r.errors?.slice(0, 3)})`);
      const space = dark ? tokens.dark : tokens.light;
      for (const [part, lang, theme] of [['koDay', 'ko', 'paper'], ['koNight', 'ko', 'night'], ['enNight', 'en', 'night'], ['enDay', 'en', 'paper']] as const) {
        const m = r[part] ?? {};
        const where = `${name} ${part}`;
        const c = screenCopy[lang];
        check(m.page?.scrollWidth <= m.page?.clientWidth, `${where}: no horizontal scroll (${JSON.stringify(m.page)})`);
        // DF35: the gap under the comparison sentence.
        const gap = Math.round((m.rowBox?.top - m.headingBox?.bottom) * 10) / 10;
        if (part === 'koDay') gaps.push(`${name} ${gap}px`);
        check(Math.abs(gap - space['space/4']) <= 0.6, `${where}: comparison sentence ${space['space/4']}px above the row (DF35, ${gap})`);
        check(gap >= space['space/2-5'] + 1, `${where}: at least one spacing step over space/2 (${gap})`);
        // DF40: the value, inside its box, broken only between phrases.
        check(VALUE[lang].test(m.value ?? ''), `${where}: complexity value G: stations, lines (${m.value})`);
        if (repo === 'sindresorhus/ky') check(m.value === nodeCard(repo, lang)[3].value, `${where}: complexity value as Node reads it (${m.value})`);
        const lines: string[] = (m.valueLines?.lines ?? []).map((l: string) => l.trim());
        // Each line is whole units: the G with its colon, a count with its noun (and its comma).
        const units = scoreUnits(String(m.value ?? ''));
        const joins = units.flatMap((_, i) => units.map((__, j) => units.slice(i, j + 1).join(' '))).filter(Boolean);
        check(lines.length >= 1 && lines.join(' ') === m.value && lines.every((l) => joins.includes(l)), `${where}: value breaks only between its units (${lines.map((l) => `「${l}」`).join(' / ')})`);
        check(m.valueLines && m.valueLines.textRight <= m.valueLines.boxRight + 0.5, `${where}: value text inside its box (${m.valueLines?.textRight} / ${m.valueLines?.boxRight})`);
        check(m.valueScroll && m.valueScroll.scrollWidth <= m.valueScroll.clientWidth, `${where}: value does not scroll (${JSON.stringify(m.valueScroll)})`);
        check((m.phrases ?? []).every((p: any) => p.box.right <= m.itemBox.right + 0.5), `${where}: every phrase inside the card`);
        // DF42: the city picture is the comparison row's day drawing on the picture tile, in both map themes.
        const city = m.city ?? {};
        const dayColours = city.id ? [...new Set([...cityArt(city.id, 'paper').matchAll(/(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].map((x) => x[1]))].sort() : [];
        check(city.tile === identity.tile, `${where}: city picture on the picture tile (DF42, ${city.tile})`);
        check(dayColours.length > 0 && JSON.stringify([...(city.artColours ?? [])].sort()) === JSON.stringify(dayColours), `${where}: city picture draws cityArt(${city.id}, paper) colours (DF42, ${city.artColours} / ${dayColours})`);
        check(city.svgCount === 1, `${where}: city picture is one svg element (DF42, ${city.svgCount})`);
        if (part === 'koNight') check(JSON.stringify(city.colours) === JSON.stringify(r.koDay?.city?.colours), `${where}: the city picture is the same in both themes`);
        // DF43: one picture box for the four cards, rounded by radius/xs.
        const pics: { slot: string; box: { width: number; height: number } | null; radius: string[] | null }[] = m.pictures ?? [];
        const first = pics[0]?.box;
        check(pics.length === 4 && pics.every((p) => p.box && first && Math.abs(p.box.width - first.width) <= 0.5 && Math.abs(p.box.height - first.height) <= 0.5), `${where}: four picture boxes equal (DF43, ${pics.map((p) => `${p.slot} ${p.box?.width}x${p.box?.height}`).join(', ')})`);
        check(first && first.width > 0 && Math.abs(first.width / first.height - 4 / 3) < 0.02, `${where}: picture box 4:3 (DF43, ${first?.width}x${first?.height})`);
        check(pics.every((p) => p.radius?.every((x) => x === `${space['radius/xs']}px`)), `${where}: picture corners ${space['radius/xs']}px (DF43, ${pics.map((p) => `${p.slot} ${p.radius}`).join(', ')})`);
        if (part === 'koDay') boxes.push(`${name} ${first?.width}x${first?.height} r ${pics[0]?.radius?.[0]}`);
        // DF37: water in the comparison row in the theme's water colour, when a city of the row has water.
        const map = tokens.palette.map[theme];
        const rowCities: CityId[] = m.rowCities ?? [];
        const watery = rowCities.filter((id) => CITY_SKETCHES[id]?.water.length);
        check(rowCities.length === 4, `${where}: four cities in the row (${rowCities})`);
        if (watery.length) check((m.rowColours ?? []).includes(map.water), `${where}: ${watery} draw water in ${map.water} (${m.rowColours})`);
        // DF41: map background and the theme buttons.
        check(m.mapBg === map.bg, `${where}: map background ${map.bg} (${m.mapBg})`);
        const [paper, night] = [m.paper, m.night];
        check(paper && night && Math.abs(paper.box.width - night.box.width) < 0.5, `${where}: sun and moon buttons equally wide (${paper?.box.width}, ${night?.box.width})`);
        check(paper?.box.width >= 63.5 && paper?.box.height <= 44.5, `${where}: theme buttons keep the 64px segment box (${paper?.box.width} x ${paper?.box.height})`);
        check(paper?.label === c.controls.themes.paper && paper?.title === c.controls.themes.paper && night?.label === c.controls.themes.night && night?.title === c.controls.themes.night, `${where}: tooltip and accessible name ${c.controls.themes.paper} / ${c.controls.themes.night} (${paper?.label}, ${paper?.title}, ${night?.label}, ${night?.title})`);
        check(paper?.text === '' && night?.text === '', `${where}: the buttons show the icon alone (${paper?.text}, ${night?.text})`);
        check(/sun/.test(paper?.icon?.mask ?? '') && /moon/.test(night?.icon?.mask ?? ''), `${where}: sun and moon icons (${paper?.icon?.mask}, ${night?.icon?.mask})`);
        check([paper, night].every((b) => b?.icon?.box.width === 18 && b?.icon?.box.height === 18), `${where}: both icons 18 x 18 (${paper?.icon?.box.width}, ${night?.icon?.box.width})`);
        for (const [key, b] of [['paper', paper], ['night', night]] as const) {
          check(b?.icon?.bg === b?.color, `${where}: ${key} icon in the button's text colour (${b?.icon?.bg} / ${b?.color})`);
          const ratio = b?.icon ? contrast(b.icon.bg, b.background) : 0;
          if (part === 'koDay') console.log(`${name} ${key} icon ${b?.icon?.bg} on ${b?.background}: ${ratio.toFixed(2)}:1, button ${b?.box.width}px`);
          check(ratio >= 3, `${where}: ${key} icon at 3:1 or more on its button (${ratio.toFixed(2)})`);
        }
      }
      console.log(`${name}: value ko 「${r.koDay?.value}」 lines ${JSON.stringify(r.koDay?.valueLines?.lines)}, en 「${r.enDay?.value}」 lines ${JSON.stringify(r.enDay?.valueLines?.lines)}, row ${r.koDay?.rowCities}, city ${r.koDay?.city?.id}`);
    }
    console.log(`df35-41.slow DF35 gaps: ${gaps.join(', ')}`);
    console.log(`df35-41.slow DF43 picture boxes: ${boxes.join(', ')}`);
    console.log(`df35-41.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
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
