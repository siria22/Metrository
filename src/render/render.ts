import { imageCopy, type ImageCopy } from '../design/copy';
import { MAP_FONT, textAdvance } from '../design/font';
import { tokens, type MapTheme } from '../design/tokens';
import type { RenderConfig } from '../ir/config';
import type { LineId, MetroLayout, MetroNetwork, Point, ReductionReport } from '../ir/types';
import { LABEL_FONT } from '../pipeline/layout';

// Colours come only from the token file (PRD AC7-2).
/** Line colours of the paper theme; `lineColor` picks the set of the theme being drawn (OPEN D2). */
export const LINE_COLORS = tokens.palette.lines;

export const THEMES = tokens.palette.map;

/** Each map theme has its own line set: deeper tones on paper, brighter ones at night (OPEN D2). */
const LINE_SETS = new Map<MapTheme, readonly string[]>([
  [THEMES.paper, tokens.palette.lines],
  [THEMES.night, tokens.palette.nightLines],
]);

/** System font stack only; no font is embedded in the SVG (OPEN D19, RISKS K7). */
export const FONT = MAP_FONT;

// Notation (SYSTEM §4-6; OPEN D1, D3). Stations and lines keep fixed sizes; file and module scale are not drawn.
/** Stroke width of a line. */
export const LINE_WIDTH = 6;
/** Distance between the centres of two lines running side by side. */
export const LINE_GAP = LINE_WIDTH + 1;
/** Radius of an ordinary station: a white dot ringed in its line colour. */
export const STATION_R = 4.4;
/** Ring width of every station mark. */
export const RING = 2.6;
/**
 * Smallest interchange radius: a white circle ringed in ink, 15.6 px across with its ring, inside the 16 px
 * station box the layout keeps clear of labels.
 */
export const INTERCHANGE_R = 6.5;

/** Map aspect of the map-only image (SYSTEM §1 ArtOptions.aspect): the map's own shape, 3:2 or 1:1. */
export type MapAspect = 'auto' | 'landscape' | 'square';

export const f = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Colour of line `index` on map theme `t` (paper when the theme is not one of the token themes). */
export function lineColor(index: number, t: MapTheme = THEMES.paper): string {
  const set = LINE_SETS.get(t) ?? LINE_COLORS;
  return set[index % set.length];
}

/**
 * Interchange radius (OPEN D1): the plain size, or, where three or more lines run side by side into the station,
 * large enough that the mark's outer edge reaches 1 px past the outermost line.
 */
export function interchangeRadius(bundle: number): number {
  return Math.max(INTERCHANGE_R, ((bundle - 1) * LINE_GAP + LINE_WIDTH) / 2 + 1 - RING / 2);
}

/**
 * Font size of a station label. A bold (interchange) label shrinks just enough to stay inside the width the layout
 * reserved for it, since that width is estimated for regular weight (OPEN YT-10).
 */
export function labelSize(text: string, reserved: number, bold: boolean): number {
  if (!bold) return LABEL_FONT;
  const drawn = textAdvance(text, LABEL_FONT, true);
  return drawn > reserved ? Math.floor(((LABEL_FONT * reserved) / drawn) * 10) / 10 : LABEL_FONT;
}

/** Widest number of lines sharing one drawn piece of track at each station. */
function bundles(layout: MetroLayout): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of layout.edges) {
    if (e.transfer || e.intercity) continue;
    for (const id of [e.a, e.b]) out.set(id, Math.max(out.get(id) ?? 1, e.lines.length));
  }
  return out;
}

/**
 * Line names as drawn, one per line and all different (PRD R13). A name two lines would share gets a number
 * from the second line on, in line order: `src`, `src 2`.
 */
export function lineLabels(net: MetroNetwork): Map<LineId, string> {
  const lines = [...net.lines].sort((a, b) => a.index - b.index);
  const base = (l: (typeof lines)[number]) => imageCopy.lineName(l.name, l.nameExtra);
  const seen = new Map<string, number>();
  for (const l of lines) seen.set(base(l), (seen.get(base(l)) ?? 0) + 1);
  const used = new Set<string>();
  const next = new Map<string, number>();
  const out = new Map<LineId, string>();
  for (const l of lines) {
    const b = base(l);
    let nth = seen.get(b)! > 1 || used.has(b) ? (next.get(b) ?? 0) + 1 : 1;
    let name = imageCopy.lineName(l.name, l.nameExtra, nth);
    while (used.has(name)) name = imageCopy.lineName(l.name, l.nameExtra, ++nth);
    next.set(b, nth);
    used.add(name);
    out.set(l.id, name);
  }
  return out;
}

