// SC1 example maps (PRD R5-R7, SYSTEM §4-12, RISKS K8). The three hand-written maps of src/design/examples.ts are
// drawn as one inline SVG. Every six seconds the next example comes in: a station both examples have is the same
// element and moves to its new spot, and in the same animation frame its name and the lines through it follow
// (one requestAnimationFrame loop rewrites the circles, the names and each line's `d`, so no CSS `d` transition is
// needed). Stations and lines only one example has fade out, then fade in. With prefers-reduced-motion nothing
// moves: the next example's SVG fades in over the current one. Hover and touch use the map's highlight (highlight.ts).
// Rotation lives here, not in AppState: changing the picture must not redraw the screen (a redraw every few seconds
// would cut into typing in the repository field). Nothing here calls GitHub.
// Diff DF17: four small cards with the poster cells' texts sit under the map; they describe the example shown and
// follow the screen language. From 1024px the block is as tall as the column of text beside it. Diff DF23 took the
// map image head off the top: where the map leaves room beside it, a list of the example's lines (colour and folder
// name) stands at its left instead. Diff DF24 put that list in the paper's bottom-left corner.
import { imageCopies, type Locale } from '../design/copy';
import { EXAMPLE_LINE_COLORS, EXAMPLE_MAPS, EXAMPLE_SAMPLES, EXAMPLE_VIEW, type ExampleMap, type LabelSide } from '../design/examples';
import { textAdvance } from '../design/font';
import { pictureFor } from '../design/pictures';
import { STRIP_G } from '../design/strip';
import { complexityOf } from '../identity';
import { DEFAULT_METROPOLITAN, networkScale, urbanStructure } from '../identity/archetypes';
import { pairKey } from '../ir/util';
import { LABEL_FONT } from '../pipeline/layout';
import { cellTexts, type CellIdentity, type CellText } from '../render/poster';
import { FONT, INTERCHANGE_R, LINE_WIDTH, RING, STATION_R, THEMES, lineColor } from '../render/render';
import { lineFocus, lineKeyAt, touchLatch, type LineFocus } from './highlight';
import { keepNodes, phraseNodes } from './keep';
import { exampleCityPicture, pictureSvg } from './picture';

/** Six seconds per example (PRD R6, AC1-4). */
export const EXAMPLE_INTERVAL_MS = 6000;
/** How long stations take to reach the next example's spots. */
export const MOVE_MS = 1000;
/** How long the next example takes to fade in when motion is reduced. */
export const FADE_MS = 800;

export const nextExample = (i: number): number => (i + 1) % EXAMPLE_MAPS.length;

export interface Timers {
  setInterval(fn: () => void, ms: number): unknown;
}

/**
 * Calls `show` with the next example index every six seconds while `active()` holds (the slot is on screen, the tab
 * is visible, nothing is highlighted and no change is under way). Returns the index shown now.
 */
export function startRotation(show: (i: number) => void, active: () => boolean, timers: Timers = globalThis): () => number {
  let current = 0;
  timers.setInterval(() => {
    if (!active()) return;
    current = nextExample(current);
    show(current);
  }, EXAMPLE_INTERVAL_MS);
  return () => current;
}

// ---- Geometry: pure, so the motion can be checked without a browser ----

export interface Point {
  readonly x: number;
  readonly y: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: Point, b: Point, t: number): Point => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
const round = (n: number) => Math.round(n * 10) / 10;

/** Slow start, slow end. */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Radius of a station mark: interchanges are the map's ink-ringed circles, others its small white dots. */
const radiusOf = (interchange: boolean) => (interchange ? INTERCHANGE_R : STATION_R);

/**
 * Where a station name starts (left end of the text, on its baseline) relative to the station centre. The text is
 * always start-anchored and its width estimated, so a name can slide from one side to another while it moves.
 */
