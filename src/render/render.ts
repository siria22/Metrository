import { imageCopy } from '../design/copy';
import { MAP_FONT, textAdvance } from '../design/font';
import { tokens, type MapTheme } from '../design/tokens';
import type { RenderConfig } from '../ir/config';
import type { RepositoryIdentity } from '../identity';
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
const LEGEND_FONT = 13;
/** Space between the line rows and the notation rows. */
const KEY_GAP = 8;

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

/** Height of the legend of `net` in `cols` columns: title, line rows, then notation rows (0 when there is nothing to list). */
export function legendHeight(net: MetroNetwork, cols: number): number {
  if (!net.lines.length) return 0;
  const keys = legendKeys(net).length;
  return 40 + Math.ceil(net.lines.length / cols) * 24 + (keys ? KEY_GAP + Math.ceil(keys / cols) * 24 : 0);
}

/** One notation row: the mark drawn in the swatch place (26 wide, centred 4 above the baseline y) and its name. */
function pushKey(out: string[], key: LegendKey, t: MapTheme, x: number, y: number): void {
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
  out.push(`<text x="${x + 36}" y="${y}" font-size="${LEGEND_FONT}" fill="${t.ink}">${esc(imageCopy.keys[key])}</text>`);
  out.push('</g>');
}

/**
 * Pushes the legend: its title at (x, top + 4), one row per line, then one row per notation mark the map draws.
 * `hitAreas` adds the transparent row rectangles the page uses for hover; exported images leave them out (SYSTEM §4-6).
 */
export function pushLegend(out: string[], net: MetroNetwork, t: MapTheme, x0: number, top: number, cols: number, hitAreas: boolean): void {
  out.push(`<text x="${x0}" y="${top + 4}" font-size="12" font-weight="700" fill="${t.muted}">${esc(imageCopy.legend)}</text>`);
  const names = legendNames(net);
  net.lines.forEach((l, i) => {
    const x = x0 + (i % cols) * LEGEND_COL;
    const y = top + 26 + Math.floor(i / cols) * 24;
    out.push(`<g class="lg" data-line="${l.id}">`);
    if (hitAreas) out.push(`<rect x="${x}" y="${y - 16}" width="${LEGEND_COL - 12}" height="22" fill="transparent"/>`);
    out.push(`<rect x="${x}" y="${y - 7}" width="26" height="7" rx="3.5" fill="${lineColor(l.index, t)}"/>`);
    out.push(`<text x="${x + 36}" y="${y}" font-size="${LEGEND_FONT}" fill="${t.ink}">${esc(names.get(l.id)!)}</text>`);
    out.push('</g>');
  });
  const keyTop = top + 26 + Math.ceil(net.lines.length / cols) * 24 + KEY_GAP;
  legendKeys(net).forEach((key, i) => pushKey(out, key, t, x0 + (i % cols) * LEGEND_COL, keyTop + Math.floor(i / cols) * 24));
}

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

export interface MapRenderOptions {
  /** Map aspect of the canvas; the content keeps its size and sits in the middle. Default `auto`. */
  aspect?: MapAspect;
  /** Transparent hover rectangles for the page. Default true; exported images pass false. */
  hitAreas?: boolean;
}

/**
 * Stage: the map-only image as a self-contained SVG string — header, map and legend.
 * The page shows this string; the map-only download is the same drawing at the chosen aspect without hit areas.
 */
export function renderSvg(
  layout: MetroLayout,
  cfg: RenderConfig,
  report: ReductionReport,
  identity?: Pick<RepositoryIdentity, 'combined'> & { urban: string; scale: string },
  opts: MapRenderOptions = {},
): string {
  const { aspect = 'auto', hitAreas = true } = opts;
  const t = THEMES[cfg.theme] ?? THEMES.paper;
  const net = layout.network;
  const { bounds } = layout;
  const margin = 56;
  const headerH = 96;
  const mapW = Math.max(0, bounds.maxX - bounds.minX);
  const mapH = Math.max(0, bounds.maxY - bounds.minY);
  const width = Math.max(Math.ceil(mapW + 2 * margin), 720);
  const cols = Math.max(1, Math.floor((width - 2 * margin) / LEGEND_COL));
  const legendH = cfg.showLegend ? legendHeight(net, cols) : 0;
  const height = Math.ceil(headerH + mapH + 2 * margin + legendH);
  const ox = (width - mapW) / 2 - bounds.minX;
  const oy = headerH + margin - bounds.minY;
  const canvas = aspectCanvas(width, height, aspect);
  const shifted = canvas.width !== width || canvas.height !== height;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" font-family="${esc(FONT)}">`,
  );
  out.push(`<rect width="${canvas.width}" height="${canvas.height}" fill="${t.bg}"/>`);
  if (shifted) out.push(`<g transform="translate(${f((canvas.width - width) / 2)} ${f((canvas.height - height) / 2)})">`);

  // Header.
  const title = `${net.meta.owner}/${net.meta.name}`;
  out.push(`<text x="${margin}" y="${margin}" font-size="28" font-weight="700" fill="${t.ink}">${esc(title)}</text>`);
  out.push(`<text x="${margin}" y="${margin + 24}" font-size="13" fill="${t.muted}">${esc(imageCopy.slogan)}</text>`);
  if (identity)
    out.push(
      `<text class="identity" x="${margin}" y="${margin + 46}" font-size="13" font-weight="600" fill="${t.ink}">${esc(
        imageCopy.identity(identity.combined, identity.urban, identity.scale),
      )}</text>`,
    );
  out.push(
    `<text x="${width - margin}" y="${margin}" font-size="13" text-anchor="end" fill="${t.muted}">${esc(
      imageCopy.stats(report.files, report.stations, report.lines),
    )}</text>`,
  );
  out.push(`<text x="${width - margin}" y="${margin + 24}" font-size="13" text-anchor="end" fill="${t.muted}">${esc(imageCopy.brand)}</text>`);

  pushMapBody(out, layout, t, cfg.showLabels, ox, oy);

  // Legend.
  if (legendH) pushLegend(out, net, t, margin, headerH + mapH + 2 * margin, cols, hitAreas);
  if (shifted) out.push('</g>');
  out.push('</svg>');
  return out.join('\n');
}
