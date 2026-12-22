// M10 counters for PRD AC3-2 (SYSTEM §6). Pure functions over the v1 MetroLayout shape.
// Nothing here imports engine code, so the same file measures v1 (16d62d6) and v2.

export interface Pt {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The parts of a MetroLayout the counters read. v1 and v2 both produce this shape. */
export interface LayoutShape {
  cell: number;
  positions: Record<string, Pt>;
  edges: { a: string; b: string; lines: string[]; transfer: boolean; grid: Pt[]; intercity?: boolean }[];
  labels: (Box & { station: string })[];
  network: NetworkShape;
}

export interface NetworkShape {
  stations: { id: string; file: string; homeLine: string; lines: string[] }[];
  lines: { id: string; stations: string[] }[];
  cities: { id: string; lines: string[] }[];
}

/** Station marker diameter every count uses (PRD AC3-2 공통 조건, RISKS E3). Not read from the renderer. */
export const MARKER_DIAMETER = 16;

/** Below this a width, height or segment length counts as zero (float noise on touching boxes). */
const EPS = 1e-9;

/** Positive-area intersection. Boxes that only touch do not overlap. */
export function boxesOverlap(a: Box, b: Box): boolean {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > EPS && h > EPS;
}

/** Unordered label pairs whose boxes overlap (AC3-2 「이름표끼리 겹친 쌍의 수」). */
export function labelOverlapPairs(labels: Box[]): number {
  let n = 0;
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) if (boxesOverlap(labels[i], labels[j])) n++;
  return n;
}