export function nameOffset(label: string, side: LabelSide, interchange: boolean): Point {
  const w = textAdvance(label, LABEL_FONT, interchange);
  const gap = radiusOf(interchange) + RING / 2 + 3;
  const corner = gap * 0.75;
  const above = -gap - 3;
  const below = gap + 9;
  switch (side) {
    case 'r':
      return { x: gap, y: 4 };
    case 'l':
      return { x: -gap - w, y: 4 };
    case 't':
      return { x: -w / 2, y: above };
    case 'b':
      return { x: -w / 2, y: below };
    case 'tr':
      return { x: corner, y: -corner - 2 };
    case 'tl':
      return { x: -corner - w, y: -corner - 2 };
    case 'br':
      return { x: corner, y: corner + 9 };
    case 'bl':
      return { x: -corner - w, y: corner + 9 };
  }
}

/** A station as one example draws it. */
interface Placed {
  readonly at: Point;
  readonly label: string;
  readonly name: Point;
  readonly lines: string;
  readonly interchange: boolean;
  readonly color: string;
}

const paper = THEMES.paper;
const colorOf = (line: string) => lineColor(EXAMPLE_LINE_COLORS[line] ?? 0, paper);

const placedCache = new WeakMap<ExampleMap, Map<string, Placed>>();
/** Stations of an example with their lines, interchange flag, ring colour and name offset. */
function placed(ex: ExampleMap): Map<string, Placed> {
  let out = placedCache.get(ex);
  if (out) return out;
  out = new Map();
  for (const s of ex.stations) {
    const lines = ex.lines.filter((l) => l.stations.includes(s.id)).map((l) => l.id);
    const interchange = lines.length > 1;
    out.set(s.id, {
      at: { x: s.x, y: s.y },
      label: s.label,
      name: nameOffset(s.label, s.side, interchange),
      lines: lines.join(' '),
      interchange,
      color: interchange ? paper.ink : colorOf(lines[0] ?? ''),
    });
  }
  placedCache.set(ex, out);
  return out;
}

/** Length of the longest common subsequence of two stop lists. */
function lcsTable(a: readonly string[], b: readonly string[]): number[][] {
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  return t;
}

/** The shortest stop list that has both `a` and `b` in order (stations both share appear once). */
export function mergeStops(a: readonly string[], b: readonly string[]): string[] {
  const t = lcsTable(a, b);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(a[i]);
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) out.push(a[i++]);
    else out.push(b[j++]);
  }
  return [...out, ...a.slice(i), ...b.slice(j)];
}

const dist = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

/**
 * `b`, or `b` reversed when that runs the same way as `a`: more shared stations in order, or with none shared,
 * ends closer to `a`'s ends. A line then sweeps across instead of turning inside out.
 */
export function orient(a: readonly string[], b: readonly string[], posA: (id: string) => Point, posB: (id: string) => Point): readonly string[] {
  const rev = [...b].reverse();
  const keep = lcsTable(a, b)[0][0];
  const flip = lcsTable(a, rev)[0][0];
  if (keep !== flip) return flip > keep ? rev : b;
  const ends = (s: readonly string[]) => dist(posA(a[0]), posB(s[0])) + dist(posA(a[a.length - 1]), posB(s[s.length - 1]));
  return ends(rev) < ends(b) ? rev : b;
}

/**
 * Positions of every stop of `merged` on the polyline of `stops`: a stop of the line is its station, any other stop
 * sits on the segment between the line stations around it (spread by index), or on the nearer end.
 */
export function alongLine(merged: readonly string[], stops: readonly string[], pos: (id: string) => Point): Point[] {
  const on = new Set(stops);
  return merged.map((id, i) => {
    if (on.has(id)) return pos(id);
    let p = i - 1;
    while (p >= 0 && !on.has(merged[p])) p--;
    let n = i + 1;
    while (n < merged.length && !on.has(merged[n])) n++;
    if (p >= 0 && n < merged.length) return mix(pos(merged[p]), pos(merged[n]), (i - p) / (n - p));
    return pos(merged[p >= 0 ? p : n]);
  });
}

