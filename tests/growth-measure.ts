// AC5-2 measurer (SYSTEM §6 배치 이어받기, RISKS E2 우회 K4): how far stations present in two neighbouring
// snapshots move, in grid cells, after taking out the median translation of the whole map. Lives beside the
// tests until it joins M10 `tests/measure/` (that folder belonged to S10 while S14 was built).
import { withConfig, type MetroConfig } from '../src/ir/config';
import type { MetroLayout, Point, RawGraph, StationId } from '../src/ir/types';
import { layoutSeries, type Snapshot } from '../src/growth';
import { buildRawGraph } from '../src/lang/build';
import { GROWTH_NAME, GROWTH_OWNER, GROWTH_VERSIONS, type GrowthVersion } from './fixtures/growth';
import { isOctilinear } from './helpers';

/** Station centres in grid cells. */
export function gridOf(layout: MetroLayout): Map<StationId, Point> {
  return new Map(Object.entries(layout.positions).map(([id, p]) => [id, { x: p.x / layout.cell, y: p.y / layout.cell }]));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface Displacement {
  /** Stations present in both maps. */
  shared: number;
  /** Mean distance in grid cells after removing the median translation (the AC5-2 number). */
  mean: number;
  /** Mean distance with the translation left in. */
  raw: number;
  /** The median translation taken out, per axis. */
  shift: Point;
}

/** Displacement from map `a` to map `b` over the stations both hold. */
export function displacement(a: Map<StationId, Point>, b: Map<StationId, Point>): Displacement {
  const dx: number[] = [];
  const dy: number[] = [];
  for (const [id, p] of a) {
    const q = b.get(id);
    if (!q) continue;
    dx.push(q.x - p.x);
    dy.push(q.y - p.y);
  }
  const shift = { x: median(dx), y: median(dy) };
  const n = dx.length;
  const mean = n ? dx.reduce((s, x, i) => s + Math.hypot(x - shift.x, dy[i] - shift.y), 0) / n : 0;
  const raw = n ? dx.reduce((s, x, i) => s + Math.hypot(x, dy[i]), 0) / n : 0;
  return { shared: n, mean, raw, shift };
}

export interface LayoutRules {
  /** Pieces that are not horizontal, vertical or 45 degrees. */
  notOctilinear: number;
  /** Station pairs closer than one cell. */
  tooClose: number;
  /** Route cells on a station the route does not connect. */
  passThrough: number;
}

/** v1 1차 명세 LA3 on one layout: 8-direction pieces, minimum spacing, no route over an unrelated station. */
export function layoutRules(layout: MetroLayout): LayoutRules {
  let notOctilinear = 0;
  for (const e of layout.edges) {
    if (e.grid.length < 2) notOctilinear++;
    for (let i = 0; i + 1 < e.grid.length; i++) if (!isOctilinear(e.grid[i + 1].x - e.grid[i].x, e.grid[i + 1].y - e.grid[i].y)) notOctilinear++;
  }
  const pts = Object.values(layout.positions);
  let tooClose = 0;
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < layout.cell - 1e-9) tooClose++;
  const cellOf = new Map(Object.entries(layout.positions).map(([id, p]) => [`${p.x / layout.cell},${p.y / layout.cell}`, id]));
  let passThrough = 0;
  for (const e of layout.edges)
    for (let i = 0; i + 1 < e.grid.length; i++) {
      const a = e.grid[i];
      const b = e.grid[i + 1];
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      for (let k = i === 0 ? 1 : 0; k < steps; k++) {
        const id = cellOf.get(`${a.x + Math.sign(b.x - a.x) * k},${a.y + Math.sign(b.y - a.y) * k}`);
        if (id && id !== e.a && id !== e.b) passThrough++;
      }
    }
  return { notOctilinear, tooClose, passThrough };
}

/** The graph collection and analysis would give for one release of the growth fixture (no fetch). */
export function versionGraph(v: GrowthVersion): RawGraph {
  const sources = Object.entries(v.files)
    .filter(([p]) => p.endsWith('.ts'))
    .map(([path, content]) => ({ path, content }));
  const packageJsons = [{ path: 'package.json', content: v.files['package.json'] }];
  return buildRawGraph({ meta: { owner: GROWTH_OWNER, name: GROWTH_NAME, ref: v.commit, treeSha: v.commit }, sources, packageJsons });
}

export interface PairRow {
  older: string;
  newer: string;
  shared: number;
  stationsOlder: number;
  stationsNewer: number;
  independent: Displacement;
  warm: Displacement;
  /** LA3 on the older map drawn with the warm start. */
  rules: LayoutRules;
}

/**
 * AC5-2 measurement over every neighbouring pair: the series drawn as the product draws it (latest first, each
 * earlier snapshot from its newer neighbour) against every snapshot drawn on its own.
 */
export function measureContinuation(versions: GrowthVersion[] = GROWTH_VERSIONS, config: MetroConfig = withConfig({})): { rows: PairRow[]; warm: Snapshot[]; independent: Snapshot[] } {
  const items = versions.map((v) => ({ label: v.tag, commit: v.commit, date: v.date, message: `Release ${v.tag}`, graph: versionGraph(v) }));
  const warm = layoutSeries(items, config, true);
  const independent = layoutSeries(items, config, false);
  const rows: PairRow[] = [];
  for (let i = 0; i + 1 < warm.length; i++) {
    const w = displacement(gridOf(warm[i + 1].layout), gridOf(warm[i].layout));
    const d = displacement(gridOf(independent[i + 1].layout), gridOf(independent[i].layout));
    rows.push({
      older: warm[i].label,
      newer: warm[i + 1].label,
      shared: w.shared,
      stationsOlder: Object.keys(warm[i].layout.positions).length,
      stationsNewer: Object.keys(warm[i + 1].layout.positions).length,
      independent: d,
      warm: w,
      rules: layoutRules(warm[i].layout),
    });
  }
  return { rows, warm, independent };
}