/** Offsets a polyline sideways by d, keeping every piece parallel to the original. */
export function offsetPolyline(pts: Point[], d: number): Point[] {
  if (d === 0 || pts.length < 2) return pts;
  const normals = pts.slice(0, -1).map((p, i) => {
    const q = pts[i + 1];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: -(q.y - p.y) / len, y: (q.x - p.x) / len };
  });
  return pts.map((p, i) => {
    if (i === 0) return { x: p.x + normals[0].x * d, y: p.y + normals[0].y * d };
    if (i === pts.length - 1) return { x: p.x + normals[i - 1].x * d, y: p.y + normals[i - 1].y * d };
    const a = normals[i - 1];
    const b = normals[i];
    const m = { x: a.x + b.x, y: a.y + b.y };
    const ml = Math.hypot(m.x, m.y) || 1;
    const u = { x: m.x / ml, y: m.y / ml };
    const scale = d / (u.x * a.x + u.y * a.y || 1);
    return { x: p.x + u.x * scale, y: p.y + u.y * scale };
  });
}

const pathD = (pts: Point[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(p.x)} ${f(p.y)}`).join('');

/** Pushes the map itself (cities, rails, passages, lines, stations, labels) as one group moved by (ox, oy). */
export function pushMapBody(out: string[], layout: MetroLayout, t: MapTheme, showLabels: boolean, ox: number, oy: number): void {
  const net = layout.network;
  const { cell } = layout;
  const lineIndex = new Map(net.lines.map((l) => [l.id, l.index]));

  out.push(`<g transform="translate(${f(ox)} ${f(oy)})">`);
  const px = (p: Point) => ({ x: p.x * cell, y: p.y * cell });

  // City areas at the very back, each with its name.
  for (const c of layout.cities) {
    out.push(
      `<rect class="city" x="${f(c.x)}" y="${f(c.y)}" width="${f(c.width)}" height="${f(c.height)}" rx="14" fill="${t.city}" stroke="${t.muted}" stroke-width="1" stroke-dasharray="4 4"/>`,
    );
    out.push(`<text class="city-name" x="${f(c.x + 12)}" y="${f(c.y + 18)}" font-size="12" font-weight="700" fill="${t.muted}">${esc(c.name)}</text>`);
  }

  // Intercity rail: grey track with light dashes, under the city lines.
  for (const e of layout.edges.filter((e) => e.intercity)) {
    const d = pathD(e.grid.map(px));
    out.push(`<path class="ic" d="${d}" fill="none" stroke="${t.rail}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path class="ic" d="${d}" fill="none" stroke="${t.bg}" stroke-width="2.5" stroke-dasharray="7 6" stroke-linecap="butt" stroke-linejoin="round"/>`);
  }

  // Transfer passages under everything else.
  // data-line / data-lines tag every element with its line(s); the page uses them for hover highlighting.
  const byId = new Map(net.stations.map((s) => [s.id, s]));
  const tag = (lines: string[]) => [...new Set(lines)].sort().join(' ');
  for (const e of layout.edges.filter((e) => e.transfer)) {
    const d = pathD(e.grid.map(px));
    const lines = tag([byId.get(e.a)!.homeLine, byId.get(e.b)!.homeLine]);
    out.push(`<path class="tr" data-lines="${lines}" d="${d}" fill="none" stroke="${t.passage}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path class="tr" data-lines="${lines}" d="${d}" fill="none" stroke="${t.station}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // Lines, one path per line.
  const lineWidth = LINE_WIDTH;
  const gap = LINE_GAP;
  const names = lineLabels(net);
  const perLine = new Map<string, string[]>();
  for (const e of layout.edges) {
    if (e.transfer || e.intercity) continue;
    const k = e.lines.length;
    const ordered = [...e.lines].sort((a, b) => lineIndex.get(a)! - lineIndex.get(b)!);
    ordered.forEach((lid, i) => {
      const pts = offsetPolyline(e.grid.map(px), (i - (k - 1) / 2) * gap);
      perLine.set(lid, [...(perLine.get(lid) ?? []), pathD(pts)]);
    });
  }
  for (const l of net.lines) {
    const ds = perLine.get(l.id);
    if (!ds) continue;
    out.push(
      `<path class="ln" data-line="${l.id}" d="${ds.join('')}" fill="none" stroke="${lineColor(l.index, t)}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"><title>${esc(names.get(l.id)!)}</title></path>`,
    );
  }

  // Stations: interchanges (shared stations and passage ends) as white circles ringed in ink, others in their line colour.
  const bundle = bundles(layout);
  for (const s of net.stations) {
    const p = layout.positions[s.id];
    if (s.interchange) {
      const r = interchangeRadius(bundle.get(s.id) ?? 1);
      out.push(`<circle class="st-x" data-lines="${tag(s.lines)}" cx="${f(p.x)}" cy="${f(p.y)}" r="${f(r)}" fill="${t.station}" stroke="${t.ink}" stroke-width="${RING}"/>`);
    } else {
      out.push(
        `<circle class="st" data-lines="${tag(s.lines)}" cx="${f(p.x)}" cy="${f(p.y)}" r="${STATION_R}" fill="${t.station}" stroke="${lineColor(lineIndex.get(s.homeLine) ?? 0, t)}" stroke-width="${RING}"/>`,
      );
    }
  }

  // Labels with a halo in the background colour.
  if (showLabels) {
    for (const l of layout.labels) {
      const s = byId.get(l.station)!;
      out.push(
        `<text class="lb" data-lines="${tag(s.lines)}" x="${f(l.textX)}" y="${f(l.textY)}" font-size="${labelSize(s.label, l.width, s.interchange)}" font-weight="${s.interchange ? 700 : 500}" text-anchor="${l.anchor}" fill="${t.ink}" stroke="${t.bg}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(s.label)}</text>`,
      );
    }
  }
  out.push('</g>');
}