export const pathOf = (pts: readonly Point[]): string => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join(' ');

export interface StationMark {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly interchange: boolean;
  readonly color: string;
  readonly lines: string;
  readonly opacity: number;
}

export interface NameMark {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly bold: boolean;
  readonly lines: string;
  readonly opacity: number;
}

export interface LineMark {
  readonly d: string;
  readonly color: string;
  readonly opacity: number;
}

/** Everything drawn at one moment. Map order is drawing order. */
export interface Frame {
  readonly stations: ReadonlyMap<string, StationMark>;
  readonly names: ReadonlyMap<string, NameMark>;
  readonly lines: ReadonlyMap<string, LineMark>;
}

/**
 * The picture `t` (0 to 1) of the way from example `a` to example `b`. Stations both have move on an eased path
 * and their names keep their offset (which slides between the two sides); lines both have are redrawn through the
 * moving stations every frame. Until halfway the drawn set is `a`'s and what only `a` has fades out; from halfway
 * it is `b`'s and what only `b` has fades in, so the set of names changes once per change of example.
 */
export function frameAt(a: ExampleMap, b: ExampleMap, t: number): Frame {
  const e = ease(t);
  const later = t >= 0.5;
  const fade = Math.min(1, Math.max(0, later ? 2 * t - 1 : 1 - 2 * t));
  const pa = placed(a);
  const pb = placed(b);
  const shown = later ? b : a;
  const now = new Map<string, Point>();
  const at = (id: string): Point => {
    let p = now.get(id);
    if (!p) {
      const sa = pa.get(id);
      const sb = pb.get(id);
      p = sa && sb ? mix(sa.at, sb.at, e) : (sa ?? sb)!.at;
      now.set(id, p);
    }
    return p;
  };

  const stations = new Map<string, StationMark>();
  const names = new Map<string, NameMark>();
  for (const { id } of shown.stations) {
    const sa = pa.get(id);
    const sb = pb.get(id);
    const look = (later ? sb : sa)!;
    const p = at(id);
    const opacity = sa && sb ? 1 : fade;
    stations.set(id, {
      x: p.x,
      y: p.y,
      r: sa && sb ? lerp(radiusOf(sa.interchange), radiusOf(sb.interchange), e) : radiusOf(look.interchange),
      interchange: look.interchange,
      color: look.color,
      lines: look.lines,
      opacity,
    });
    const off = sa && sb ? mix(sa.name, sb.name, e) : look.name;
    names.set(id, { x: p.x + off.x, y: p.y + off.y, text: look.label, bold: look.interchange, lines: look.lines, opacity });
  }

  const lines = new Map<string, LineMark>();
  const lineA = new Map(a.lines.map((l) => [l.id, l.stations]));
  const lineB = new Map(b.lines.map((l) => [l.id, l.stations]));
  for (const { id } of shown.lines) {
    const sa = lineA.get(id);
    const sb = lineB.get(id);
    let pts: Point[];
    if (sa && sb) {
      const posA = (s: string) => pa.get(s)!.at;
      const posB = (s: string) => pb.get(s)!.at;
      const ob = orient(sa, sb, posA, posB);
      const merged = mergeStops(sa, ob);
      const fromA = alongLine(merged, sa, posA);
      const fromB = alongLine(merged, ob, posB);
      pts = merged.map((_, i) => mix(fromA[i], fromB[i], e));
    } else pts = (sa ?? sb)!.map(at);
    lines.set(id, { d: pathOf(pts), color: colorOf(id), opacity: sa && sb ? 1 : fade });
  }
  return { stations, names, lines };
}

/** An example at rest. */
export const restFrame = (ex: ExampleMap): Frame => frameAt(ex, ex, 0);

// ---- DF17 cards and DF23 line list around the map, pure so they can be checked without a browser ----