const lerp = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** Liang–Barsky: the parameter range of p→q that lies in the closed box, or null. */
function clipToBox(p: Pt, q: Pt, b: Box): [number, number] | null {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, p.x - b.x],
    [dx, b.x + b.width - p.x],
    [-dy, p.y - b.y],
    [dy, b.y + b.height - p.y],
  ];
  for (const [pp, qq] of edges) {
    if (pp === 0) {
      if (qq < 0) return null;
      continue;
    }
    const r = qq / pp;
    if (pp < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** True when the straight piece p→q passes through the open interior of the box (running along an edge does not count). */
export function segmentCoversBox(p: Pt, q: Pt, b: Box): boolean {
  const c = clipToBox(p, q, b);
  if (!c) return false;
  const len = Math.hypot(q.x - p.x, q.y - p.y) * (c[1] - c[0]);
  if (len <= EPS) return false;
  // The clipped piece is convex-inside the box; its midpoint is interior unless the piece lies on the boundary.
  const m = lerp(p, q, (c[0] + c[1]) / 2);
  return m.x > b.x + EPS && m.x < b.x + b.width - EPS && m.y > b.y + EPS && m.y < b.y + b.height - EPS;
}

/** Parameter ranges of p→q that lie outside every disc. */
export function visibleIntervals(p: Pt, q: Pt, discs: { c: Pt; r: number }[]): [number, number][] {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const a = dx * dx + dy * dy;
  if (a <= EPS) return [];
  const hidden: [number, number][] = [];
  for (const { c, r } of discs) {
    const fx = p.x - c.x;
    const fy = p.y - c.y;
    const bb = 2 * (dx * fx + dy * fy);
    const cc = fx * fx + fy * fy - r * r;
    const disc = bb * bb - 4 * a * cc;
    if (disc <= 0) continue;
    const s = Math.sqrt(disc);
    const lo = Math.max(0, (-bb - s) / (2 * a));
    const hi = Math.min(1, (-bb + s) / (2 * a));
    if (hi > lo) hidden.push([lo, hi]);
  }
  hidden.sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  let t = 0;
  for (const [lo, hi] of hidden) {
    if (lo > t) out.push([t, lo]);
    t = Math.max(t, hi);
  }
  if (t < 1) out.push([t, 1]);
  return out;
}

/**
 * True when the box covers a visible part of the polyline. The first and last points are station centres;
 * the station markers there (diameter MARKER_DIAMETER) hide the rail under them.
 */
export function boxCoversRail(b: Box, pts: Pt[], markerDiameter = MARKER_DIAMETER): boolean {
  if (pts.length < 2) return false;
  const r = markerDiameter / 2;
  const discs = [
    { c: pts[0], r },
    { c: pts[pts.length - 1], r },
  ];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    for (const [t0, t1] of visibleIntervals(p, q, discs)) if (segmentCoversBox(lerp(p, q, t0), lerp(p, q, t1), b)) return true;
  }
  return false;
}

export type RailKind = 'line' | 'passage' | 'intercity';

/** Transfer passages and intercity rails are drawn edges but not line segments. */
export function railKind(e: LayoutShape['edges'][number]): RailKind {
  if (e.transfer) return 'passage';
  if (e.intercity) return 'intercity';
  return 'line';
}

/**
 * Label–rail pairs where the label covers the rail (AC3-2 「이름표가 노선 선분을 덮은 수」 for kind 'line').
 * One rail is one drawn station-to-station edge, however many lines share it.
 */
export function labelsOnRails(layout: LayoutShape, kind: RailKind = 'line'): number {
  const rails = layout.edges.filter((e) => railKind(e) === kind).map((e) => e.grid.map((g) => ({ x: g.x * layout.cell, y: g.y * layout.cell })));
  let n = 0;
  for (const l of layout.labels) for (const pts of rails) if (boxCoversRail(l, pts)) n++;
  return n;
}

/** Label–station pairs where a label covers the marker disc of a station other than its own. */
export function labelsOnMarkers(layout: LayoutShape, markerDiameter = MARKER_DIAMETER): number {
  const r = markerDiameter / 2;
  let n = 0;
  for (const l of layout.labels)
    for (const [id, c] of Object.entries(layout.positions)) {
      if (id === l.station) continue;
      const nx = Math.max(l.x, Math.min(c.x, l.x + l.width));
      const ny = Math.max(l.y, Math.min(c.y, l.y + l.height));
      if (Math.hypot(c.x - nx, c.y - ny) < r - EPS) n++;
    }
  return n;
}

/** Polyline length in grid cells; a diagonal step is sqrt 2. */
export function gridLength(grid: Pt[]): number {
  let s = 0;
  for (let i = 0; i + 1 < grid.length; i++) s += Math.hypot(grid[i + 1].x - grid[i].x, grid[i + 1].y - grid[i].y);
  return s;
}

/** Polyline length in whole grid steps; a diagonal step is 1. */
export function gridSteps(grid: Pt[]): number {
  let s = 0;
  for (let i = 0; i + 1 < grid.length; i++) s += Math.max(Math.abs(grid[i + 1].x - grid[i].x), Math.abs(grid[i + 1].y - grid[i].y));
  return s;
}

/** Grid lengths of every transfer passage on the map. */
export function passageLengths(layout: LayoutShape): number[] {
  return layout.edges.filter((e) => railKind(e) === 'passage').map((e) => gridLength(e.grid));
}

export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

/** Cities that hold two or more drawn lines (a line is drawn when it has a station). */
export function multiLineCities(network: NetworkShape): number {
  const drawn = new Set(network.lines.filter((l) => l.stations.length > 0).map((l) => l.id));
  return network.cities.filter((c) => new Set(c.lines.filter((l) => drawn.has(l))).size >= 2).length;
}

/** |A ∩ B| / |A ∪ B|; two empty sets count as identical. */
export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const A = new Set(a);
  const B = new Set(b);
  const union = new Set([...A, ...B]).size;
  if (!union) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / union;
}

/** Copy of v1 `rng` (src/ir/util.ts) so the dropped imports stay the same even if the engine's generator changes. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same input with each import dropped with probability `share` (v1 quality.ts trial `t` uses seed 9001 + t). */
export function dropImports<G extends { edges: unknown[] }>(raw: G, seed: number, share: number): G {
  const rand = rng(seed);
  return { ...raw, edges: raw.edges.filter(() => rand() >= share) };
}

/**
 * Selection stability with the protocol of v1 `selectionStability` (src/pipeline/quality.ts): `trials` runs, each
 * dropping `dropShare` of the imports with seed 9001 + trial, Jaccard of the station sets before and after, mean
 * over all trials. A trial whose run throws adds 0, as in v1. `stationsOf` redraws the map and returns its stations.
 */
export function selectionStability<G extends { edges: unknown[] }>(
  raw: G,
  stationsOf: (g: G) => string[],
  base: string[],
  trials = 3,
  dropShare = 0.02,
): number {
  let sum = 0;
  for (let t = 0; t < trials; t++) {
    let after: string[];
    try {
      after = stationsOf(dropImports(raw, 9001 + t, dropShare));
    } catch {
      continue;
    }
    sum += jaccard(base, after);
  }
  return sum / trials;
}
