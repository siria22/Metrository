// Loaded after src/ui/main.ts by tests/browser/s26.slow.ts only. Drives the SC1 example maps and posts what it
// measured to /__s26_result. Mode from `?s26=`:
//  - move: 20 s of rotation (names, nodes, centres every 50 ms), mouse hover, touch taps, then the map's hover on
//    honojs/hono for the same classes (AC1-4, AC1-5, CASES A-2, A-4, A-5).
//  - reduce: the run sets prefers-reduced-motion; 8 s of centres and layer opacities (AC1-4, CASES A-3).
//  - narrow: 360px wide, the slot inside the width, the line list hidden (DF23).
//  - wide: 1840px wide, 8.5 s through the first change: the line list beside the map, and the boxes of the map slot,
//    the map drawing and the list sampled every 50 ms (DF23).
//  - place: any width, the line list and the map at rest once (DF24: the list's corner, the map centred or moved).
// narrow and place also read the type cards' note lines in Korean, then in English (DF27).
import { lineSet, type LineSet } from './lines';

type Measured = Record<string, unknown>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | null | undefined | false, ms = 30000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await wait(50);
  }
  throw new Error(`timed out after ${ms} ms`);
}
const $ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<E>(sel);
const $$ = <E extends Element = Element>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<E>(sel)];

const center = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
/** Opacity of an element times that of every ancestor up to the document. */
function opacity(el: Element | null): number {
  let o = 1;
  for (let e = el; e && e instanceof Element; e = e.parentElement ?? (e.parentNode as Element | null)) o *= Number(getComputedStyle(e).opacity);
  return Math.round(o * 1000) / 1000;
}
const nameSet = (fig: Element) => $$('text', fig).map((t) => t.textContent).sort().join(',');
/** DF17: the cards of the example shown (the other two sets keep their room, hidden). */
const SHOWN = '.example-card-set:not(.example-card-set-off) .example-card';
/** DF23: the folder names in the line list of the example shown (the other two lists keep their room, hidden). */
const listNames = () => $$('.example-line-set:not(.example-line-set-off) .example-line').map((t) => t.textContent).join(',');
const rect = (el: Element | null) => {
  const b = el?.getBoundingClientRect();
  return b ? { left: Math.round(b.left * 10) / 10, top: Math.round(b.top * 10) / 10, width: Math.round(b.width * 10) / 10, height: Math.round(b.height * 10) / 10 } : null;
};
/** DF23: the line list, the map slot and the map drawing (the SVG fits its 480×380 box into its element). */
function listState() {
  const list = $('.example-lines');
  const fig = $('figure.example');
  const svg = fig ? $('svg', fig) : null;
  const s = svg?.getBoundingClientRect();
  return {
    shown: list ? getComputedStyle(list).visibility === 'visible' : null,
    hidden: list?.getAttribute('aria-hidden'),
    list: rect(list),
    fig: rect(fig),
    svg: rect(svg),
    scale: s ? Math.round(Math.min(s.width / 480, s.height / 380) * 1000) / 1000 : null,
    inset: svg?.parentElement ? parseFloat(getComputedStyle(svg.parentElement).bottom) : null,
  };
}