/** Width of one legend column. */
export const LEGEND_COL = 210;
/** Room for a line name in a legend row: the column less the swatch, its gap and a margin. */
export const LEGEND_TEXT_W = LEGEND_COL - 44;
/** Font size of a legend row. */
export const LEGEND_FONT = 13;
/** Space between the line rows and the notation rows. */
const KEY_GAP = 8;

/**
 * Where a legend's rows go, in legend units under its top (the title's baseline is at 4): the first row's baseline,
 * the step between rows, the gap before notation rows on their own rows, and whether the notation rows may take the
 * free places of the last line row (diff DF16).
 */
export interface LegendRows {
  first: number;
  step: number;
  keyGap: number;
  shareKeys: boolean;
}

/** Rows of the head legend (map image and screen): from 26, 24 apart, notation rows 8 below the line rows. */
export const HEAD_ROWS: LegendRows = Object.freeze({ first: 26, step: 24, keyGap: KEY_GAP, shareKeys: false });

/** The notation rows sit in the free places of the last line row: allowed, and every one of them fits there. */
export function keysShareRow(net: MetroNetwork, cols: number, rows: LegendRows): boolean {
  const n = net.lines.length;
  const keys = legendKeys(net).length;
  return rows.shareKeys && n > 0 && keys > 0 && keys <= Math.ceil(n / cols) * cols - n;
}

/** A notation row of the legend: what a mark on the map means (PRD R12; OPEN D1, D4). */
export type LegendKey = 'interchange' | 'passage' | 'intercity';

/**
 * Notation rows for the marks this map draws: interchanges whenever a station has the interchange mark (every
 * shared station has it), transfer passages and intercity rails whenever the map has one.
 */
export function legendKeys(net: MetroNetwork): LegendKey[] {
  const keys: LegendKey[] = [];
  if (net.stations.some((s) => s.interchange)) keys.push('interchange');
  if (net.transfers.length) keys.push('passage');
  if (net.intercity.length) keys.push('intercity');
  return keys;
}

/** `text` cut at the end with an ellipsis so it draws within `width` at `size` px. */
function fitEnd(text: string, width: number, size: number): string {
  if (textAdvance(text, size) <= width) return text;
  const chars = [...text];
  while (chars.length > 1 && textAdvance(`${chars.join('')}\u2026`, size) > width) chars.pop();
  return `${chars.join('')}\u2026`;
}

/** `text` with its middle cut so that its last `tail` characters stay and it draws within `width`. */
function fitMiddle(text: string, tail: number, width: number, size: number): string {
  const chars = [...text];
  const end = chars.slice(-tail).join('');
  const head = chars.slice(0, -tail);
  while (head.length > 1 && textAdvance(`${head.join('')}\u2026${end}`, size) > width) head.pop();
  return `${head.join('')}\u2026${end}`;
}

/**
 * Legend names: the drawn line names (`lineLabels`) fitted to the row width. Names cut at the end that would read
 * alike keep their endings instead, and a number is the last resort, so the legend never shows one name twice.
 */