/** Lines that share a station, as pairs: the urban rule reads them (one city, no intercity rail). */
function sharedLinePairs(ex: ExampleMap): [string, string][] {
  const pairs = new Map<string, [string, string]>();
  for (const a of ex.lines)
    for (const b of ex.lines) if (a.id < b.id && a.stations.some((s) => b.stations.includes(s))) pairs.set(pairKey(a.id, b.id), [a.id, b.id]);
  return [...pairs.values()];
}

/** One row of the line list beside an example (DF23). */
export interface ExampleLineRow {
  readonly id: string;
  /** The sample's folder name for the line: English in both screen languages, like the station names. */
  readonly name: string;
  /** The colour the map draws the line in. */
  readonly color: string;
}

/** The lines of an example in its own order, each with its folder name and map colour (DF23). */
export function exampleLineRows(ex: ExampleMap): ExampleLineRow[] {
  const names = EXAMPLE_SAMPLES[ex.id].lineNames;
  return ex.lines.map((l) => ({ id: l.id, name: names[l.id] ?? l.id, color: colorOf(l.id) }));
}

/** Least room between the paper's edges and the list or the map once the list shows, and between the list and the map box. */
export const LIST_PAD = 16;
export const LIST_GAP = 8;

/**
 * Where the line list goes (DF23, DF24): `left` and `bottom` of the list from the slot's left and bottom edges, `shift`
 * added to the map's left inset.
 */
export interface ListPlace {
  readonly show: boolean;
  readonly left: number;
  readonly bottom: number;
  readonly shift: number;
}

/**
 * Whether the line list fits beside the map and where it goes. `width` and `height` are the map slot's, `inset` the
 * room the map keeps on every side of the slot, `list` the list's width. The map is as large as the slot lets it be
 * (the SVG's own fit). The list shows only when the width the map leaves holds it, LIST_GAP before the map and
 * LIST_PAD outside both, so it never shrinks the map (DF23). It then sits in the slot's bottom-left corner, LIST_PAD
 * from both edges, and the map stays centred unless that brings it within LIST_GAP of the list; then the map moves
 * right just far enough to keep LIST_GAP (DF24). With the list shown the map always fills the slot's height (a map
 * fitted to the width leaves no room beside it), so the map box reaches below the list's top and only the left-right
 * distance decides. The list's width is that of the widest example's list, so nothing here changes while the
 * examples change.
 */
export function listPlace(width: number, height: number, inset: number, list: number): ListPlace {
  const scale = Math.min((width - 2 * inset) / EXAMPLE_VIEW.width, (height - 2 * inset) / EXAMPLE_VIEW.height);
  const map = EXAMPLE_VIEW.width * scale;
  if (!(list > 0 && scale > 0 && (width - list - LIST_GAP - map) / 2 >= LIST_PAD)) return { show: false, left: 0, bottom: 0, shift: 0 };
  // How far the centred map must move right to stay LIST_GAP clear of the list.
  const move = Math.max(0, LIST_PAD + list + LIST_GAP - (width - map) / 2);
  // The SVG centres the map in its layer, and the shift narrows the layer from the left: the map moves half the shift.
  return { show: true, left: LIST_PAD, bottom: LIST_PAD, shift: 2 * move };
}

/**
 * What an example's cards report (DF17). Complexity is the real G rule on the drawn network (`complexityOf`; the
 * three examples come out between 6 and 7, simpler than the Hong Kong MTR), the city layout the real urban rule on
 * the lines that share a station, the scale the real scale rule on the sample's file count. The type is the sample's
 * choice, as a classified type: a hand-drawn map has no import graph for the type classifier.
 */
export function exampleIdentity(ex: ExampleMap): CellIdentity {
  const sample = EXAMPLE_SAMPLES[ex.id];
  return {
    archetype: { primary: sample.type },
    combined: sample.type,
    nearest: sample.type,
    // `CellIdentity` needs a degree, but `typeCell` reads it only for Unclassified; an example is always classified,
    // so no closeness word is ever written from it (DF28, OPEN W6).
    degree: 'fairly',
    urban: urbanStructure(1, 0, sharedLinePairs(ex), ex.lines.map((l) => l.id), DEFAULT_METROPOLITAN),
    scale: networkScale(sample.files),
    complexity: complexityOf({ stations: ex.stations, lines: ex.lines, transfers: [] }, STRIP_G),
  };
}