function pointer(target: Element, type: string, pointerType: string, x = 0, y = 0): void {
  target.dispatchEvent(new PointerEvent(type, { pointerId: pointerType === 'touch' ? 7 : 1, pointerType, isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
}
/** A finger tap as the browser sends it: over, down, up, then out and leave on the way off. */
function tap(target: Element): void {
  const { x, y } = center(target);
  for (const type of ['pointerover', 'pointerenter', 'pointerdown', 'pointerup', 'pointerout', 'pointerleave']) pointer(target, type, 'touch', x, y);
}

interface Snap {
  cls: Map<Element, Set<string>>;
}
const snap = (root: Element): Snap => ({ cls: new Map([root, ...$$('*', root)].map((e) => [e, new Set(e.classList)])) });
/** Class names added to any element of `root` since `before`. */
function added(root: Element, before: Snap): string[] {
  const out = new Set<string>();
  for (const e of [root, ...$$('*', root)]) for (const c of e.classList) if (!before.cls.get(e)?.has(c)) out.add(c);
  return [...out].sort();
}

/** Computed state of every line, station and name of an SVG, for before and after a hover. */
function marks(svg: Element) {
  return $$<SVGElement>('path.ln, circle, text', svg).map((el) => ({
    el,
    tag: el.tagName,
    lines: (el.getAttribute('data-line') ?? el.getAttribute('data-lines') ?? '').split(' '),
    opacity: opacity(el),
    own: getComputedStyle(el).opacity,
    width: parseFloat(getComputedStyle(el).strokeWidth),
    duration: getComputedStyle(el).transitionDuration,
  }));
}

async function hoverCheck(svg: Element, line: SVGPathElement, r: Measured, prefix: string, root: Element): Promise<void> {
  const before = marks(svg);
  const classes = snap(root);
  pointer(line, 'pointerover', 'mouse');
  await wait(300);
  const after = marks(svg);
  const id = line.getAttribute('data-line')!;
  const lines = $$<SVGPathElement>('path.ln', svg);
  // Elements whose own opacity changed (legend children only follow their row's), each transition listed once.
  const changed = after.filter((a, i) => a.own !== before[i].own);
  r[`${prefix}Hover`] = {
    id,
    widthBefore: before.find((m) => m.el === line)!.width,
    widthAfter: after.find((m) => m.el === line)!.width,
    last: lines[lines.length - 1] === line,
    otherLines: [...new Set(after.filter((m) => m.tag === 'path' && m.el !== line).map((m) => m.opacity))],
    offStations: [...new Set(after.filter((m) => m.tag === 'circle' && !m.lines.includes(id)).map((m) => m.opacity))],
    onStations: [...new Set(after.filter((m) => m.tag === 'circle' && m.lines.includes(id)).map((m) => m.opacity))],
    changed: changed.length,
    durations: [...new Set(changed.flatMap((m) => m.duration.split(',').map((d) => d.trim())))],
    added: added(root, classes),
  };
}

async function move(r: Measured): Promise<void> {
  const fig = await until(() => $('figure.example'));
  const svg = await until(() => $('svg', fig));
  r.label = fig.getAttribute('aria-label');
  r.role = fig.getAttribute('role');
  const t0 = performance.now();
  const sets: { at: number; names: string; lines: string }[] = [{ at: 0, names: nameSet(fig), lines: listNames() }];
  // Nodes and centres just before the first change, and after it has settled.
  const record = () =>
    Object.fromEntries(
      $$('circle[data-station]', svg).map((c) => {
        const id = c.getAttribute('data-station')!;
        const t = $(`text[data-station="${id}"]`, svg)!;
        return [t.textContent, { circle: c, text: t, c: center(c), t: center(t) }];
      }),
    );
  let before: ReturnType<typeof record> | null = null;
  let firstAt = 0;
  let after: ReturnType<typeof record> | null = null;
  while (performance.now() - t0 < 19800) {
    await wait(50);
    const now = performance.now() - t0;
    const names = nameSet(fig);
    if (names !== sets[sets.length - 1].names) {
      sets.push({ at: Math.round(now), names, lines: listNames() });
      if (!firstAt) firstAt = now;
    }
    if (!firstAt) before = record();
    if (firstAt && !after && now > firstAt + 1200) after = record();
  }
  r.sets = sets.map((s) => ({ at: s.at, names: s.names, lines: s.lines }));
  r.texts = $$('text', fig).map((t) => t.textContent);
  r.allText = fig.textContent;
  // DF23: no head over the map, only the map and its line list on the paper; DF17: the four cards under it, and the
  // block's height beside the text column.
  const height = (sel: string) => {
    const b = $(sel)?.getBoundingClientRect();
    return b ? { top: Math.round(b.top), bottom: Math.round(b.bottom) } : null;
  };
  r.sheet = {
    heads: $$('.example-head').length,
    paperParts: [...($('.example-paper')?.children ?? [])].map((e) => e.className),
    paperText: $('.example-paper')?.textContent ?? '',
    list: listState(),
    cardSlots: $$(`${SHOWN} .example-slot`).map((t) => t.textContent),
    cardValues: $$(`${SHOWN} .example-value`).map((t) => t.textContent),
    cardNotes: $$(SHOWN).map((c) => [...c.querySelectorAll('.example-note')].map((t) => t.textContent)),
    cardPictures: $$(`${SHOWN} .example-pic svg`).length,
    cardSets: $$('.example-card-set').length,
    cardsHidden: $('.example-cards')?.getAttribute('aria-hidden'),
    col: height('.first-col'),
    block: height('.example-sheet'),
  };
  if (before && after) {
    const shared = Object.keys(before).filter((n) => n in after!);
    r.shared = shared;
    r.sameNodes = shared.every((n) => before![n].circle === after![n].circle && before![n].text === after![n].text);
    const moved = shared.filter((n) => Math.hypot(after![n].c.x - before![n].c.x, after![n].c.y - before![n].c.y) > 1);
    r.moved = moved;
    r.namesFollow = moved.every((n) => Math.hypot(after![n].t.x - before![n].t.x, after![n].t.y - before![n].t.y) > 1);
  }

  // Mouse hover on a line (A-4), and the rotation waits while it lasts.
  const line = $<SVGPathElement>('path.ln', svg)!;
  await hoverCheck(svg, line, r, 'example', fig);
  const held = nameSet(fig);
  await wait(6600);
  r.heldWhileHovered = nameSet(fig) === held;
  pointer(svg, 'pointerleave', 'mouse');
  await wait(200);
  r.afterLeave = svg.classList.contains('focusing');

  // Touch: a tap latches, the same line again turns it off; a tap outside turns it off; another line moves it.
  const lines = $$<SVGPathElement>('path.ln', svg);
  const on = () => (svg.classList.contains('focusing') ? $$('path.ln.on', svg).map((p) => p.getAttribute('data-line')) : []);
  const touch: Record<string, unknown> = {};
  tap(lines[0]);
  touch.tapped = on();
  tap(lines[0]);
  touch.again = on();
  tap(lines[0]);
  pointer(document.body, 'pointerdown', 'touch', 5, 5);
  pointer(document.body, 'pointerup', 'touch', 5, 5);
  touch.outside = on();
  tap(lines[0]);
  tap(lines[1]);
  touch.other = [lines[0].getAttribute('data-line'), lines[1].getAttribute('data-line'), on()];
  const station = $('circle[data-lines]', svg)!;
  tap(station);
  touch.station = [station.getAttribute('data-lines'), on()];
  tap(station);
  touch.stationAgain = on();
  r.touch = touch;
  r.githubOnFirst = [...(window as unknown as { __s26GitHub: string[] }).__s26GitHub];

  // The map screen's hover on honojs/hono: the same classes and timing (A-5).
  const input = $<HTMLInputElement>('[data-key="repo"]')!;
  input.value = 'honojs/hono';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  $<HTMLButtonElement>('[data-key="build"]')!.click();
  const map = await until(() => $<SVGSVGElement>('.map-area svg'));
  await wait(300);
  await hoverCheck(map, $<SVGPathElement>('path.ln', map)!, r, 'map', map);
}

async function reduce(r: Measured): Promise<void> {
  const fig = await until(() => $('figure.example'));
  r.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now();
  const centres = new Map<Element, string>();
  let movedDuringFirst = 0;
  const layers = new Map<Element, number[]>();
  let first = 0;
  let firstEnd = 0;
  while (performance.now() - t0 < 8000) {
    await wait(50);
    const now = performance.now() - t0;
    const present = $$('.example-layer', fig);
    if (present.length > 1 && !first) first = now;
    if (first && !firstEnd && present.length === 1) firstEnd = now;
    for (const l of present) {
      if (!layers.has(l)) layers.set(l, []);
      layers.get(l)!.push(opacity(l));
    }
    for (const c of $$('circle', fig)) {
      const at = JSON.stringify(center(c));
      const was = centres.get(c);
      if (was && was !== at && first && !firstEnd) movedDuringFirst++;
      centres.set(c, at);
    }
  }
  const [out, next] = [...layers.values()];
  r.first = Math.round(first);
  r.firstEnd = Math.round(firstEnd);
  r.movedDuringFirst = movedDuringFirst;
  r.layerCount = layers.size;
  r.outBetween = (out ?? []).filter((o) => o > 0 && o < 1).length;
  r.nextBetween = (next ?? []).filter((o) => o > 0 && o < 1).length;
  r.list = listState();
}

/** DF23 at 1840px: the list beside the map, and nothing moves or resizes while the first change runs. */
async function wide(r: Measured): Promise<void> {
  const fig = await until(() => $('figure.example'));
  await until(() => $('svg', fig));
  await document.fonts.ready;
  const t0 = performance.now();
  const pairs = new Set<string>();
  const names = new Set<string>();
  const boxes = { fig: new Set<string>(), svg: new Set<string>(), list: new Set<string>(), shown: new Set<string>() };
  let first: ReturnType<typeof listState> | null = null;
  while (performance.now() - t0 < 8500) {
    await wait(50);
    const n = nameSet(fig);
    const l = listNames();
    names.add(n);
    pairs.add(`${n}|${l}`);
    const st = listState();
    first ??= st;
    boxes.fig.add(JSON.stringify(st.fig));
    boxes.svg.add(JSON.stringify(st.svg));
    boxes.list.add(JSON.stringify(st.list));
    boxes.shown.add(String(st.shown));
  }
  r.first = first;
  r.nameSets = names.size;
  r.pairs = pairs.size;
  r.lists = [...pairs].map((p) => p.split('|')[1]);
  r.boxes = { fig: boxes.fig.size, svg: boxes.svg.size, list: boxes.list.size, shown: [...boxes.shown] };
  r.rows = $$('.example-line-set:not(.example-line-set-off) .example-line').map((row) => ({
    line: (row as HTMLElement).dataset.line,
    name: row.textContent,
    swatch: getComputedStyle($('.example-swatch', row)!).backgroundColor,
  }));
  // The colour the map draws each listed line in, from its path in the map.
  r.strokes = Object.fromEntries($$<SVGPathElement>('path.ln', fig).map((p) => [p.getAttribute('data-line'), getComputedStyle(p).stroke]));
  r.scroll = { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
}

/**
 * Diff DF27: the note lines of the type card in each of the three example sets (the two hidden sets keep their layout),
 * in Korean, then again after switching the screen to English.
 */
async function typeNotes(): Promise<Record<'ko' | 'en', LineSet[][]>> {
  const read = () => $$('.example-card-set').map((set) => $$('.example-card[data-slot="type"] .example-note', set).map(lineSet));
  await document.fonts.ready;
  const ko = read();
  $<HTMLButtonElement>('[data-key="locale-en"]')!.click();
  await until(() => $('.example-card .example-slot')?.textContent === 'Type');
  await wait(100);
  return { ko, en: read() };
}

async function narrow(r: Measured): Promise<void> {
  const fig = await until(() => $('figure.example'));
  await until(() => $('svg', fig));
  const box = fig.getBoundingClientRect();
  const svg = $('svg', fig)!.getBoundingClientRect();
  r.width = innerWidth;
  r.box = { left: box.left, right: box.right, height: box.height };
  r.svg = { width: svg.width, height: svg.height };
  r.scroll = { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
  r.list = listState();
  r.typeNotes = await typeNotes();
}

/** DF24 at any width: the line list and the map at rest, once the fonts are in and the list has been placed. */
async function place(r: Measured): Promise<void> {
  const fig = await until(() => $('figure.example'));
  await until(() => $('svg', fig));
  await document.fonts.ready;
  await wait(300);
  r.list = listState();
  r.scroll = { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
  r.typeNotes = await typeNotes();
}

async function main(): Promise<void> {
  const mode = new URLSearchParams(location.search).get('s26');
  const r: Measured = { mode };
  try {
    if (mode === 'move') await move(r);
    else if (mode === 'reduce') await reduce(r);
    else if (mode === 'wide') await wide(r);
    else if (mode === 'place') await place(r);
    else await narrow(r);
  } catch (e) {
    r.failure = String(e);
  }
  r.errors = (window as unknown as { __s18Errors: string[] }).__s18Errors;
  await fetch('/__s26_result', { method: 'POST', body: JSON.stringify(r) });
}

void main();