export function legendNames(net: MetroNetwork, width = LEGEND_TEXT_W, size = LEGEND_FONT): Map<LineId, string> {
  const full = lineLabels(net);
  const shown = new Map([...full].map(([id, name]) => [id, fitEnd(name, width, size)]));
  const groups = new Map<string, LineId[]>();
  for (const [id, s] of shown) groups.set(s, [...(groups.get(s) ?? []), id]);
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    const longest = Math.max(...ids.map((id) => [...full.get(id)!].length));
    for (let tail = 2; tail < longest; tail++) {
      const tried = ids.map((id) => fitMiddle(full.get(id)!, Math.min(tail, [...full.get(id)!].length - 1), width, size));
      if (new Set(tried).size === ids.length && tried.every((x) => textAdvance(x, size) <= width)) {
        ids.forEach((id, i) => shown.set(id, tried[i]));
        break;
      }
    }
  }
  // Last resort: a number at the end of a name the legend would still show twice.
  const taken = new Set<string>();
  for (const [id, s] of shown) {
    let name = s;
    for (let nth = 2; taken.has(name); nth++) {
      const tag = imageCopy.lineName('', 0, nth);
      name = `${fitEnd(full.get(id)!, width - textAdvance(tag, size), size)}${tag}`;
    }
    taken.add(name);
    shown.set(id, name);
  }
  return shown;
}

/** Room under the legend's last baseline for its descenders, in legend units (diff DF3: the rule follows close under it). */
export const LEGEND_DESCENT = 6;

/** Baseline of the legend's last row below its top, in `cols` columns (title at 4, rows placed by `rows`). */
export function legendLastBaseline(net: MetroNetwork, cols: number, rows: LegendRows = HEAD_ROWS): number {
  const lineRows = Math.ceil(net.lines.length / cols);
  const keys = legendKeys(net).length;
  const lastLine = rows.first + (lineRows - 1) * rows.step;
  if (!keys || keysShareRow(net, cols, rows)) return lastLine;
  return lastLine + rows.step + rows.keyGap + (Math.ceil(keys / cols) - 1) * rows.step;
}

/** One notation row: the mark drawn in the swatch place (26 wide, centred 4 above the baseline y) and its name. */
function pushKey(out: string[], key: LegendKey, t: MapTheme, x: number, y: number, copy: ImageCopy): void {
  const cy = y - 4;
  out.push(`<g class="lg-key" data-key="${key}">`);
  if (key === 'interchange') {
    out.push(`<circle cx="${x + 13}" cy="${cy}" r="${INTERCHANGE_R}" fill="${t.station}" stroke="${t.ink}" stroke-width="${RING}"/>`);
  } else if (key === 'passage') {
    const d = `M${x + 5} ${cy}L${x + 21} ${cy}`;
    out.push(`<path d="${d}" fill="none" stroke="${t.passage}" stroke-width="10" stroke-linecap="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${t.station}" stroke-width="5" stroke-linecap="round"/>`);
  } else {
    const d = `M${x + 3} ${cy}L${x + 23} ${cy}`;
    out.push(`<path d="${d}" fill="none" stroke="${t.rail}" stroke-width="7" stroke-linecap="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${t.bg}" stroke-width="2.5" stroke-dasharray="7 6" stroke-linecap="butt"/>`);
  }
  out.push(`<text x="${x + 36}" y="${y}" font-size="${LEGEND_FONT}" fill="${t.ink}">${esc(copy.keys[key])}</text>`);
  out.push('</g>');
}

/** Room a legend row takes before its name: the swatch or mark (26) and the gap after it (10). */
const LEGEND_LEAD = 36;
/** Space after the widest name of a legend column. */
const LEGEND_TRAIL = 24;

/** Legend column width that fits the widest row this map shows, at most `LEGEND_COL`. */
export function legendColumn(net: MetroNetwork, copy: ImageCopy = imageCopy): number {
  const rows = [...legendNames(net).values(), ...legendKeys(net).map((k) => copy.keys[k])];
  const widest = Math.max(0, ...rows.map((r) => textAdvance(r, LEGEND_FONT)));
  return Math.min(LEGEND_COL, Math.ceil(LEGEND_LEAD + widest + LEGEND_TRAIL));
}

/**
 * Pushes the legend: its title at (x, top + 4), one row per line, then one row per notation mark the map draws.
 * `hitAreas` adds the transparent row rectangles the page uses for hover; exported images leave them out (SYSTEM §4-6).
 * Columns are `colW` apart; line names are fitted to `nameW`. `rows` places the rows (the head's by default); with
 * `shareKeys` the notation rows take the free places of the last line row when they all fit there (diff DF16).
 */
