/**
 * Slow test: DF1 (empty notice slot), DF2 (zoom on the screen map) and DF10 (minimum widths) on the real SC2 screen in
 * headless Chrome. Not collected by the fast suite (`tests/**\/*.test.ts`).
 *
 * Run: npx vite-node tests/browser/zoom.slow.ts
 * Screenshots: SHOTS=<folder> npx vite-node tests/browser/zoom.slow.ts  (SC2 at 1440 and 360 in ko and en, one zoomed)
 * Browser: CHROME_PATH, else Chrome or Edge at the usual location. Random port, never 5173 or 4173.
 *
 * The app page (index.html) builds `?repo=honojs/hono` with the fake GitHub of s18-fake.ts. Node drives it over the
 * DevTools protocol, so the wheel, the mouse and the keyboard are real input events (a script-made wheel event never
 * scrolls a page); touches are pointer events dispatched in the page, as in s18-driver.ts. Checks:
 *  - DF1: with no notice the slot has no box in the flow and adds no gap (the header row starts at the column's
 *    padding); a notice pushes the header row down by its height plus the gap.
 *  - DF2: + and − change the viewBox around the middle and 맞춤 restores the map's own; Ctrl and ⌘ with the wheel zoom
 *    around the pointer and keep the page still; a plain wheel scrolls the page and leaves the viewBox; a mouse drag
 *    pans only when zoomed; two touches pinch around their midpoint; hover still highlights, a tap still latches, a
 *    drag past the 10px slop or a pinch does not; keyboard focus reaches the buttons with a visible outline; the
 *    download dialog's images (the strings the downloads save) do not change; a theme change keeps the zoom, a preset
 *    change and a new repository start fitted; the buttons sit outside the `role="img"` box.
 *  - DF13: the map head is Korean on a Korean screen (노선, Korean stats, the English slogan) and English on an English
 *    one, on the same layout, and the language switch keeps the zoom both ways.
 *  - DF10: segment choices min-width 64px with centred text, text buttons 80px, icon buttons 44px; at 1440 and 360,
 *    ko and en, no horizontal scroll and no button text wrapping or spilling out of its box.
 *  - DF20: at 1440 the map box is the window height less what stands above it (the top bar, a notice if any, the
 *    header row, the paddings) and the card's bottom edge, at least 480px: the card ends at the window's bottom, the
 *    zoom buttons are on the first screen and the identity cards start below it; once the header row sticks the whole
 *    card is still in view. At 360 the map spans the box's full width (the box takes the map's proportions, at least
 *    260px). The station label size on screen (12 units times the fitted scale) is printed.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer as netServer } from 'node:net';
import { createServer, type Plugin } from 'vite';

/** Ports other dev servers hold: Vite's dev and preview defaults. Never used here. */
const RESERVED = [5173, 4173];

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

