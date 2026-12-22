// One card of the strip of imaginary maps (PRD R20, R30; SYSTEM §1 StripArt, §4-6 v3; OPEN YT-17).
// A small metro map without a single word: city areas, intercity rails, transfer passages, lines and stations.
// The build script `scripts/strip.ts` draws five synthetic maps with this and stores the strings in M9; the app
// never calls it at run time.
import { tokens, type MapTheme } from '../design/tokens';
import type { MetroLayout, Point } from '../ir/types';
import { INTERCHANGE_R, LINE_GAP, LINE_WIDTH, RING, STATION_R, f, offsetPolyline } from './render';

/**
 * Card size in px: one card of the complexity slot's row as Figma 153:1876 draws it (792-wide slot, five cards,
 * 8 px gaps, the marker column): 132 × 72. The screen and the poster scale the card through its viewBox.
 */
export const STRIP_CARD = { width: 132, height: 72 } as const;
/** Corner radius of a card (Figma: `radius/xs`). */
export const STRIP_RADIUS = tokens.light['radius/xs'];
/** Space kept clear between the map and the card edge. */
export const STRIP_PAD = 6;

/** Colours a card is drawn with: a map theme and its line set, in line-index order. */
export interface StripInk {
  readonly theme: MapTheme;
  readonly lines: readonly string[];
}

/**
 * Lines and stations are drawn twice as heavy as the map's own scale gives, so the simplest card reads like the
 * Identity pictures (2 px lines in a 72 px tile) rather than a hairline sketch.
 */
const CARD_WEIGHT = 2;
/**
 * Smallest drawn sizes, in card px. The map shrinks as a whole to fit the card, so a map of many stations gets
 * thin lines and small dots; these floors keep the densest card readable as lines rather than a haze.
 */
const MIN_LINE = 0.7;
const MIN_STATION = 0.55;

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The extent of what a card draws: stations, routed edges and city areas. Label boxes are left out. */
function drawnBounds(layout: MetroLayout): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const take = (x: number, y: number) => {
    b.minX = Math.min(b.minX, x);
    b.minY = Math.min(b.minY, y);
    b.maxX = Math.max(b.maxX, x);
    b.maxY = Math.max(b.maxY, y);
  };
  for (const p of Object.values(layout.positions)) take(p.x, p.y);
  for (const e of layout.edges) for (const p of e.grid) take(p.x * layout.cell, p.y * layout.cell);
  for (const c of layout.cities) {
    take(c.x, c.y);
    take(c.x + c.width, c.y + c.height);
  }
  if (b.minX > b.maxX) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return b;
}

const pathD = (pts: Point[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(p.x)} ${f(p.y)}`).join('');

/**
 * The card as a self-contained SVG string: a background in the theme's map colour with rounded corners, and the
 * whole map scaled to fit inside a pad and centred. No text, title or label: nothing on a card needs translating.
 * Same layout and ink, same string.
 */
export function renderStripCard(layout: MetroLayout, ink: StripInk): string {
  const { width: W, height: H } = STRIP_CARD;
  const t = ink.theme;
  const net = layout.network;
  const box = drawnBounds(layout);
  const w = Math.max(1, box.maxX - box.minX);
  const h = Math.max(1, box.maxY - box.minY);
  const k = Math.min((W - 2 * STRIP_PAD) / w, (H - 2 * STRIP_PAD) / h);
  const ox = (W - w * k) / 2 - box.minX * k;
  const oy = (H - h * k) / 2 - box.minY * k;
  const at = (p: Point): Point => ({ x: p.x * k + ox, y: p.y * k + oy });
  const grid = (pts: Point[]) => pts.map((p) => at({ x: p.x * layout.cell, y: p.y * layout.cell }));

  const weight = k * CARD_WEIGHT;
  const lineW = Math.max(MIN_LINE, LINE_WIDTH * weight);
  const gap = lineW * (LINE_GAP / LINE_WIDTH);
  const ring = lineW * (RING / LINE_WIDTH);
  const stationR = Math.max(MIN_STATION, STATION_R * weight);
  const lineIndex = new Map(net.lines.map((l) => [l.id, l.index]));
  const color = (index: number) => ink.lines[index % ink.lines.length];

  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<rect width="${W}" height="${H}" rx="${STRIP_RADIUS}" fill="${t.bg}"/>`);

  for (const c of layout.cities) {
    const p = at({ x: c.x, y: c.y });
    out.push(`<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(c.width * k)}" height="${f(c.height * k)}" rx="${f(Math.min(14 * k, 3))}" fill="${t.city}"/>`);
  }
  for (const e of layout.edges.filter((e) => e.intercity)) {
    out.push(`<path d="${pathD(grid(e.grid))}" fill="none" stroke="${t.rail}" stroke-width="${f(lineW)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  for (const e of layout.edges.filter((e) => e.transfer)) {
    out.push(`<path d="${pathD(grid(e.grid))}" fill="none" stroke="${t.passage}" stroke-width="${f(lineW)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // One path per line; lines sharing a piece of track run side by side, as on the full map.
  const perLine = new Map<string, string[]>();
  for (const e of layout.edges) {
    if (e.transfer || e.intercity) continue;
    const ordered = [...e.lines].sort((a, b) => lineIndex.get(a)! - lineIndex.get(b)!);
    ordered.forEach((lid, i) => {
      const pts = offsetPolyline(grid(e.grid), (i - (ordered.length - 1) / 2) * gap);
      perLine.set(lid, [...(perLine.get(lid) ?? []), pathD(pts)]);
    });
  }
  for (const l of net.lines) {
    const ds = perLine.get(l.id);
    if (!ds) continue;
    out.push(`<path d="${ds.join('')}" fill="none" stroke="${color(l.index)}" stroke-width="${f(lineW)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // Interchanges ringed in ink and a little larger, other stations ringed in their line colour.
  for (const s of net.stations) {
    const p = at(layout.positions[s.id]);
    if (s.interchange) {
      const r = Math.max(stationR * 1.25, INTERCHANGE_R * weight);
      out.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(r)}" fill="${t.station}" stroke="${t.ink}" stroke-width="${f(ring)}"/>`);
    } else {
      out.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(stationR)}" fill="${t.station}" stroke="${color(lineIndex.get(s.homeLine) ?? 0)}" stroke-width="${f(ring)}"/>`);
    }
  }
  out.push('</svg>');
  return out.join('');
}