export function pushLegend(
  out: string[],
  net: MetroNetwork,
  t: MapTheme,
  x0: number,
  top: number,
  cols: number,
  hitAreas: boolean,
  colW = LEGEND_COL,
  copy: ImageCopy = imageCopy,
  nameW = LEGEND_TEXT_W,
  rows: LegendRows = HEAD_ROWS,
): void {
  out.push(`<text x="${x0}" y="${top + 4}" font-size="12" font-weight="700" fill="${t.muted}">${esc(copy.legend)}</text>`);
  const names = legendNames(net, nameW);
  const place = (slot: number, rowTop: number) => ({ x: x0 + (slot % cols) * colW, y: rowTop + Math.floor(slot / cols) * rows.step });
  net.lines.forEach((l, i) => {
    const { x, y } = place(i, top + rows.first);
    out.push(`<g class="lg" data-line="${l.id}">`);
    if (hitAreas) out.push(`<rect x="${x}" y="${y - 16}" width="${colW - 12}" height="22" fill="transparent"/>`);
    out.push(`<rect x="${x}" y="${y - 7}" width="26" height="7" rx="3.5" fill="${lineColor(l.index, t)}"/>`);
    out.push(`<text x="${x + LEGEND_LEAD}" y="${y}" font-size="${LEGEND_FONT}" fill="${t.ink}">${esc(names.get(l.id)!)}</text>`);
    out.push('</g>');
  });
  const n = net.lines.length;
  const share = keysShareRow(net, cols, rows);
  const keyTop = top + rows.first + Math.ceil(n / cols) * rows.step + rows.keyGap;
  legendKeys(net).forEach((key, i) => {
    const { x, y } = share ? place(n + i, top + rows.first) : place(i, keyTop);
    pushKey(out, key, t, x, y, copy);
  });
}

// ---- image head (PRD R12, R28; SYSTEM §4-6 v3; Figma 152:889 노선도 그림 and 153:2138 포스터) ----

/** Text sizes and gaps of an image head, in the units of the image it is drawn on. Lines are 1.5 times their size. */
export interface HeadStyle {
  /** Repository name, bold. */
  repo: number;
  /** Branch, last commit and stats lines. */
  meta: number;
  /** `Metrository`, bold. */
  brand: number;
  slogan: number;
  /** Between the lines of one column. */
  lineGap: number;
  /** Between the head's columns: the text on the left, the legend, the brand on the right. */
  colGap: number;
  /** Between the brand column and a legend that starts under it. */
  rowGap: number;
  /** Scale of the legend drawing (title 12, rows 13 in columns of `LEGEND_COL`). */
  legendScale: number;
  /** Thickness of the solid rules above and below the head (diff DF3, the Seoul metro map head); 0 draws none. */
  rule: number;
  /** Between a rule and the head's text. */
  ruleGap: number;
}

/**
 * Head of the map image (Figma 152:889): name 14 bold, other lines 12, gaps 2 inside a column, 16 and 6 between.
 * Rules 4 thick (map lines are 6 wide with 2.6 station rings, city outlines 1), 6 from the text (diff DF3).
 */
export const MAP_HEAD: HeadStyle = Object.freeze({ repo: 14, meta: 12, brand: 12, slogan: 12, lineGap: 2, colGap: 16, rowGap: 6, legendScale: 1, rule: 4, ruleGap: 6 });

/** One line of the head's left column. */
export interface HeadLine {
  /** Class of the text element: `hd-repo`, `hd-branch`, `hd-date` or `hd-stats`. */
  cls: string;
  text: string;
}

const LINE_HEIGHT = 1.5;

/** Baseline of a line of text at `size` whose line box (1.5 times the size) starts at `top`. */
export const lineBaseline = (top: number, size: number) => top + (size * LINE_HEIGHT) / 2 + size * 0.35;

/** Font size that keeps `text` within `width`, never above `size` (widths measured for the map font, OPEN YT-10). */
export function fitSize(text: string, size: number, width: number, bold: boolean): number {
  const w = textAdvance(text, 1, bold);
  return w > 0 ? Math.min(size, width / w) : size;
}

/** A full commit sha: a growth snapshot's ref (M1 `fetchSnapshotSources`). */
const COMMIT_SHA = /^[0-9a-f]{40}$/i;

/**
 * The left column: the repository name, then the branch, (poster) last commit and stats; empty lines are left out.
 * A growth snapshot's ref is its commit, shown as the short sha.
 */