/** One of the four cards under an example: the poster cell's slot name, value and note, and its picture. */
export interface ExampleCard {
  readonly slot: 'type' | 'urban' | 'scale' | 'complexity';
  readonly text: CellText;
  /** SVG string: the Identity picture of the value, or for complexity the nearest city's drawing in the same style (DF36). */
  readonly picture: string;
}

/** The four cards of an example in the screen language (DF17): Type, City, Scale and Complexity, as the poster cells. */
export function exampleCards(ex: ExampleMap, locale: Locale): ExampleCard[] {
  const id = exampleIdentity(ex);
  const [type, urban, scale, complexity] = cellTexts(id, imageCopies[locale]);
  return [
    { slot: 'type', text: type, picture: pictureSvg(pictureFor('type', id.archetype.primary ?? id.nearest)) },
    { slot: 'urban', text: urban, picture: pictureSvg(pictureFor('urban', id.urban)) },
    { slot: 'scale', text: scale, picture: pictureSvg(pictureFor('scale', id.scale)) },
    { slot: 'complexity', text: complexity, picture: exampleCityPicture(id.complexity.nearest) },
  ];
}

// ---- Drawing ----

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

/** Fades use fill-opacity and stroke-opacity, so the highlight's `opacity` (0.14) and its transition stay untouched. */
function setFade(el: SVGElement, opacity: number, fill: boolean): void {
  for (const attr of fill ? ['fill-opacity', 'stroke-opacity'] : ['stroke-opacity']) {
    if (opacity >= 1) el.removeAttribute(attr);
    else el.setAttribute(attr, String(round(opacity * 100) / 100));
  }
}

/**
 * One example SVG with the map's marks: `path.ln[data-line]` with a transparent `path.hit` after it, `circle.st` or
 * `circle.st-x[data-lines]`, `text.lb[data-lines]`; a station's circle and name both carry `data-station` (its id).
 * One element per line and per station id, kept for the page's life: elements leave the SVG while their example is
 * away and the same node comes back.
 */
class ExampleSvg {
  readonly svg: SVGSVGElement;
  readonly focus: LineFocus;
  private readonly lineGroup: SVGGElement;
  private readonly stationGroup: SVGGElement;
  private readonly nameGroup: SVGGElement;
  private readonly lineEls = new Map<string, { ln: SVGPathElement; hit: SVGPathElement }>();
  private readonly stationEls = new Map<string, SVGCircleElement>();
  private readonly nameEls = new Map<string, SVGTextElement>();
  private members = '';

