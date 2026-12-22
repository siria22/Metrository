import { imageCopy } from '../design/copy';
import { tokens, type MapTheme } from '../design/tokens';
import type { RenderConfig } from '../ir/config';
import type { RepositoryIdentity } from '../identity';
import type { MetroLayout, MetroNetwork, Point, ReductionReport } from '../ir/types';
import { LABEL_FONT, textWidth } from '../pipeline/layout';

// Colours come only from the token file (PRD AC7-2).
export const LINE_COLORS = tokens.palette.lines;

export const THEMES = tokens.palette.map;

/** System font stack only; no font is embedded in the SVG (OPEN D19, RISKS K7). */
export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** Map aspect of the map-only image (SYSTEM §1 ArtOptions.aspect): the map's own shape, 3:2 or 1:1. */
export type MapAspect = 'auto' | 'landscape' | 'square';

export const f = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function lineColor(index: number): string {
  return LINE_COLORS[index % LINE_COLORS.length];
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
  const lineWidth = 6;
  const gap = lineWidth + 1;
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
      `<path class="ln" data-line="${l.id}" d="${ds.join('')}" fill="none" stroke="${lineColor(l.index)}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"><title>${esc(imageCopy.lineName(l.name, l.nameExtra))}</title></path>`,
    );
  }

  // Stations.
  for (const s of net.stations) {
    const p = layout.positions[s.id];
    if (s.interchange) {
      const r = 6.5 + 2 * (s.lines.length - 1);
      out.push(`<circle class="st-x" data-lines="${tag(s.lines)}" cx="${f(p.x)}" cy="${f(p.y)}" r="${f(r)}" fill="${t.station}" stroke="${t.ink}" stroke-width="2.6"/>`);
    } else {
      out.push(
        `<circle class="st" data-lines="${tag(s.lines)}" cx="${f(p.x)}" cy="${f(p.y)}" r="4.4" fill="${t.station}" stroke="${lineColor(lineIndex.get(s.homeLine) ?? 0)}" stroke-width="2.6"/>`,
      );
    }
  }

  // Labels with a halo in the background colour.
  if (showLabels) {
    for (const l of layout.labels) {
      const s = byId.get(l.station)!;
      out.push(
        `<text class="lb" data-lines="${tag(s.lines)}" x="${f(l.textX)}" y="${f(l.textY)}" font-size="${LABEL_FONT}" font-weight="${s.interchange ? 700 : 500}" text-anchor="${l.anchor}" fill="${t.ink}" stroke="${t.bg}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(s.label)}</text>`,
      );
    }
  }
  out.push('</g>');
}

/** Width of one legend column. */
export const LEGEND_COL = 210;

/** Height of the legend for `lines` lines in `cols` columns (0 when there is nothing to list). */
export function legendHeight(lines: number, cols: number): number {
  return lines ? 40 + Math.ceil(lines / cols) * 24 : 0;
}

/**
 * Pushes the legend: its title at (x, top + 4) and one row per line below.
 * `hitAreas` adds the transparent row rectangles the page uses for hover; exported images leave them out (SYSTEM §4-6).
 */
export function pushLegend(out: string[], net: MetroNetwork, t: MapTheme, x0: number, top: number, cols: number, hitAreas: boolean): void {
  out.push(`<text x="${x0}" y="${top + 4}" font-size="12" font-weight="700" fill="${t.muted}">${esc(imageCopy.legend)}</text>`);
  net.lines.forEach((l, i) => {
    const x = x0 + (i % cols) * LEGEND_COL;
    const y = top + 26 + Math.floor(i / cols) * 24;
    const name = imageCopy.lineName(l.name, l.nameExtra);
    const maxChars = Math.floor((LEGEND_COL - 44) / (textWidth('a', 13) || 7));
    const shown = name.length > maxChars ? `${name.slice(0, maxChars - 1)}…` : name;
    out.push(`<g class="lg" data-line="${l.id}">`);
    if (hitAreas) out.push(`<rect x="${x}" y="${y - 16}" width="${LEGEND_COL - 12}" height="22" fill="transparent"/>`);
    out.push(`<rect x="${x}" y="${y - 7}" width="26" height="7" rx="3.5" fill="${lineColor(l.index)}"/>`);
    out.push(`<text x="${x + 36}" y="${y}" font-size="13" fill="${t.ink}">${esc(shown)}</text>`);
    out.push('</g>');
  });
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
  const legendH = cfg.showLegend ? legendHeight(net.lines.length, cols) : 0;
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