export function headLines(net: MetroNetwork, report: Pick<ReductionReport, 'files' | 'stations' | 'lines'>, date: string | null = null, copy: ImageCopy = imageCopy): HeadLine[] {
  const lines: HeadLine[] = [{ cls: 'hd-repo', text: `${net.meta.owner}/${net.meta.name}` }];
  const ref = COMMIT_SHA.test(net.meta.ref) ? net.meta.ref.slice(0, 7) : net.meta.ref;
  if (ref) lines.push({ cls: 'hd-branch', text: ref });
  if (date) lines.push({ cls: 'hd-date', text: copy.lastCommit(date) });
  lines.push({ cls: 'hd-stats', text: copy.stats(report.files, report.stations, report.lines) });
  return lines;
}

const sizeOf = (line: HeadLine, s: HeadStyle) => (line.cls === 'hd-repo' ? s.repo : s.meta);
const columnHeight = (sizes: number[], gap: number) => sizes.reduce((h, z) => h + z * LINE_HEIGHT, 0) + Math.max(0, sizes.length - 1) * gap;
const rightWidth = (s: HeadStyle, copy: ImageCopy) => Math.max(textAdvance(copy.brand, s.brand, true), textAdvance(copy.slogan, s.slogan));
const leftWidth = (lines: HeadLine[], s: HeadStyle) => Math.max(...lines.map((l) => textAdvance(l.text, sizeOf(l, s), l.cls === 'hd-repo')));

/** Narrowest head that keeps every line at its size with one legend column between the two text columns (Figma). */
export function headMinWidth(net: MetroNetwork, lines: HeadLine[], s: HeadStyle, legend: boolean, copy: ImageCopy = imageCopy): number {
  const legendW = legend && net.lines.length ? legendColumn(net, copy) * s.legendScale + s.colGap : 0;
  return leftWidth(lines, s) + s.colGap + legendW + rightWidth(s, copy);
}

/** A solid rule (diff DF3) across (x, width) from `top` down, in the theme's primary text ink. */
export function pushRule(out: string[], t: MapTheme, x: number, top: number, width: number, thickness: number): void {
  out.push(`<rect class="hd-rule" x="${f(x)}" y="${f(top)}" width="${f(width)}" height="${f(thickness)}" fill="${t.ink}"/>`);
}

/**
 * Pushes an image head into the box (x, top, width) and returns its height. A solid rule runs across the box above and
 * below the head (diff DF3). Left: the repository name over the other lines. Right, right-aligned: `Metrository` over
 * the slogan. The legend sits beside the left column: between the two columns when a legend column fits there (Figma),
 * else under the right column out to the right edge, whichever makes the head shorter. Lines too long for the box
 * shrink to fit it.
 */
export function pushHead(
  out: string[],
  net: MetroNetwork,
  t: MapTheme,
  lines: HeadLine[],
  s: HeadStyle,
  x: number,
  top: number,
  width: number,
  legend: boolean,
  hitAreas: boolean,
  copy: ImageCopy = imageCopy,
): number {
  const ruled = s.rule > 0;
  if (ruled) pushRule(out, t, x, top, width, s.rule);
  const textTop = ruled ? top + s.rule + s.ruleGap : top;
  const textH = pushHeadText(out, net, t, lines, s, x, textTop, width, legend, hitAreas, copy);
  if (!ruled) return textH;
  pushRule(out, t, x, textTop + textH + s.ruleGap, width, s.rule);
  return textTop + textH + s.ruleGap + s.rule - top;
}