  constructor() {
    const { width, height } = EXAMPLE_VIEW;
    this.svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, 'font-family': FONT, 'aria-hidden': 'true' });
    this.svg.append(svgEl('rect', { width, height, fill: paper.bg }));
    this.lineGroup = svgEl('g', {});
    this.stationGroup = svgEl('g', {});
    this.nameGroup = svgEl('g', {});
    this.svg.append(this.lineGroup, this.stationGroup, this.nameGroup);
    this.focus = lineFocus(this.svg);
  }

  private line(id: string) {
    let el = this.lineEls.get(id);
    if (!el) {
      const ln = svgEl('path', { class: 'ln', 'data-line': id, fill: 'none', 'stroke-width': LINE_WIDTH, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      const hit = svgEl('path', { class: 'hit', 'data-line': id, fill: 'none', stroke: 'transparent', 'stroke-width': 18 });
      el = { ln, hit };
      this.lineEls.set(id, el);
    }
    return el;
  }

  private station(id: string) {
    let el = this.stationEls.get(id);
    if (!el) {
      el = svgEl('circle', { 'data-station': id, fill: paper.station, 'stroke-width': RING });
      this.stationEls.set(id, el);
    }
    return el;
  }

  private name(id: string) {
    let el = this.nameEls.get(id);
    if (!el) {
      el = svgEl('text', { class: 'lb', 'data-station': id, 'font-size': LABEL_FONT, fill: paper.ink, stroke: paper.bg, 'stroke-width': 3, 'stroke-linejoin': 'round', 'paint-order': 'stroke' });
      this.nameEls.set(id, el);
    }
    return el;
  }

  draw(f: Frame): void {
    const members = `${[...f.lines.keys()].join(' ')}|${[...f.stations.keys()].join(' ')}`;
    if (members !== this.members) {
      this.members = members;
      this.lineGroup.replaceChildren(...[...f.lines.keys()].flatMap((id) => Object.values(this.line(id))));
      this.stationGroup.replaceChildren(...[...f.stations.keys()].map((id) => this.station(id)));
      this.nameGroup.replaceChildren(...[...f.names.keys()].map((id) => this.name(id)));
      this.focus.refresh();
      this.raise(this.focus.ids());
    }
    for (const [id, m] of f.lines) {
      const { ln, hit } = this.line(id);
      ln.setAttribute('d', m.d);
      ln.setAttribute('stroke', m.color);
      hit.setAttribute('d', m.d);
      setFade(ln, m.opacity, false);
    }
    for (const [id, m] of f.stations) {
      const c = this.station(id);
      c.setAttribute('class', m.interchange ? 'st-x' : 'st');
      c.setAttribute('data-lines', m.lines);
      c.setAttribute('cx', String(round(m.x)));
      c.setAttribute('cy', String(round(m.y)));
      c.setAttribute('r', String(round(m.r)));
      c.setAttribute('stroke', m.color);
      setFade(c, m.opacity, true);
    }
    for (const [id, m] of f.names) {
      const t = this.name(id);
      if (t.textContent !== m.text) t.textContent = m.text;
      t.setAttribute('data-lines', m.lines);
      t.setAttribute('x', String(round(m.x)));
      t.setAttribute('y', String(round(m.y)));
      t.setAttribute('font-weight', m.bold ? '700' : '500');
      setFade(t, m.opacity, true);
    }
  }

  /** Lines in focus are drawn last among the lines, so the thickened line comes forward (AC1-5). */
  raise(ids: readonly string[]): void {
    for (const id of ids) {
      const el = this.lineEls.get(id);
      if (el?.ln.parentNode === this.lineGroup) this.lineGroup.append(el.ln, el.hit);
    }
  }

  has(ids: readonly string[]): boolean {
    return ids.some((id) => this.lineEls.get(id)?.ln.parentNode === this.lineGroup);
  }
}

export interface ExampleSlot {
  /** The example block (map with its line list, and cards; DF17, DF23); the same node on every redraw so the rotation carries on. */
  readonly el: HTMLElement;
  /** Screen-language name of the map. */
  label(title: string): void;
  /** Screen language of the cards (DF17); they are drawn again only when it changes. */
  language(locale: Locale): void;
}

/** An SVG string as a node of this page (internal strings only: the Identity pictures, the city drawings). */
const svgNode = (svg: string): Element => document.adoptNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement);

/** One example's line list (DF23): a row per line, its colour as a short bar of the map's line and its folder name. */
function lineSetNode(ex: ExampleMap): HTMLElement {
  const set = document.createElement('ul');
  set.className = 'example-line-set';
  for (const row of exampleLineRows(ex)) {
    const item = document.createElement('li');
    item.className = 'example-line';
    item.dataset.line = row.id;
    const swatch = document.createElement('span');
    swatch.className = 'example-swatch';
    swatch.style.background = row.color;
    const name = document.createElement('span');
    name.textContent = row.name;
    item.append(swatch, name);
    set.append(item);
  }
  return set;
}