/** A free port picked by the OS, never a reserved one. Vite reads port 0 as 5173, so port 0 is not passed to it. */
async function freePort(): Promise<number> {
  for (;;) {
    const port = await osPort();
    if (!RESERVED.includes(port)) return port;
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

const harness: Plugin = {
  name: 'zoom-harness',
  transformIndexHtml(html) {
    return html.replace('<script type="module" src="/src/ui/main.ts"></script>', '<script type="module" src="/tests/browser/s18-fake.ts"></script>\n    <script type="module" src="/src/ui/main.ts"></script>');
  },
};

/** Helpers defined in the page once per load: the map's scale and points, line points, touches, layout readings. */
const PAGE_HELPERS = String.raw`
window.__z = (() => {
  const $ = (s) => document.querySelector(s);
  const svg = () => $('.map-area svg');
  const own = () => { const s = svg(); return { w: Number(s.getAttribute('width')), h: Number(s.getAttribute('height')) }; };
  const scale = () => {
    const s = svg(); const r = s.getBoundingClientRect(); const vb = s.viewBox.baseVal; const o = own();
    return Math.min(r.width / vb.width, r.height / vb.height) / Math.min(r.width / o.w, r.height / o.h);
  };
  const toMap = (x, y) => { const s = svg(); const p = s.createSVGPoint(); p.x = x; p.y = y; const m = p.matrixTransform(s.getScreenCTM().inverse()); return { x: m.x, y: m.y }; };
  const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  /** A visible point on a line: inside the map box, off the zoom buttons, and the element there names a line. */
  const linePoint = () => {
    const s = svg(); const box = s.getBoundingClientRect(); const bar = $('.map-zoom').getBoundingClientRect();
    for (const path of s.querySelectorAll('path.hit')) {
      const len = path.getTotalLength(); const m = path.getScreenCTM();
      for (let i = 1; i < 20; i++) {
        const q = path.getPointAtLength((len * i) / 20).matrixTransform(m);
        if (q.x < box.left + 30 || q.x > box.right - 30 || q.y < box.top + 30 || q.y > box.bottom - 30) continue;
        if (q.x > bar.left - 20 && q.y > bar.top - 20) continue;
        const el = document.elementFromPoint(q.x, q.y);
        if (el && s.contains(el) && el.closest('[data-line], [data-lines]')) return { x: q.x, y: q.y };
      }
    }
    return null;
  };
  const touch = (type, id, x, y) => {
    const target = document.elementFromPoint(x, y) || svg();
    target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 1 }));
  };
  const focusing = () => svg().classList.contains('focusing');
  return { $, svg, own, scale, toMap, rect, linePoint, touch, focusing };
})();
true`;

type Cdp = {
  send: (method: string, params?: object) => Promise<any>;
  ev: <T = any>(expr: string) => Promise<T>;
  close: () => void;
};

async function connect(browser: string): Promise<{ cdp: Cdp; kill: () => void }> {
  const profile = mkdtempSync(join(tmpdir(), 'metrository-zoom-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--lang=ko-KR', 'about:blank'];
  const child = spawn(browser, args, { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  const t0 = Date.now();
  while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
    if (Date.now() - t0 > 20000) throw new Error('zoom.slow: no DevTools port');
    await new Promise((r) => setTimeout(r, 100));
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const ws = new WebSocket(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let id = 0;
  const pending = new Map<number, (v: any) => void>();
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.id && pending.has(msg.id)) pending.get(msg.id)!(msg);
  };
  const send = (method: string, params: object = {}) =>
    new Promise<any>((done, fail) => {
      pending.set(++id, (msg) => (msg.error ? fail(new Error(`${method}: ${msg.error.message}`)) : done(msg.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ev = async <T,>(expr: string): Promise<T> => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} in ${expr.slice(0, 120)}`);
    return r.result.value as T;
  };
  return { cdp: { send, ev, close: () => ws.close() }, kill: () => child.kill() };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<number> {
  const browser = CANDIDATES.find((p) => existsSync(p));
  if (!browser) {
    console.error('zoom.slow: no Chrome or Edge found; set CHROME_PATH');
    return 2;
  }
  const shots = process.env.SHOTS ? resolve(process.env.SHOTS) : null;
  if (shots) mkdirSync(shots, { recursive: true });
  const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { port: await freePort(), strictPort: true, host: '127.0.0.1' }, plugins: [harness] });
  await server.listen();
  const failures: string[] = [];
  let asserts = 0;
  const check = (cond: unknown, what: string) => {
    asserts++;
    if (!cond) failures.push(what);
  };
  const { cdp, kill } = await connect(browser);
  const { send, ev } = cdp;
  try {
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no server address');
    if (RESERVED.includes(addr.port)) throw new Error('zoom.slow: refused a reserved port');
    const base = `http://127.0.0.1:${addr.port}/`;

    const until = async (expr: string, what: string, ms = 30000) => {
      const t0 = Date.now();
      for (;;) {
        if (await ev<boolean>(`!!(${expr})`)) return;
        if (Date.now() - t0 > ms) throw new Error(`zoom.slow: timed out waiting for ${what}`);
        await wait(50);
      }
    };
    const open = async (width: number, locale: 'ko' | 'en', repo = 'honojs/hono') => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 1024 });
      await send('Page.navigate', { url: `${base}?repo=${repo}` });
      await wait(300);
      await until(`document.querySelector('.map-area svg') && !document.querySelector('.notice .progress')`, `${repo} map at ${width}`);
      await ev(PAGE_HELPERS);
      if (locale === 'en') {
        await ev(`document.querySelector('[data-key="locale-en"]').click(), true`);
        await until(`document.documentElement.lang === 'en'`, 'English screen');
      }
      await ev(`window.scrollTo(0, 0), true`);
      await wait(200);
    };
    const mouse = (type: string, x: number, y: number, extra: object = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
    const click = async (key: string) => {
      const r = await ev<{ x: number; y: number }>(`(() => { const r = document.querySelector('[data-key="${key}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await mouse('mousePressed', r.x, r.y, { button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mouseReleased', r.x, r.y, { button: 'left', buttons: 0, clickCount: 1 });
      await wait(60);
    };
    const away = () => mouse('mouseMoved', 2, 2);
    const viewBox = () => ev<string>(`__z.svg().getAttribute('viewBox')`);
    /** Scale over the fitted map and the centre of the view in map units. */
    const zoomNow = () => ev<{ s: number; cx: number; cy: number }>(`(() => { const vb = __z.svg().viewBox.baseVal; return { s: __z.scale(), cx: vb.x + vb.width / 2, cy: vb.y + vb.height / 2 }; })()`);
    const scale = () => ev<number>(`__z.scale()`);
    const shot = async (name: string) => {
      if (!shots) return;
      // The whole page at the run's width: beyond the viewport there is no scrollbar, so the page is as wide as the window.
      const m = await send('Page.getLayoutMetrics');
      const size = m.cssContentSize ?? m.contentSize;
      const width = await ev<number>(`innerWidth`);
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: size.height, scale: 1 } });
      writeFileSync(join(shots, `${name}.png`), Buffer.from(r.data, 'base64'));
    };

    /** DF10 at the current width and screen language; `where` names the run. */
    const widths = async (where: string, sheet: boolean) => {
      if (sheet) {
        await ev(`document.querySelector('[data-key="controls-open"]').click(), true`);
        await until(`document.querySelector('.panel.sheet-open')`, 'settings sheet');
      }
      const r = await ev<any>(`(() => {
        const cs = (el) => getComputedStyle(el);
        const seg = [...document.querySelectorAll('.segment button')].map((b) => ({ key: b.dataset.key, min: cs(b).minWidth, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height, align: cs(b).textAlign, spill: b.scrollWidth > b.clientWidth + 1 }));
        const btns = [...document.querySelectorAll('.btn')].filter((b) => b.getClientRects().length).map((b) => ({ key: b.dataset.key || b.className, icon: b.classList.contains('btn-icon'), min: cs(b).minWidth, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height, spill: b.scrollWidth > b.clientWidth + 1, inHead: !!b.closest('.map-actions') }));
        return { seg, btns, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
      })()`);
      check(r.scrollWidth <= r.clientWidth, `${where}: no horizontal scroll (${r.scrollWidth} > ${r.clientWidth})`);
      const segKeys = r.seg.map((s: any) => s.key);
      check(['locale-ko', 'locale-en', 'preset-simple', 'theme-paper', 'aspect-square'].every((k) => segKeys.includes(k)), `${where}: segments of the screen language, preset, theme and aspect are on screen (${segKeys})`);
      for (const s of r.seg) {
        check(s.min === '64px' && s.w >= 63.5, `${where}: segment ${s.key} at least 64px (min ${s.min}, width ${s.w})`);
        check(s.align === 'center', `${where}: segment ${s.key} text centred (${s.align})`);
        check(s.h <= 44.5 && !s.spill, `${where}: segment ${s.key} on one line inside its box (height ${s.h})`);
      }
      for (const b of r.btns) {
        const min = b.icon ? '44px' : '80px';
        check(b.min === min && b.w >= parseFloat(min) - 0.5, `${where}: ${b.icon ? 'icon' : 'text'} button ${b.key} min-width ${min} (min ${b.min}, width ${b.w})`);
        check(b.h <= 46.5 && !b.spill, `${where}: button ${b.key} on one line inside its box (height ${b.h}, spill ${b.spill})`);
      }
      check(r.btns.filter((b: any) => b.icon).length === 2, `${where}: two icon buttons (+ and −)`);
      if (sheet) {
        await ev(`document.querySelector('[data-key="controls-close"]').click(), true`);
        await until(`!document.querySelector('.panel.sheet-open')`, 'sheet closed');
      }
    };

    /** DF1 at the current width: the empty slot has no box in the flow and adds no gap. */
    const emptySlot = async (where: string) => {
      const r = await ev<any>(`(() => {
        const side = document.querySelector('.map-side'); const n = side.querySelector(':scope > .notice'); const head = side.querySelector('.map-head');
        const cs = getComputedStyle(side); const nr = n.getBoundingClientRect();
        return { empty: n.classList.contains('notice-empty'), role: n.getAttribute('role'), position: getComputedStyle(n).position, w: nr.width, h: nr.height,
          headOffset: head.getBoundingClientRect().top - side.getBoundingClientRect().top, padTop: parseFloat(cs.paddingTop) };
      })()`);
      check(r.empty && r.role === 'status', `${where}: empty notice slot stays in the page as a status region (${r.empty}, ${r.role})`);
      check(r.position === 'absolute' && r.w <= 1 && r.h <= 1, `${where}: empty notice slot out of the flow, no box (${r.position}, ${r.w}x${r.h})`);
      check(Math.abs(r.headOffset - r.padTop) < 0.5, `${where}: header row right at the column padding, no slot and no gap (${r.headOffset} vs ${r.padTop})`);
      return r;
    };

    /** DF1 at the current width: a notice takes its own height in the flow and pushes the header row down by it and the gap. */
    const shownSlot = async (where: string) => {
      const r = await ev<any>(`(() => {
        const side = document.querySelector('.map-side'); const n = side.querySelector(':scope > .notice'); const head = side.querySelector('.map-head');
        const cs = getComputedStyle(side);
        return { empty: n.classList.contains('notice-empty'), h: n.getBoundingClientRect().height, position: getComputedStyle(n).position,
          headOffset: head.getBoundingClientRect().top - side.getBoundingClientRect().top, padTop: parseFloat(cs.paddingTop), gap: parseFloat(cs.rowGap) };
      })()`);
      check(!r.empty && r.position === 'static' && r.h > 20, `${where}: a notice takes its own height in the flow (${r.position}, ${r.h})`);
      check(Math.abs(r.headOffset - (r.padTop + r.h + r.gap)) < 0.5, `${where}: the header row moves down by the notice height plus the gap (${r.headOffset} = ${r.padTop} + ${r.h} + ${r.gap})`);
    };

    /** DF20 at the current width: the map box's height, and where the card and the identity cards fall. */
    const mapBox = async (where: string, notice: boolean) => {
      const read = () =>
        ev<any>(`(() => {
          const q = (s) => document.querySelector(s).getBoundingClientRect(); const area = q('.map-area'); const card = q('.map-card'); const head = q('.map-head');
          const svg = document.querySelector('.map-area svg'); const b = svg.getBoundingClientRect(); const w = Number(svg.getAttribute('width')), h = Number(svg.getAttribute('height'));
          const k = Math.min(b.width / w, b.height / h);
          return { h: area.height, top: area.top, cardBottom: card.bottom, zoomBottom: q('.map-zoom').bottom, idsTop: q('.identity').top, headTop: head.top, headBottom: head.bottom, headH: head.height, barH: q('.topbar').height,
            boxW: b.width, drawnW: k * w, label: 12 * k, inner: innerHeight, wide: innerWidth >= 1024 };
        })()`);
      const r = await read();
      console.log(`DF20 ${where}: map box ${r.h.toFixed(1)}px high, station labels ${r.label.toFixed(2)}px`);
      if (r.wide) {
        check(r.h >= 479.5, `${where}: DF20 map box at least 480px (${r.h})`);
        check(Math.abs(r.cardBottom - r.inner) < 1, `${where}: DF20 the map card ends at the window bottom (${r.cardBottom} vs ${r.inner})`);
        check(r.zoomBottom <= r.inner, `${where}: DF20 the zoom buttons are on the first screen (${r.zoomBottom})`);
        check(r.idsTop >= r.inner, `${where}: DF20 the identity cards start below the first screen (${r.idsTop})`);
        if (notice) {
          // Scroll until the header row sticks under the top bar: the whole card is then in view.
          await ev(`window.scrollTo(0, scrollY + ${r.headTop - r.barH}), true`);
          await wait(150);
          const s = await read();
          check(Math.abs(s.headTop - s.barH) < 1 && s.cardBottom <= s.inner + 0.5, `${where}: DF20 with the header row stuck the whole map card is in view (${s.headTop}, ${s.cardBottom} vs ${s.inner})`);
          await ev(`window.scrollTo(0, 0), true`);
          await wait(150);
        }
      } else {
        check(r.h >= 259.5, `${where}: DF20 map box at least 260px (${r.h})`);
        const cap = r.inner - r.barH - r.headH;
        check(Math.abs(r.drawnW - r.boxW) < 1 || r.h >= cap - 60, `${where}: DF20 the map spans the box's full width (${r.drawnW} of ${r.boxW})`);
      }
    };

    // ---- 1440, Korean: DF1, DF2, DF10. hono carries the automatic compression notice; ky has none. ----
    await open(1440, 'ko', 'sindresorhus/ky');
    await emptySlot('1440 ko ky');
    await mapBox('1440 ko ky', false);
    await shot('sc2-1440-ko-ky-no-notice');
    await open(1440, 'ko');
    await shownSlot('1440 ko hono');
    await mapBox('1440 ko hono', true);
    await shot('sc2-1440-ko');
    await widths('1440 ko', false);

    // DF2 buttons: outside the role=img box, names and the group.
    const bar = await ev<any>(`(() => {
      const g = document.querySelector('.map-zoom'); const b = (k) => document.querySelector('[data-key="' + k + '"]');
      return { group: g && g.getAttribute('role'), label: g && g.getAttribute('aria-label'), inImg: !!g.closest('[role="img"]'),
        names: [b('zoom-in').getAttribute('aria-label'), b('zoom-out').getAttribute('aria-label'), b('zoom-fit').textContent],
        own: __z.svg().getAttribute('viewBox'), size: __z.own(), disabled: ['zoom-in', 'zoom-out', 'zoom-fit'].map((k) => b(k).getAttribute('aria-disabled')),
        faces: ['zoom-in', 'zoom-out', 'zoom-fit'].map((k) => { const cs = getComputedStyle(b(k)); return { opacity: cs.opacity, bg: cs.backgroundColor, color: cs.color }; }) };
    })()`);
    check(bar.group === 'group' && bar.label === '노선도 확대와 축소' && !bar.inImg, `buttons in a named group outside the role=img box (${JSON.stringify(bar)})`);
    check(JSON.stringify(bar.names) === JSON.stringify(['확대', '축소', '맞춤']), `button names 확대, 축소, 맞춤 (${bar.names})`);
    check(bar.own === `0 0 ${bar.size.w} ${bar.size.h}`, `fitted map shows its own viewBox (${bar.own})`);
    check(JSON.stringify(bar.disabled) === JSON.stringify([null, 'true', 'true']), `at the fitted size − and 맞춤 say aria-disabled (${bar.disabled})`);
    // Over the map a see-through button would show the lines through it: a button at its end keeps its face and dims its content.
    check(bar.faces.every((f: any) => f.opacity === '1' && f.bg === bar.faces[0].bg && !/rgba\(.*, 0(\.\d+)?\)$/.test(f.bg)) && bar.faces[2].color !== bar.faces[0].color,
      `buttons at their end stay opaque and dim their content (${JSON.stringify(bar.faces)})`);
    const own = bar.own as string;

    // Downloads before any zoom: the dialog preview is the string the downloads save (view.ts ViewEnv.art).
    const previews = async () => {
      await ev(`document.querySelector('[data-key="download"]').click(), true`);
      await until(`document.querySelector('.dialog .preview svg')`, 'dialog');
      const poster = await ev<string>(`document.querySelector('.dialog .preview svg').outerHTML`);
      await ev(`document.querySelector('[data-key="poster"]').click(), true`);
      await until(`document.querySelector('.dialog .preview-map svg')`, 'map-only preview');
      const map = await ev<string>(`document.querySelector('.dialog .preview svg').outerHTML`);
      await ev(`document.querySelector('[data-key="poster"]').click(), true`);
      await ev(`document.querySelector('[data-key="dialog-close"]').click(), true`);
      await until(`!document.querySelector('.dialog')`, 'dialog closed');
      return { poster, map };
    };
    const before = await previews();

    // + twice, − once, 맞춤: the centre stays, the scale steps by 1.5.
    await click('zoom-in');
    const s1 = await scale();
    const c1 = await ev<any>(`(() => { const vb = __z.svg().viewBox.baseVal; return { x: vb.x + vb.width / 2, y: vb.y + vb.height / 2 }; })()`);
    check(Math.abs(s1 - 1.5) < 0.01 && (await viewBox()) !== own, `+ zooms 1.5 times by the viewBox (scale ${s1})`);
    check(Math.abs(c1.x - bar.size.w / 2) < 1 && Math.abs(c1.y - bar.size.h / 2) < 1, `+ zooms around the middle (${JSON.stringify(c1)})`);
    check((await ev(`document.querySelector('[data-key="zoom-out"]').getAttribute('aria-disabled')`)) === null, '− no longer disabled once zoomed');
    check((await ev(`getComputedStyle(__z.svg()).touchAction`)) === 'none', 'zoomed map takes one-finger drags (touch-action none)');
    await click('zoom-in');
    check(Math.abs((await scale()) - 2.25) < 0.01, `+ again: 2.25 times (${await scale()})`);
    await click('zoom-out');
    check(Math.abs((await scale()) - 1.5) < 0.01, `− : back to 1.5 times (${await scale()})`);
    await click('zoom-fit');
    check((await viewBox()) === own && Math.abs((await scale()) - 1) < 0.001, `맞춤 restores the map's own viewBox (${await viewBox()})`);
    check((await ev(`getComputedStyle(__z.svg()).touchAction`)) === 'pan-x pan-y', 'fitted map leaves one-finger drags to the page (pan-x pan-y)');
    for (let i = 0; i < 8; i++) await click('zoom-in');
    check(Math.abs((await scale()) - 8) < 0.01 && (await ev(`document.querySelector('[data-key="zoom-in"]').getAttribute('aria-disabled')`)) === 'true', `+ stops at 8 times and says so (${await scale()})`);
    await click('zoom-fit');

    // Ctrl + wheel and ⌘ + wheel around the pointer; the page does not move.
    const box = await ev<any>(`__z.rect(__z.svg())`);
    // A point just off the middle of the fitted map. Two notches of 500px zoom e^2 (about 7.4) times, far enough that
    // the view's edges are free on both axes, so the map's edges cannot stop it (clampZoom).
    const mapRect = await ev<any>(`(() => { const s = __z.svg(); const m = s.getScreenCTM(); const o = __z.own(); const a = new DOMPoint(0, 0).matrixTransform(m); const b = new DOMPoint(o.w, o.h).matrixTransform(m); return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y }; })()`);
    // Whole pixels: real mouse events carry whole client coordinates.
    const P = { x: Math.round(mapRect.left + mapRect.width * 0.55), y: Math.round(mapRect.top + mapRect.height * 0.55) };
    const scrollBefore = await ev<number>(`scrollY`);
    const under = await ev<any>(`__z.toMap(${P.x}, ${P.y})`);
    await mouse('mouseWheel', P.x, P.y, { deltaX: 0, deltaY: -500, modifiers: 2 });
    await mouse('mouseWheel', P.x, P.y, { deltaX: 0, deltaY: -500, modifiers: 2 });
    await wait(150);
    const sCtrl = await scale();
    const underAfter = await ev<any>(`__z.toMap(${P.x}, ${P.y})`);
    check(Math.abs(sCtrl - Math.exp(2)) < 0.05, `Ctrl + wheel zooms in, e times per 500px (scale ${sCtrl})`);
    check(Math.hypot(under.x - underAfter.x, under.y - underAfter.y) < 0.5, `Ctrl + wheel keeps the map point under the pointer (${JSON.stringify(under)} -> ${JSON.stringify(underAfter)})`);
    check((await ev<number>(`scrollY`)) === scrollBefore, 'Ctrl + wheel does not scroll the page');
    await mouse('mouseWheel', P.x, P.y, { deltaX: 0, deltaY: 100, modifiers: 4 });
    await wait(150);
    const sMeta = await scale();
    check(sMeta < sCtrl - 0.1, `⌘ + wheel zooms out (${sCtrl} -> ${sMeta})`);
    const underMeta = await ev<any>(`__z.toMap(${P.x}, ${P.y})`);
    check(Math.hypot(under.x - underMeta.x, under.y - underMeta.y) < 0.5, `⌘ + wheel keeps the map point under the pointer (${JSON.stringify(underMeta)})`);

    // A plain wheel scrolls the page and leaves the viewBox alone.
    const vbBeforeWheel = await viewBox();
    await mouse('mouseWheel', P.x, P.y, { deltaX: 0, deltaY: 240 });
    const t0 = Date.now();
    while ((await ev<number>(`scrollY`)) === scrollBefore && Date.now() - t0 < 3000) await wait(50);
    check((await ev<number>(`scrollY`)) > scrollBefore, `a plain wheel scrolls the page (${await ev(`scrollY`)})`);
    check((await viewBox()) === vbBeforeWheel, 'a plain wheel leaves the viewBox');
    await ev(`window.scrollTo(0, 0), true`);
    await wait(200);

    // A mouse drag pans the zoomed map (the map follows the pointer) and leaves the scale.
    await click('zoom-fit');
    for (let i = 0; i < 6; i++) await click('zoom-in');
    const C = { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
    const sDrag = await scale();
    const mapUnder = await ev<any>(`__z.toMap(${C.x}, ${C.y})`);
    await mouse('mousePressed', C.x, C.y, { button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', C.x - 12 * i, C.y - 8 * i, { button: 'left', buttons: 1 });
    await mouse('mouseReleased', C.x - 60, C.y - 40, { button: 'left', buttons: 0, clickCount: 1 });
    const moved = await ev<any>(`__z.toMap(${C.x - 60}, ${C.y - 40})`);
    check(Math.abs((await scale()) - sDrag) < 0.001, 'a mouse drag does not change the scale');
    check(Math.hypot(moved.x - mapUnder.x, moved.y - mapUnder.y) < 1, `a mouse drag pans: the map point follows the pointer (${JSON.stringify(mapUnder)} -> ${JSON.stringify(moved)})`);
    // At the fitted size a mouse drag does nothing to the map.
    await click('zoom-fit');
    await mouse('mousePressed', C.x, C.y, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseMoved', C.x - 60, C.y - 40, { button: 'left', buttons: 1 });
    await mouse('mouseReleased', C.x - 60, C.y - 40, { button: 'left', buttons: 0, clickCount: 1 });
    check((await viewBox()) === own, 'a mouse drag at the fitted size leaves the map');

    // Hover still highlights, fitted and zoomed.
    await away();
    const lp = await ev<any>(`__z.linePoint()`);
    check(!!lp, 'found a visible point on a line');
    if (lp) {
      await mouse('mouseMoved', lp.x, lp.y);
      await wait(60);
      check(await ev(`__z.focusing()`), 'hovering a line highlights it (fitted)');
      await away();
      await wait(60);
      check(!(await ev(`__z.focusing()`)), 'leaving the map ends the hover highlight');
    }
    await click('zoom-in');
    const lz = await ev<any>(`__z.linePoint()`);
    if (lz) {
      await mouse('mouseMoved', lz.x, lz.y);
      await wait(60);
      check(await ev(`__z.focusing()`), 'hovering a line highlights it (zoomed)');
    } else check(false, 'found a visible point on a line when zoomed');
    await away();
    await click('zoom-fit');

    // Touch: a tap still latches; a drag past the slop, a zoomed one-finger pan and a pinch do not.
    const tp = await ev<any>(`__z.linePoint()`);
    await ev(`(() => { const p = ${JSON.stringify(tp)}; __z.touch('pointerdown', 1, p.x, p.y); __z.touch('pointerup', 1, p.x + 4, p.y + 3); return true; })()`);
    check(await ev(`__z.focusing()`), 'a touch tap on a line latches the highlight (the measurer sees a latch)');
    await ev(`(() => { __z.touch('pointerdown', 1, 4, 4); __z.touch('pointerup', 1, 4, 4); return true; })()`);
    check(!(await ev(`__z.focusing()`)), 'a touch outside the map clears the latch');
    await ev(`(() => { const p = ${JSON.stringify(tp)}; __z.touch('pointerdown', 1, p.x, p.y); __z.touch('pointermove', 1, p.x + 24, p.y + 18); __z.touch('pointerup', 1, p.x + 24, p.y + 18); return true; })()`);
    check(!(await ev(`__z.focusing()`)), 'a fitted touch drag past the 10px slop does not latch');
    check((await viewBox()) === own, 'a fitted one-finger drag leaves the map (the page scrolls)');
    // Pinch: two touches 80px apart spread to 240px around the middle; the primary finger lies on a line.
    const pinch = await ev<any>(`(() => {
      const r = __z.svg().getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const before = __z.toMap(cx, cy);
      __z.touch('pointerdown', 1, cx - 40, cy); __z.touch('pointerdown', 2, cx + 40, cy);
      __z.touch('pointermove', 2, cx + 120, cy); __z.touch('pointermove', 1, cx - 120, cy);
      const s = __z.scale(); const after = __z.toMap(cx, cy);
      __z.touch('pointerup', 2, cx + 120, cy); __z.touch('pointerup', 1, cx - 120, cy);
      return { s, drift: Math.hypot(after.x - before.x, after.y - before.y) };
    })()`);
    check(Math.abs(pinch.s - 3) < 0.01, `two touches 80 -> 240px zoom 3 times (${pinch.s})`);
    check(pinch.drift < 0.5, `the pinch keeps the map point under the midpoint (${pinch.drift})`);
    // Zoomed: one finger from a line pans past the slop, without a latch.
    const tz = (await ev<any>(`__z.linePoint()`)) ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const vbPan = await viewBox();
    await ev(`(() => { const p = ${JSON.stringify(tz)}; __z.touch('pointerdown', 1, p.x, p.y); __z.touch('pointermove', 1, p.x - 30, p.y - 20); __z.touch('pointerup', 1, p.x - 30, p.y - 20); return true; })()`);
    check((await viewBox()) !== vbPan, 'one finger pans the zoomed map');
    check(!(await ev(`__z.focusing()`)), 'a zoomed one-finger pan past the slop does not latch');
    // A pinch whose primary finger stays on a line: lifting both is not a tap.
    await ev(`(() => { const p = ${JSON.stringify(tz)}; __z.touch('pointerdown', 1, p.x, p.y); __z.touch('pointerdown', 2, p.x + 60, p.y + 10); __z.touch('pointermove', 2, p.x + 140, p.y + 10); __z.touch('pointerup', 2, p.x + 140, p.y + 10); __z.touch('pointerup', 1, p.x, p.y); return true; })()`);
    check(!(await ev(`__z.focusing()`)), 'a pinch with the first finger kept still does not latch');

    // Keyboard: Tab from 내려받기 reaches + with a visible outline; Enter zooms; focus stays.
    await click('zoom-fit');
    await ev(`document.querySelector('[data-key="download"]').focus(), true`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const kb = await ev<any>(`(() => { const a = document.activeElement; return { key: a && a.dataset.key, visible: a && a.matches(':focus-visible'), outline: a && getComputedStyle(a).outlineStyle }; })()`);
    check(kb.key === 'zoom-in' && kb.visible && kb.outline === 'solid', `Tab reaches + with a visible outline (${JSON.stringify(kb)})`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait(60);
    check(Math.abs((await scale()) - 1.5) < 0.01 && (await ev(`document.activeElement.dataset.key`)) === 'zoom-in', 'Enter on + zooms and keeps focus');

    // A zoomed screenshot, then the downloads: the dialog images are the same strings as before any zoom.
    await click('zoom-in');
    await click('zoom-in');
    await shot('sc2-1440-ko-zoomed');
    // The zoom is its scale and centre; the viewBox's extent follows the box, which a screenshot or a scrollbar resizes.
    await wait(200);
    const zoomed = await zoomNow();
    const same = async () => {
      const z = await zoomNow();
      return Math.abs(z.s - zoomed.s) < 0.001 && Math.abs(z.cx - zoomed.cx) < 0.05 && Math.abs(z.cy - zoomed.cy) < 0.05;
    };
    const after = await previews();
    check(after.poster === before.poster, 'the poster image is unchanged by the zoom');
    check(after.map === before.map, 'the map image is unchanged by the zoom');
    check(await same(), `opening and closing the dialog keeps the zoom (${JSON.stringify(zoomed)} -> ${JSON.stringify(await zoomNow())})`);
    // DF13: the map head follows the screen language on the same layout (the same station marks), and the zoom stays.
    const head = () =>
      ev<any>(`(() => { const s = __z.svg(); const t = (sel) => s.querySelector(sel)?.textContent; return { legend: t('.hd-legend text'), stats: t('.hd-stats'), slogan: t('.hd-slogan'),
        stations: [...s.querySelectorAll('circle.st, circle.st-x')].map((c) => c.getAttribute('cx') + ',' + c.getAttribute('cy')).join(' ') }; })()`);
    // The other language's map is a new node that takes the zoom before it is in the page, so it has no box yet: its
    // viewBox shows the kept zoom once the ResizeObserver repaints it, in the next rendering step (before that frame
    // is painted). Reading it two animation frames after the switch reads what the screen shows.
    const frame = () => ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
    const koHead = await head();
    check(koHead.legend === '노선' && /^파일 [\d,]+개, 역 [\d,]+개, 노선 [\d,]+개$/.test(koHead.stats) && koHead.slogan === 'Every repository has its own world.',
      `DF13: a Korean screen shows the Korean map head (${koHead.legend}, ${koHead.stats}, ${koHead.slogan})`);
    await ev(`document.querySelector('[data-key="locale-en"]').click(), true`);
    await until(`document.documentElement.lang === 'en'`, 'English');
    await frame();
    const enHead = await head();
    check(enHead.legend === 'Lines' && /^[\d,]+ files?, [\d,]+ stations?, [\d,]+ lines?$/.test(enHead.stats), `DF13: an English screen shows the English map head (${enHead.legend}, ${enHead.stats})`);
    check(enHead.stations === koHead.stations && enHead.stations.length > 0, 'DF13: the language switch keeps the layout (same station marks)');
    check(await same(), `switching the screen language keeps the zoom (${JSON.stringify(zoomed)} -> ${JSON.stringify(await zoomNow())})`);
    await shot('sc2-1440-en-zoomed');
    await ev(`document.querySelector('[data-key="locale-ko"]').click(), true`);
    await until(`document.documentElement.lang === 'ko'`, 'Korean');
    await frame();
    check((await head()).legend === '노선' && (await same()), `DF13: back to Korean, the Korean head and the same zoom (${JSON.stringify(zoomed)} -> ${JSON.stringify(await zoomNow())})`);

    // Reset rule: a theme change keeps the zoom on the new map; a preset change and a new repository start fitted.
    const nodeBefore = await ev(`(window.__oldMap = __z.svg(), true)`);
    await ev(`document.querySelector('[data-key="theme-night"]').click(), true`);
    await until(`document.querySelector('[data-key="theme-night"]').getAttribute('aria-pressed') === 'true' && __z.svg() !== window.__oldMap`, 'night map');
    await wait(100);
    check(nodeBefore && (await same()), `a theme change keeps the zoom on the new map (${JSON.stringify(zoomed)} -> ${JSON.stringify(await zoomNow())})`);
    await ev(`document.querySelector('[data-key="theme-paper"]').click(), true`);
    await until(`document.querySelector('[data-key="theme-paper"]').getAttribute('aria-pressed') === 'true'`, 'paper map');
    await ev(`(window.__oldMap = __z.svg(), true)`);
    await ev(`document.querySelector('[data-key="preset-normal"]').click(), true`);
    await until(`document.querySelector('[data-key="preset-normal"]').getAttribute('aria-pressed') === 'true' && __z.svg() !== window.__oldMap`, 'normal preset map');
    await wait(100);
    check(Math.abs((await scale()) - 1) < 0.001 && (await ev(`__z.svg().getAttribute('viewBox') === '0 0 ' + __z.own().w + ' ' + __z.own().h`)), 'a preset change starts the new map fitted');
    await click('zoom-in');
    await ev(`(window.__oldMap = __z.svg(), true)`);
    await ev(`document.querySelector('[data-key="load-open"]').click(), true`);
    await until(`document.querySelector('[data-key="load-repo"]')`, 'load panel');
    await ev(`(() => { const i = document.querySelector('[data-key="load-repo"]'); i.value = 'sindresorhus/ky'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-key="load-build"]').click(); return true; })()`);
    await until(`document.querySelector('.map-name') && document.querySelector('.map-name').textContent === 'sindresorhus/ky' && __z.svg() !== window.__oldMap`, 'ky map');
    await wait(150);
    check(Math.abs((await scale()) - 1) < 0.001, `a new repository starts fitted (${await scale()})`);

    // DF1: a notice pushes the header row down by its height plus the gap. A repository the fake GitHub does not know
    // fails; with the load panel closed again the error stays in the notice slot above the previous map (IA rule 「오류」).
    await ev(`document.querySelector('[data-key="load-open"]').click(), true`);
    await until(`document.querySelector('[data-key="load-repo"]')`, 'load panel');
    await ev(`(() => { const i = document.querySelector('[data-key="load-repo"]'); i.value = 'nobody/nowhere'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-key="load-build"]').click(); return true; })()`);
    await until(`document.querySelector('[data-key="load-notice"] .alert-error')`, 'load error');
    await ev(`document.querySelector('[data-key="load-open"]').click(), true`);
    await until(`document.querySelector('.map-side > .notice:not(.notice-empty) .alert-error')`, 'a notice above the map');
    await shownSlot('1440 ko ky error');

    // ---- 1440 English, 360 Korean and English: DF1, DF10, the buttons inside the width ----
    await open(1440, 'en');
    await shot('sc2-1440-en');
    await widths('1440 en', false);
    check((await ev(`document.querySelector('.map-zoom').getAttribute('aria-label')`)) === 'Map zoom', 'English group name Map zoom');
    for (const locale of ['ko', 'en'] as const) {
      await open(360, locale, 'sindresorhus/ky');
      await emptySlot(`360 ${locale} ky`);
      await mapBox(`360 ${locale} ky`, false);
      await open(360, locale);
      await shownSlot(`360 ${locale} hono`);
      await mapBox(`360 ${locale} hono`, true);
      await shot(`sc2-360-${locale}`);
      await widths(`360 ${locale}`, true);
      const inBox = await ev<any>(`(() => { const a = document.querySelector('.map-area').getBoundingClientRect(); const z = document.querySelector('.map-zoom').getBoundingClientRect(); return z.left >= a.left && z.right <= a.right && z.top >= a.top && z.bottom <= a.bottom; })()`);
      check(inBox, `360 ${locale}: zoom buttons sit inside the map box`);
    }
    const errors = await ev<string[]>(`window.__s18Errors || []`);
    check(errors.length === 0, `console errors 0 (${errors.slice(0, 3)})`);

    console.log(`zoom.slow: ${asserts - failures.length}/${asserts} assertions passed (${browser})`);
    if (shots) console.log(`zoom.slow: screenshots in ${shots}`);
    for (const f of failures) console.error(`FAIL ${f}`);
    return failures.length ? 1 : 0;
  } finally {
    cdp.close();
    kill();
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