/** The head between its rules: both text columns and the legend, from `top`; returns their height. */
function pushHeadText(
  out: string[],
  net: MetroNetwork,
  t: MapTheme,
  lines: HeadLine[],
  s: HeadStyle,
  x: number,
  top: number,
  width: number,
  legend: boolean,
  hitAreas: boolean,
  copy: ImageCopy,
): number {
  const showLegend = legend && net.lines.length > 0;
  const colW = showLegend ? legendColumn(net, copy) : LEGEND_COL;
  const colPx = colW * s.legendScale;
  const rightW = rightWidth(s, copy);
  // The left column leaves room for the right column and, under it, for one legend column.
  const leftMax = Math.max(0, Math.min(width - rightW - s.colGap, showLegend ? width - colPx - s.colGap : Infinity));
  const sizes = lines.map((l) => fitSize(l.text, sizeOf(l, s), leftMax, l.cls === 'hd-repo'));
  const leftW = Math.min(leftWidth(lines, s), leftMax);

  let y = top;
  lines.forEach((l, i) => {
    const bold = l.cls === 'hd-repo';
    out.push(`<text class="${l.cls}" x="${f(x)}" y="${f(lineBaseline(y, sizes[i]))}" font-size="${f(sizes[i])}"${bold ? ' font-weight="700"' : ''} fill="${bold ? t.ink : t.muted}">${esc(l.text)}</text>`);
    y += sizes[i] * LINE_HEIGHT + s.lineGap;
  });
  const leftH = columnHeight(sizes, s.lineGap);

  const right = x + width;
  out.push(`<text class="hd-brand" x="${f(right)}" y="${f(lineBaseline(top, s.brand))}" font-size="${f(s.brand)}" font-weight="700" text-anchor="end" fill="${t.ink}">${esc(copy.brand)}</text>`);
  const sloganTop = top + s.brand * LINE_HEIGHT + s.lineGap;
  out.push(`<text class="hd-slogan" x="${f(right)}" y="${f(lineBaseline(sloganTop, s.slogan))}" font-size="${f(s.slogan)}" text-anchor="end" fill="${t.muted}">${esc(copy.slogan)}</text>`);
  const rightH = columnHeight([s.brand, s.slogan], s.lineGap);
  if (!showLegend) return Math.max(leftH, rightH);

  // Legend: the two places it may take, each with as many columns as fit. Beside, its title sits just under the
  // repository name's baseline, so the name stays the first line of the head; under, it starts below the slogan.
  const k = s.legendScale;
  const legendX = x + leftW + s.colGap;
  const beside = right - rightW - s.colGap - legendX;
  const under = right - legendX;
  const place = (room: number, titleY: number) => {
    const cols = Math.max(1, Math.min(Math.floor(room / colPx), Math.max(net.lines.length, legendKeys(net).length)));
    const at = titleY - LEGEND_TITLE * k;
    return { cols, at, bottom: at + (legendLastBaseline(net, cols) + LEGEND_DESCENT) * k };
  };
  const options = [
    ...(beside >= colPx ? [place(beside, lineBaseline(top, sizes[0]) + s.lineGap)] : []),
    place(under, top + rightH + s.rowGap + LEGEND_CAP * k),
  ];
  const best = options.reduce((a, b) => (b.bottom < a.bottom ? b : a));
  out.push(`<g class="hd-legend" transform="translate(${f(legendX)} ${f(best.at)})${k === 1 ? '' : ` scale(${Math.round(k * 1000) / 1000})`}">`);
  pushLegend(out, net, t, 0, 0, best.cols, hitAreas, colW, copy);
  out.push('</g>');
  return Math.max(leftH, rightH, best.bottom - top);
}

/** Baseline of the legend title below the top of the legend (`pushLegend` draws it at top + 4). */
export const LEGEND_TITLE = 4;
/** Room above the legend title's baseline for its 12 px letters. */
export const LEGEND_CAP = 12;

/** Canvas size for content of size w x h at the chosen map aspect. Landscape is exactly 3:2, square 1:1. */
export function aspectCanvas(w: number, h: number, aspect: MapAspect): { width: number; height: number } {
  if (aspect === 'landscape') {
    const k = Math.ceil(Math.max(w / 3, h / 2));
    return { width: 3 * k, height: 2 * k };
  }
  if (aspect === 'square') {
    const s = Math.max(w, h);
    return { width: s, height: s };
  }
  return { width: w, height: h };
}

/**
 * A repository's reference frame for the map image (diff DF18 over DF9): the size of the first map drawn for the
 * repository, with whatever settings that draw used (automatic compression included), enlarged by `FRAME_MARGIN`. A
 * smaller drawing sits in the middle of it; a larger one grows it, and the grown frame is the next draw's basis, so it
 * never shrinks. null keeps the image at its drawing's size (Linear Town, growth snapshots).
 */
export interface MapFrame {
  width: number;
  height: number;
}

/**
 * How much larger than the first map's image the frame is (diff DF18: a small margin, so the first map nearly fills
 * it). hono's first map (compressed to 7 lines) keeps 8 and 9 lines inside 1.05 (796 and 874 wide against 846, 858
 * and 872 high against 1034); 10 lines and more grow the frame.
 */
export const FRAME_MARGIN = 1.05;

export interface MapRenderOptions {
  /** Map aspect of the canvas; the content keeps its size and sits in the middle. Default `auto`. */
  aspect?: MapAspect;
  /** Transparent hover rectangles for the page. Default true; exported images pass false. */
  hitAreas?: boolean;
  /** Reference frame of the repository (diff DF18); absent or null, the image takes the drawing's size. */
  frame?: MapFrame | null;
  /** Image copy of the chosen image language (diff DF11); English by default. */
  copy?: ImageCopy;
}

// Map image layout (Figma 152:889): padding 16, the head, a gap of 8, then the map with room for its outer labels.
const MAP_PAD = 16;
const MAP_HEAD_GAP = 8;
const MAP_INSET = 24;
/** Narrowest map image. */
const MAP_MIN_WIDTH = 720;