function cardNode(card: ExampleCard): HTMLElement {
  const node = document.createElement('div');
  node.className = 'example-card';
  node.dataset.slot = card.slot;
  const pic = document.createElement('div');
  pic.className = card.slot === 'complexity' ? 'example-pic example-pic-city' : 'example-pic';
  pic.append(svgNode(card.picture));
  const text = document.createElement('div');
  text.className = 'example-text';
  const line = (cls: string, ...parts: (string | Node)[]) => {
    const p = document.createElement('p');
    p.className = cls;
    p.append(...parts);
    return p;
  };
  // DF27: a note never breaks inside a type name, as the screen card's gloss lines. DF40: the complexity value breaks
  // only between its units, as the screen card's.
  const value = card.slot === 'complexity' ? phraseNodes(card.text.value) : [card.text.value];
  text.append(line('example-slot', card.text.slot), line('example-value', ...value), ...card.text.notes.map((n) => line('example-note', ...keepNodes(n))));
  node.append(pic, text);
  return node;
}

const REDUCE = '(prefers-reduced-motion: reduce)';

let slot: ExampleSlot | null = null;

/**
 * The example block of SC1, made once (DF17, DF23): `div.example-sheet` holds the paper (the line list
 * `div.example-lines` beside the map slot `figure.example`) and `div.example-cards`. The list and the cards are hidden
 * from screen readers: the map slot's name says what the block is, and the sample's texts describe no repository of
 * the reader's.
 */