/** Width and height of the map image of `layout` without a frame: the drawing's own size (auto aspect). */
export function mapImageSize(layout: MetroLayout, cfg: RenderConfig, report: ReductionReport, copy: ImageCopy = imageCopy): MapFrame {
  const t = THEMES[cfg.theme] ?? THEMES.paper;
  const net = layout.network;
  const { bounds } = layout;
  const mapW = Math.max(0, bounds.maxX - bounds.minX);
  const mapH = Math.max(0, bounds.maxY - bounds.minY);
  const lines = headLines(net, report, null, copy);
  const width = Math.max(Math.ceil(mapW + 2 * (MAP_PAD + MAP_INSET)), MAP_MIN_WIDTH, Math.ceil(2 * MAP_PAD + headMinWidth(net, lines, MAP_HEAD, cfg.showLegend, copy)));
  const headH = pushHead([], net, t, lines, MAP_HEAD, MAP_PAD, MAP_PAD, width - 2 * MAP_PAD, cfg.showLegend, false, copy);
  return { width, height: Math.ceil(MAP_PAD + headH + MAP_HEAD_GAP + MAP_INSET + mapH + MAP_INSET + MAP_PAD) };
}

/**
 * The reference frame of a map image (diff DF18). Without a basis (the repository's first draw) it is the image of
 * `layout` times `FRAME_MARGIN`; with the frame the repository has so far it is that frame, grown on each axis just
 * enough to hold this image, never smaller. English sizes, so both image languages share it.
 */
export function mapFrame(layout: MetroLayout, cfg: RenderConfig, report: ReductionReport, basis: MapFrame | null = null): MapFrame {
  const own = mapImageSize(layout, cfg, report);
  if (basis) return { width: Math.max(basis.width, own.width), height: Math.max(basis.height, own.height) };
  return { width: Math.ceil(own.width * FRAME_MARGIN), height: Math.ceil(own.height * FRAME_MARGIN) };
}

/**
 * Stage: the map-only image as a self-contained SVG string — the head (repository, branch, stats and legend on the
 * left, `Metrository` and the slogan on the right, PRD R12) between two rules (diff DF3) over the map. No type line.
 * With a frame (diff DF18) the image is at least the frame's size: the head spans its width and the map sits in the
 * middle of the room under the head.
 * The page shows this string, drawn again with the screen language's copy for a Korean screen (diff DF13, `screenSvg`);
 * the map-only download is the same drawing at the chosen aspect without hit areas, in the image language.
 */
export function renderSvg(layout: MetroLayout, cfg: RenderConfig, report: ReductionReport, opts: MapRenderOptions = {}): string {
  const { aspect = 'auto', hitAreas = true, frame = null, copy = imageCopy } = opts;
  const t = THEMES[cfg.theme] ?? THEMES.paper;
  const net = layout.network;
  const { bounds } = layout;
  const mapW = Math.max(0, bounds.maxX - bounds.minX);
  const mapH = Math.max(0, bounds.maxY - bounds.minY);
  const lines = headLines(net, report, null, copy);
  const own = Math.max(Math.ceil(mapW + 2 * (MAP_PAD + MAP_INSET)), MAP_MIN_WIDTH, Math.ceil(2 * MAP_PAD + headMinWidth(net, lines, MAP_HEAD, cfg.showLegend, copy)));
  const width = frame ? Math.max(own, frame.width) : own;
  const head: string[] = [];
  const headH = pushHead(head, net, t, lines, MAP_HEAD, MAP_PAD, MAP_PAD, width - 2 * MAP_PAD, cfg.showLegend, hitAreas, copy);
  const mapTop = MAP_PAD + headH + MAP_HEAD_GAP + MAP_INSET;
  const need = Math.ceil(mapTop + mapH + MAP_INSET + MAP_PAD);
  const height = frame ? Math.max(need, frame.height) : need;
  const ox = (width - mapW) / 2 - bounds.minX;
  const oy = mapTop + (height - need) / 2 - bounds.minY;
  const canvas = aspectCanvas(width, height, aspect);
  const shifted = canvas.width !== width || canvas.height !== height;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" font-family="${esc(FONT)}">`,
  );
  out.push(`<rect width="${canvas.width}" height="${canvas.height}" fill="${t.bg}"/>`);
  if (shifted) out.push(`<g transform="translate(${f((canvas.width - width) / 2)} ${f((canvas.height - height) / 2)})">`);
  out.push(...head);
  pushMapBody(out, layout, t, cfg.showLabels, ox, oy);
  if (shifted) out.push('</g>');
  out.push('</svg>');
  return out.join('\n');
}