export function exampleSlot(): ExampleSlot {
  if (slot) return slot;
  const el = document.createElement('figure');
  el.className = 'example';
  el.setAttribute('role', 'img');
  // DF23: the three examples' line lists lie in one grid cell and only the current one shows, so the list keeps the
  // size of the largest and the map beside it never moves while the examples change. Hidden until it fits.
  const lines = document.createElement('div');
  lines.className = 'example-lines example-lines-off';
  lines.setAttribute('aria-hidden', 'true');
  lines.style.color = paper.ink;
  lines.append(...EXAMPLE_MAPS.map(lineSetNode));
  const sheetPaper = document.createElement('div');
  sheetPaper.className = 'example-paper';
  sheetPaper.style.background = paper.bg;
  sheetPaper.append(lines, el);
  const cards = document.createElement('div');
  cards.className = 'example-cards';
  cards.setAttribute('aria-hidden', 'true');
  const sheet = document.createElement('div');
  sheet.className = 'example-sheet';
  sheet.append(sheetPaper, cards);
  const reduce = typeof matchMedia === 'function' ? matchMedia(REDUCE) : null;

  // DF17: which example the cards and the line list describe, and in which language.
  let described = -1;
  let locale: Locale = 'en';
  // The three examples' cards lie in one grid cell and only the current set shows, so the cards keep the height of
  // the tallest set and the map above them keeps its size while the examples change.
  const drawCards = () =>
    cards.replaceChildren(
      ...EXAMPLE_MAPS.map((ex) => {
        const set = document.createElement('div');
        set.className = 'example-card-set';
        set.append(...exampleCards(ex, locale).map(cardNode));
        return set;
      }),
    );
  const showSets = () => {
    [...cards.children].forEach((set, i) => set.classList.toggle('example-card-set-off', i !== described));
    [...lines.children].forEach((set, i) => set.classList.toggle('example-line-set-off', i !== described));
  };
  /** Cards and line list for example `i`; a change of example swaps them when the station names swap (halfway). */
  const describe = (i: number, redraw = false) => {
    if (i === described && !redraw) return;
    described = i;
    if (redraw || !cards.firstChild) drawCards();
    showSets();
  };
  // DF23, DF24: the list shows only where the map leaves it room (listPlace), in the paper's bottom-left corner, and
  // moves the map over only if the centred map would come too close. The slot's and the list's sizes never depend on
  // that, so this does not feed back; it runs again when either size changes.
  const place = () => {
    const layer = el.firstElementChild;
    const inset = layer ? parseFloat(getComputedStyle(layer).bottom) || 0 : 0;
    const at = listPlace(el.clientWidth, el.clientHeight, inset, lines.offsetWidth);
    lines.classList.toggle('example-lines-off', !at.show);
    lines.style.left = `${at.left}px`;
    lines.style.bottom = `${at.bottom}px`;
    if (at.show) el.style.setProperty('--example-shift', `${at.shift}px`);
    else el.style.removeProperty('--example-shift');
  };
  if (typeof ResizeObserver === 'function') {
    const sizes = new ResizeObserver(place);
    sizes.observe(el);
    sizes.observe(lines);
  }

  let index = 0;
  let busy = false;
  let raf = 0;
  let highlighted = false;
  /** The SVG shown now, and the layers (wrappers) of the reduced-motion pictures, one per example. */
  let pic = new ExampleSvg();
  let layers = new Map<number, { div: HTMLDivElement; pic: ExampleSvg }>();
  const layerFor = (i: number, p = new ExampleSvg()) => {
    let l = layers.get(i);
    if (!l) {
      const div = document.createElement('div');
      div.className = 'example-layer';
      div.append(p.svg);
      p.draw(restFrame(EXAMPLE_MAPS[i]));
      l = { div, pic: p };
      layers.set(i, l);
    }
    return l;
  };

  const latch = touchLatch(el, lineKeyAt, (key) => {
    const ids = key ? key.split(' ') : [];
    highlighted = ids.length > 0;
    pic.focus.set(ids);
    pic.raise(ids);
  });
  /** A highlighted line the new picture does not have would leave everything faded: end the highlight then. */
  const keepFocus = () => {
    const ids = pic.focus.ids();
    if (ids.length > 0 && !pic.has(ids)) latch.clear();
  };

  /** Draws the current example at rest in the mode the browser asks for. */
  const setUp = () => {
    cancelAnimationFrame(raf);
    busy = false;
    latch.clear();
    layers = new Map();
    pic = new ExampleSvg();
    el.replaceChildren(layerFor(index, pic).div);
    describe(index, true);
  };

  const move = (to: number) => {
    const a = EXAMPLE_MAPS[index];
    const b = EXAMPLE_MAPS[to];
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / MOVE_MS);
      pic.draw(t < 1 ? frameAt(a, b, t) : restFrame(b));
      if (t >= 0.5) describe(to);
      keepFocus();
      if (t < 1) raf = requestAnimationFrame(frame);
      else {
        index = to;
        busy = false;
      }
    };
    raf = requestAnimationFrame(frame);
  };

  const fade = (to: number) => {
    const out = layerFor(index);
    const next = layerFor(to);
    out.pic.focus.set([]);
    next.div.style.opacity = '0';
    el.append(next.div);
    pic = next.pic;
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / FADE_MS);
      out.div.style.opacity = String(1 - t);
      next.div.style.opacity = String(t);
      if (t >= 0.5) describe(to);
      if (t < 1) raf = requestAnimationFrame(frame);
      else {
        out.div.remove();
        out.div.style.opacity = '';
        next.div.style.opacity = '';
        index = to;
        busy = false;
      }
    };
    raf = requestAnimationFrame(frame);
  };

  setUp();
  let rotation = () => 0;
  // A change of the motion setting redraws at rest; a change under way ends at the example it was heading for.
  reduce?.addEventListener('change', () => {
    index = rotation();
    setUp();
  });
  rotation = startRotation(
    (i) => {
      busy = true;
      if (reduce?.matches) fade(i);
      else move(i);
    },
    () => el.isConnected && document.visibilityState === 'visible' && !highlighted && !busy,
  );
  slot = {
    el: sheet,
    label(title) {
      el.setAttribute('aria-label', title);
    },
    language(next) {
      if (next === locale) return;
      locale = next;
      if (described >= 0) describe(described, true);
    },
  };
  return slot;
}
