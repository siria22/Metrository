import type { LayoutConfig, LayoutStrategy } from '../ir/config';
import type { CityBox, LabelBox, LineId, MetroLayout, MetroNetwork, Point, RoutedEdge, StationId } from '../ir/types';
import { cmp, pairKey, rng } from '../ir/util';

interface GEdge {
  a: number;
  b: number;
  lines: LineId[];
  transfer: boolean;
}

const DIRS: Point[] = [
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
];

/** Local-search moves: the 8 neighbours, then the ring two cells out. */
const MOVES: Point[] = [...DIRS];
for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === 2) MOVES.push({ x: dx, y: dy });

export const isOcti = (dx: number, dy: number) => (dx !== 0 || dy !== 0) && (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy));
const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const key = (p: Point) => `${p.x},${p.y}`;

/** Two-piece octilinear route from p to q: diagonal-first or straight-first. */
export function routeVariants(p: Point, q: Point): Point[][] {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (isOcti(dx, dy)) return [[p, q]];
  const m = Math.min(Math.abs(dx), Math.abs(dy));
  const diag = { x: p.x + sign(dx) * m, y: p.y + sign(dy) * m };
  const straight = Math.abs(dx) > Math.abs(dy) ? { x: q.x - sign(dx) * m, y: p.y } : { x: p.x, y: q.y - sign(dy) * m };
  return [
    [p, diag, q],
    [p, straight, q],
  ];
}

function cellsOn(route: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i];
    const b = route[i + 1];
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    const sx = sign(b.x - a.x);
    const sy = sign(b.y - a.y);
    for (let s = i === 0 ? 1 : 0; s < steps; s++) out.push({ x: a.x + sx * s, y: a.y + sy * s });
  }
  return out;
}

/** True when two segments cross at a point inside both (touching ends do not count). */
export function segCross(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const d = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(p3, p4, p1);
  const d2 = d(p3, p4, p2);
  const d3 = d(p1, p2, p3);
  const d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function routeCrossings(r: Point[], others: Point[][]): number {
  let n = 0;
  for (const o of others)
    for (let i = 0; i + 1 < r.length; i++) for (let j = 0; j + 1 < o.length; j++) if (segCross(r[i], r[i + 1], o[j], o[j + 1])) n++;
  return n;
}

type Placement = Exclude<LayoutStrategy, 'auto'>;

interface CoreLayout {
  ids: StationId[];
  grid: Point[];
  gedges: GEdge[];
  routes: Point[][];
}

/** Local-search cost of one grid cell of transfer passage beyond the shortest one (R14: short passages). */
const PASSAGE_WEIGHT = 4;
/** Force-model pull of a transfer passage relative to a line segment; v1 pulled 2, too weak to keep passage ends side by side. */
const PASSAGE_PULL = 4;

/** Grid layout of one city (or the whole map): force model, snapping, local search, final routes. */
function layoutCore(net: MetroNetwork, cfg: LayoutConfig, placement: Placement, warm?: ReadonlyMap<StationId, Point>): CoreLayout {
  const ids = net.stations.map((s) => s.id);
  const n = ids.length;
  const idx = new Map(ids.map((id, i) => [id, i]));
  const station = net.stations;

  // Graph edges: line segments merged by station pair, plus transfer links.
  const emap = new Map<string, GEdge>();
  for (const line of net.lines)
    for (const seg of line.segments) {
      const k = pairKey(seg.a, seg.b);
      const e = emap.get(k) ?? { a: idx.get(seg.a)!, b: idx.get(seg.b)!, lines: [], transfer: false };
      if (!e.lines.includes(line.id)) e.lines.push(line.id);
      emap.set(k, e);
    }
  for (const t of net.transfers) {
    const k = pairKey(t.a, t.b);
    if (!emap.has(k)) emap.set(k, { a: idx.get(t.a)!, b: idx.get(t.b)!, lines: [], transfer: true });
  }
  const gedges = [...emap.entries()].sort((x, y) => cmp(x[0], y[0])).map(([, e]) => ({ ...e, lines: e.lines.sort(cmp) }));
  const incident: number[][] = Array.from({ length: n }, () => []);
  gedges.forEach((e, i) => {
    incident[e.a].push(i);
    incident[e.b].push(i);
  });
  const triples: [number, number, number][] = [];
  for (const line of net.lines)
    for (let i = 0; i + 2 < line.stations.length; i++)
      triples.push([idx.get(line.stations[i])!, idx.get(line.stations[i + 1])!, idx.get(line.stations[i + 2])!]);
  const triplesOf: number[][] = Array.from({ length: n }, () => []);
  triples.forEach((t, i) => new Set(t).forEach((s) => triplesOf[s].push(i)));

  const pos = forceLayout(net, idx, gedges, triples, cfg, placement, warm);
  const grid = snapToGrid(pos, gedges, cfg, station.map((s) => (s.interchange ? 1000 : 0) + incident[idx.get(s.id)!].length * 10 + s.score));

  // Local search on the grid: straighter, octilinear, shorter, fewer crossings.
  const occupied = new Map<string, number>();
  grid.forEach((p, i) => occupied.set(key(p), i));
  const routeOf = (e: GEdge, ga: Point[] = grid): Point[] => chooseRoute(ga[e.a], ga[e.b], occupied, e.a, e.b);
  const routes = gedges.map((e) => routeOf(e));
  const T = cfg.targetEdgeCells;

  const localCost = (s: number): number => {
    let c = 0;
    for (const ei of incident[s]) {
      const e = gedges[ei];
      const p = grid[e.a];
      const q = grid[e.b];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const len = Math.max(Math.abs(dx), Math.abs(dy));
      c += isOcti(dx, dy) ? 0 : 3;
      // A transfer passage pays for every cell past the neighbouring one, diagonal steps at sqrt 2 (R14).
      c += e.transfer ? (Math.SQRT2 * Math.min(Math.abs(dx), Math.abs(dy)) + Math.abs(Math.abs(dx) - Math.abs(dy)) - 1) * PASSAGE_WEIGHT : Math.max(0, len - T) * 0.9;
      const r = routes[ei];
      for (const cell of cellsOn(r)) if (occupied.has(key(cell))) c += 15;
      c += 2.5 * routeCrossings(r, routes.filter((_, j) => j !== ei && !shares(gedges[j], e)));
    }
    // Another line's route running over this station reads as a false stop.
    const here = key(grid[s]);
    const mine = new Set(incident[s]);
    for (let ei = 0; ei < routes.length; ei++) {
      if (mine.has(ei)) continue;
      for (const cell of cellsOn(routes[ei])) if (key(cell) === here) c += 15;
    }
    for (const ti of triplesOf[s]) {
      const [a, b, d] = triples[ti];
      const v1 = { x: grid[b].x - grid[a].x, y: grid[b].y - grid[a].y };
      const v2 = { x: grid[d].x - grid[b].x, y: grid[d].y - grid[b].y };
      const n1 = Math.hypot(v1.x, v1.y) || 1;
      const n2 = Math.hypot(v2.x, v2.y) || 1;
      const cos = (v1.x * v2.x + v1.y * v2.y) / (n1 * n2);
      if (cos < 0.999) c += 0.8;
      if (cos < 0.5) c += 1.5;
      if (cos < -0.1) c += 4;
    }
    return c;
  };

  const order = [...Array(n).keys()].sort((a, b) => cmp(ids[a], ids[b]));
  // A transfer end may also jump next to its partner, so a long passage need not shorten one cell at a time (R14).
  const partners: number[][] = Array.from({ length: n }, () => []);
  for (const e of gedges)
    if (e.transfer) {
      partners[e.a].push(e.b);
      partners[e.b].push(e.a);
    }
  for (let pass = 0; pass < cfg.optimizePasses; pass++) {
    let improved = false;
    for (const s of order) {
      const before = localCost(s);
      const home = grid[s];
      let best = { cost: before, p: home };
      const cands = [...MOVES.map((d) => ({ x: home.x + d.x, y: home.y + d.y })), ...partners[s].flatMap((t) => MOVES.map((d) => ({ x: grid[t].x + d.x, y: grid[t].y + d.y })))];
      for (const cand of cands) {
        if (occupied.has(key(cand))) continue;
        occupied.delete(key(home));
        occupied.set(key(cand), s);
        grid[s] = cand;
        for (const ei of incident[s]) routes[ei] = routeOf(gedges[ei]);
        const c = localCost(s);
        if (c < best.cost - 1e-9) best = { cost: c, p: cand };
        occupied.delete(key(cand));
        occupied.set(key(home), s);
        grid[s] = home;
      }
      if (best.p !== home) {
        occupied.delete(key(home));
        occupied.set(key(best.p), s);
        grid[s] = best.p;
        improved = true;
      }
      for (const ei of incident[s]) routes[ei] = routeOf(gedges[ei]);
    }
    if (!improved) break;
  }

  // Unconnected parts (archipelago) get their own areas instead of crossing each other.
  packComponents(grid, gedges, station.map((s) => textWidth(s.label)), cfg.cell);
  occupied.clear();
  grid.forEach((p, i) => occupied.set(key(p), i));

  // Final routes, chosen with crossings in mind, in a fixed order. When both two-piece variants run
  // over another station, a grid search finds a detour around every station instead.
  const finalRoutes: Point[][] = [];
  const usedCells = new Set<string>();
  gedges.forEach((e) => {
    const variants = routeVariants(grid[e.a], grid[e.b]);
    let best = variants[0];
    let bestCost = Infinity;
    let bestBlocked = 0;
    for (const v of variants) {
      const blocked = cellsOn(v).filter((c) => occupied.has(key(c))).length;
      const cost = blocked * 10 + routeCrossings(v, finalRoutes);
      if (cost < bestCost) {
        bestCost = cost;
        best = v;
        bestBlocked = blocked;
      }
    }
    if (bestBlocked > 0) best = routeOnGrid(grid[e.a], grid[e.b], occupied, usedCells);
    for (const c of cellsOn(best)) usedCells.add(key(c));
    finalRoutes.push(best);
  });
  return { ids, grid, gedges, routes: finalRoutes };
}

/**
 * Stage: grid-based octilinear layout. Deterministic for a given network and seed.
 * Several cities: each city is laid out on its own, the city areas are packed apart, and intercity
 * rail is routed between them on the 8-direction grid around every station.
 */
export function layoutNetwork(net: MetroNetwork, cfg: LayoutConfig, showLabels = true, warm?: ReadonlyMap<StationId, Point>): MetroLayout {
  const placement: Placement = cfg.strategy === 'auto' ? 'radial' : cfg.strategy;
  const cell = cfg.cell;
  const ids: StationId[] = [];
  const grid: Point[] = [];
  const edges: RoutedEdge[] = [];
  const cityOfStation = new Map<StationId, string>();

  if (net.cities.length <= 1) {
    const core = layoutCore(net, cfg, placement, warm);
    ids.push(...core.ids);
    grid.push(...core.grid);
    core.gedges.forEach((e, i) => edges.push({ a: core.ids[e.a], b: core.ids[e.b], lines: e.lines, transfer: e.transfer, grid: core.routes[i] }));
  } else {
    const lineCity = new Map(net.cities.flatMap((c) => c.lines.map((l) => [l, c.id] as [string, string])));
    // A city left without stations (every file excluded) takes no area.
    const parts = net.cities.filter((city) => net.stations.some((s) => lineCity.get(s.homeLine) === city.id)).map((city) => {
      const stations = net.stations.filter((s) => lineCity.get(s.homeLine) === city.id);
      const inside = new Set(stations.map((s) => s.id));
      const sub: MetroNetwork = {
        ...net,
        cities: [city],
        lines: net.lines.filter((l) => lineCity.get(l.id) === city.id),
        stations,
        transfers: net.transfers.filter((t) => inside.has(t.a) && inside.has(t.b)),
        intercity: [],
      };
      stations.forEach((s) => cityOfStation.set(s.id, city.id));
      return { city, core: layoutCore(sub, cfg, placement, warm), labelW: stations.map((s) => textWidth(s.label)) };
    });
    // Pack the city areas: label room on both sides, room above for the city name, one free cell between.
    const boxes = parts.map((p, k) => {
      const xs = p.core.grid.map((q) => q.x);
      const ys = p.core.grid.map((q) => q.y);
      const lw = Math.ceil(Math.max(0, ...p.labelW) / cell) + 1;
      const minX = Math.min(...xs) - lw;
      const minY = Math.min(...ys) - 2;
      return { k, minX, minY, w: Math.max(...xs) + lw - minX + 1, h: Math.max(...ys) + 1 - minY + 1, size: p.core.ids.length };
    });
    const order = [...boxes].sort((a, b) => b.size - a.size || a.k - b.k);
    const area = boxes.reduce((s, b) => s + (b.w + 1) * (b.h + 1), 0);
    const targetW = Math.max(Math.max(...boxes.map((b) => b.w)), Math.ceil(Math.sqrt(area * 1.6)));
    let x = 0;
    let y = 0;
    let shelf = 0;
    for (const b of order) {
      if (x > 0 && x + b.w > targetW) {
        x = 0;
        y += shelf + 1;
        shelf = 0;
      }
      const dx = x - b.minX;
      const dy = y - b.minY;
      const core = parts[b.k].core;
      core.ids.forEach((id, i) => {
        ids.push(id);
        grid.push({ x: core.grid[i].x + dx, y: core.grid[i].y + dy });
      });
      core.gedges.forEach((e, i) =>
        edges.push({
          a: core.ids[e.a],
          b: core.ids[e.b],
          lines: e.lines,
          transfer: e.transfer,
          grid: core.routes[i].map((q) => ({ x: q.x + dx, y: q.y + dy })),
        }),
      );
      x += b.w + 1;
      shelf = Math.max(shelf, b.h);
    }
    // Intercity rail.
    const at = new Map(ids.map((id, i) => [id, i]));
    const stationCells = new Map(grid.map((q, i) => [key(q), i]));
    const used = new Set<string>();
    for (const e of edges) for (const c of cellsOn(e.grid)) used.add(key(c));
    for (const link of net.intercity) {
      const route = routeOnGrid(grid[at.get(link.a)!], grid[at.get(link.b)!], stationCells, used);
      for (const c of cellsOn(route)) used.add(key(c));
      edges.push({ a: link.a, b: link.b, lines: [], transfer: false, intercity: true, grid: route });
    }
  }

  const positions: Record<StationId, Point> = {};
  ids.forEach((id, i) => (positions[id] = { x: grid[i].x * cell, y: grid[i].y * cell }));
  const labels = showLabels ? placeLabels(net, positions, edges, cell) : [];

  const cities: CityBox[] = [];
  if (net.cities.length > 1) {
    const labelOf = new Map(labels.map((l) => [l.station, l]));
    for (const city of net.cities) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const id of ids) {
        if (cityOfStation.get(id) !== city.id) continue;
        const p = positions[id];
        xs.push(p.x - 14, p.x + 14);
        ys.push(p.y - 14, p.y + 14);
        const l = labelOf.get(id);
        if (l) {
          xs.push(l.x, l.x + l.width);
          ys.push(l.y, l.y + l.height);
        }
      }
      if (!xs.length) continue;
      const pad = 12;
      const x0 = Math.min(...xs) - pad;
      const y0 = Math.min(...ys) - pad - 20;
      cities.push({ id: city.id, name: city.name, x: x0, y: y0, width: Math.max(...xs) + pad - x0, height: Math.max(...ys) + pad - y0 });
    }
  }

  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of Object.values(positions)) {
    xs.push(p.x - 14, p.x + 14);
    ys.push(p.y - 14, p.y + 14);
  }
  for (const l of labels) {
    xs.push(l.x, l.x + l.width);
    ys.push(l.y, l.y + l.height);
  }
  for (const c of cities) {
    xs.push(c.x, c.x + c.width);
    ys.push(c.y, c.y + c.height);
  }
  for (const e of edges)
    if (e.intercity)
      for (const q of e.grid) {
        xs.push(q.x * cell - 6, q.x * cell + 6);
        ys.push(q.y * cell - 6, q.y * cell + 6);
      }
  const bounds = xs.length
    ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { network: net, cell, positions, edges, labels, cities, bounds };
}

/**
 * Shortest octilinear grid path from p to q that never enters another station's cell. Straight steps
 * cost 1, diagonal 1.4, a 45-degree turn 2 and a sharper one 5; a cell already used by a route costs 3.
 */
function routeOnGrid(p: Point, q: Point, stations: Map<string, number>, used: Set<string>): Point[] {
  const pk = key(p);
  const qk = key(q);
  const xs = [...stations.keys()].map((k) => Number(k.split(',')[0]));
  const ys = [...stations.keys()].map((k) => Number(k.split(',')[1]));
  const minX = Math.min(...xs, p.x, q.x) - 4;
  const maxX = Math.max(...xs, p.x, q.x) + 4;
  const minY = Math.min(...ys, p.y, q.y) - 4;
  const maxY = Math.max(...ys, p.y, q.y) + 4;
  const W = maxX - minX + 1;
  const H = maxY - minY + 1;
  const state = (x: number, y: number, d: number) => ((y - minY) * W + (x - minX)) * 9 + d;
  const dist = new Float64Array(W * H * 9).fill(Infinity);
  const prev = new Int32Array(W * H * 9).fill(-1);
  const heap: [number, number][] = [];
  const push = (c: number, st: number) => {
    heap.push([c, st]);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up][0] < heap[i][0] || (heap[up][0] === heap[i][0] && heap[up][1] <= heap[i][1])) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        const less = (a: number, b: number) => heap[a][0] < heap[b][0] || (heap[a][0] === heap[b][0] && heap[a][1] < heap[b][1]);
        if (l < heap.length && less(l, m)) m = l;
        if (r < heap.length && less(r, m)) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const start = state(p.x, p.y, 8);
  dist[start] = 0;
  push(0, start);
  let goal = -1;
  while (heap.length) {
    const [c, st] = pop();
    if (c > dist[st]) continue;
    const d = st % 9;
    const cellIndex = (st - d) / 9;
    const x = (cellIndex % W) + minX;
    const y = Math.floor(cellIndex / W) + minY;
    if (x === q.x && y === q.y) {
      goal = st;
      break;
    }
    for (let nd = 0; nd < 8; nd++) {
      const nx = x + DIRS[nd].x;
      const ny = y + DIRS[nd].y;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      const nk = key({ x: nx, y: ny });
      if (stations.has(nk) && nk !== qk && nk !== pk) continue;
      let step = nd % 2 === 1 ? 1.4 : 1;
      if (d !== 8 && d !== nd) {
        const turn = Math.min((nd - d + 8) % 8, (d - nd + 8) % 8);
        step += turn === 1 ? 2 : 5;
      }
      if (used.has(nk) && nk !== qk) step += 3;
      const ns = state(nx, ny, nd);
      if (c + step < dist[ns]) {
        dist[ns] = c + step;
        prev[ns] = st;
        push(c + step, ns);
      }
    }
  }
  if (goal < 0) return routeVariants(p, q)[0];
  const cells: Point[] = [];
  for (let st = goal; st >= 0; st = prev[st]) {
    const ci = (st - (st % 9)) / 9;
    cells.push({ x: (ci % W) + minX, y: Math.floor(ci / W) + minY });
  }
  cells.reverse();
  // Keep only the corners.
  const out: Point[] = [cells[0]];
  for (let i = 1; i + 1 < cells.length; i++) {
    const a = cells[i - 1];
    const b = cells[i];
    const c = cells[i + 1];
    if (b.x - a.x !== c.x - b.x || b.y - a.y !== c.y - b.y) out.push(b);
  }
  if (cells.length > 1) out.push(cells[cells.length - 1]);
  return out;
}

/** Shelf-packs connected components by integer offsets, so every piece stays octilinear. */
function packComponents(grid: Point[], gedges: GEdge[], labelW: number[], cell: number): void {
  const n = grid.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const e of gedges) parent[find(e.a)] = find(e.b);
  const comps = new Map<number, number[]>();
  for (let i = 0; i < n; i++) comps.set(find(i), [...(comps.get(find(i)) ?? []), i]);
  if (comps.size < 2) return;
  const boxes = [...comps.values()].map((members) => {
    const xs = members.map((i) => grid[i].x);
    const ys = members.map((i) => grid[i].y);
    const lw = Math.min(5, Math.ceil(Math.max(...members.map((i) => labelW[i])) / cell));
    const minX = Math.min(...xs) - lw;
    const maxX = Math.max(...xs) + lw;
    const minY = Math.min(...ys) - 1;
    const maxY = Math.max(...ys) + 1;
    return { members, minX, minY, w: maxX - minX + 1, h: maxY - minY + 1, first: Math.min(...members) };
  });
  boxes.sort((a, b) => b.members.length - a.members.length || a.first - b.first);
  const area = boxes.reduce((s, b) => s + b.w * b.h, 0);
  const targetW = Math.max(Math.max(...boxes.map((b) => b.w)), Math.ceil(Math.sqrt(area * 1.6)));
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const b of boxes) {
    if (x > 0 && x + b.w > targetW) {
      x = 0;
      y += shelf + 1;
      shelf = 0;
    }
    const dx = x - b.minX;
    const dy = y - b.minY;
    for (const i of b.members) grid[i] = { x: grid[i].x + dx, y: grid[i].y + dy };
    x += b.w + 1;
    shelf = Math.max(shelf, b.h);
  }
}

function shares(x: GEdge, y: GEdge): boolean {
  return x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b;
}

function chooseRoute(p: Point, q: Point, occupied: Map<string, number>, a: number, b: number): Point[] {
  const variants = routeVariants(p, q);
  if (variants.length === 1) return variants[0];
  let best = variants[0];
  let bestBlocked = Infinity;
  for (const v of variants) {
    const blocked = cellsOn(v).filter((c) => {
      const o = occupied.get(key(c));
      return o !== undefined && o !== a && o !== b;
    }).length;
    if (blocked < bestBlocked) {
      bestBlocked = blocked;
      best = v;
    }
  }
  return best;
}

/**
 * Initial placement by archetype (§25.2): radial spokes, lines end to end, one big circle, rows and
 * columns, region centres, or BFS levels. Shared stations take the mean of their places.
 */
function initialPlacement(net: MetroNetwork, idx: Map<string, number>, gedges: GEdge[], placement: Placement): { pos: Point[]; count: number[] } {
  const n = net.stations.length;
  const pos: Point[] = Array.from({ length: n }, () => ({ x: 0, y: 0 }));
  const count = new Array<number>(n).fill(0);
  const add = (s: StationId, x: number, y: number) => {
    const i = idx.get(s)!;
    pos[i].x += x;
    pos[i].y += y;
    count[i]++;
  };
  const L = Math.max(1, net.lines.length);
  const total = net.lines.reduce((s, l) => s + l.stations.length + 1, 0);
  switch (placement) {
    case 'radial':
      net.lines.forEach((line, li) => {
        const ang = (2 * Math.PI * li) / L;
        const len = line.stations.length;
        line.stations.forEach((s, k) => {
          const t = k - (len - 1) / 2 + len * 0.35;
          add(s, Math.cos(ang) * t + Math.cos(ang + Math.PI / 2) * (li % 2 ? 0.6 : -0.6), Math.sin(ang) * t + Math.sin(ang + Math.PI / 2) * (li % 2 ? 0.6 : -0.6));
        });
      });
      break;
    case 'linear': {
      let x0 = -total / 2;
      net.lines.forEach((line, li) => {
        line.stations.forEach((s, k) => add(s, x0 + k, li % 2 ? 0.6 : -0.6));
        x0 += line.stations.length + 1;
      });
      break;
    }
    case 'loop': {
      const R = Math.max(1, total / (2 * Math.PI));
      let t = 0;
      net.lines.forEach((line) => {
        line.stations.forEach((s) => {
          const a = (2 * Math.PI * t++) / total;
          add(s, R * Math.cos(a), R * Math.sin(a));
        });
        t++;
      });
      break;
    }
    case 'grid':
      net.lines.forEach((line, li) => {
        const len = line.stations.length;
        const slot = Math.floor(li / 2) * 2 - L / 2;
        line.stations.forEach((s, k) => (li % 2 === 0 ? add(s, k - (len - 1) / 2, slot) : add(s, slot, k - (len - 1) / 2)));
      });
      break;
    case 'regions': {
      const longest = Math.max(1, ...net.lines.map((l) => l.stations.length));
      const R = L === 1 ? 0 : Math.max(longest, total / (2 * Math.PI)) * 0.8;
      net.lines.forEach((line, li) => {
        const a = (2 * Math.PI * li) / L;
        const cols = Math.max(1, Math.ceil(Math.sqrt(line.stations.length)));
        line.stations.forEach((s, k) => {
          const row = Math.floor(k / cols);
          const col = row % 2 === 0 ? k % cols : cols - 1 - (k % cols);
          add(s, R * Math.cos(a) + col - cols / 2, R * Math.sin(a) + row - cols / 2);
        });
      });
      break;
    }
    case 'tree': {
      const adj: number[][] = Array.from({ length: n }, () => []);
      for (const e of gedges) {
        adj[e.a].push(e.b);
        adj[e.b].push(e.a);
      }
      const rank = [...Array(n).keys()].sort((a, b) => net.stations[b].score - net.stations[a].score || a - b);
      const level = new Array<number>(n).fill(-1);
      let base = 0;
      for (const root of rank) {
        if (level[root] >= 0) continue;
        level[root] = base;
        const q = [root];
        let deepest = base;
        for (let h = 0; h < q.length; h++)
          for (const w of adj[q[h]].sort((a, b) => a - b))
            if (level[w] < 0) {
              level[w] = level[q[h]] + 1;
              deepest = Math.max(deepest, level[w]);
              q.push(w);
            }
        base = deepest + 2;
      }
      const filled = new Map<number, number>();
      const width = new Map<number, number>();
      level.forEach((lv) => width.set(lv, (width.get(lv) ?? 0) + 1));
      for (const i of [...Array(n).keys()]) {
        const lv = level[i];
        const k = filled.get(lv) ?? 0;
        filled.set(lv, k + 1);
        add(net.stations[i].id, k - (width.get(lv)! - 1) / 2, lv * 1.2);
      }
      break;
    }
  }
  return { pos, count };
}

/**
 * Starting temperature factor of a warm-started force model (growth, SYSTEM §4-7). Chosen by measurement in S14:
 * on the RISKS E2 pairs and the growth fixture 0.5 moved shared stations least of 1, 0.5, 0.25 and 0.1.
 */
const WARM_TEMPERATURE = 0.5;

/** Continuous layout: an archetype-shaped start, then a force model with line straightening relaxes it. */
function forceLayout(
  net: MetroNetwork,
  idx: Map<string, number>,
  gedges: GEdge[],
  triples: [number, number, number][],
  cfg: LayoutConfig,
  placement: Placement,
  warm?: ReadonlyMap<StationId, Point>,
): Point[] {
  const n = net.stations.length;
  const rand = rng(cfg.seed);
  const { pos, count } = initialPlacement(net, idx, gedges, placement);
  if (warm) warmPlacement(net, idx, gedges, pos, count, warm, cfg.targetEdgeCells);
  for (let i = 0; i < n; i++) {
    if (count[i] > 0) {
      pos[i].x /= count[i];
      pos[i].y /= count[i];
    }
    pos[i].x += (rand() - 0.5) * 0.2;
    pos[i].y += (rand() - 0.5) * 0.2;
  }
  if (n <= 1) return pos;

  const k = 1;
  const iters = cfg.forceIterations;
  let temp = Math.sqrt(n) * 0.5 * (warm ? WARM_TEMPERATURE : 1);
  const disp: Point[] = pos.map(() => ({ x: 0, y: 0 }));
  for (let it = 0; it < iters; it++) {
    for (const d of disp) {
      d.x = 0;
      d.y = 0;
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) {
          dx = 0.01 * ((i + 1) % 3) - 0.01;
          dy = 0.01;
          d2 = dx * dx + dy * dy;
        }
        if (d2 > 36) continue;
        const f = (k * k) / d2;
        disp[i].x += dx * f;
        disp[i].y += dy * f;
        disp[j].x -= dx * f;
        disp[j].y -= dy * f;
      }
    for (const e of gedges) {
      const dx = pos[e.a].x - pos[e.b].x;
      const dy = pos[e.a].y - pos[e.b].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-3;
      const ideal = e.transfer ? 0.6 * k : k;
      const f = ((d - ideal) * (e.transfer ? PASSAGE_PULL : 1) * Math.max(1, e.lines.length)) / d;
      disp[e.a].x -= dx * f;
      disp[e.a].y -= dy * f;
      disp[e.b].x += dx * f;
      disp[e.b].y += dy * f;
    }
    for (const [a, b, c] of triples) {
      const mx = (pos[a].x + pos[c].x) / 2;
      const my = (pos[a].y + pos[c].y) / 2;
      disp[b].x += (mx - pos[b].x) * 0.6;
      disp[b].y += (my - pos[b].y) * 0.6;
    }
    for (let i = 0; i < n; i++) {
      disp[i].x -= pos[i].x * 0.02;
      disp[i].y -= pos[i].y * 0.02;
      const d = Math.hypot(disp[i].x, disp[i].y);
      if (d > 0) {
        const m = Math.min(d, temp) / d;
        pos[i].x += disp[i].x * m;
        pos[i].y += disp[i].y * m;
      }
    }
    temp = Math.max(0.01, temp * 0.985);
  }
  return pos;
}

/**
 * Growth continuation (SYSTEM §4-7): a returning station starts from the newer snapshot's cell (1 force unit =
 * `T` cells), the returning stations centred on the origin; a new station starts at the mean of its returning
 * neighbours. Stations with neither keep the archetype placement.
 */
function warmPlacement(
  net: MetroNetwork,
  idx: Map<string, number>,
  gedges: GEdge[],
  pos: Point[],
  count: number[],
  warm: ReadonlyMap<StationId, Point>,
  T: number,
): void {
  const back: { i: number; p: Point }[] = [];
  for (const s of net.stations) {
    const q = warm.get(s.id);
    if (q) back.push({ i: idx.get(s.id)!, p: { x: q.x / T, y: q.y / T } });
  }
  if (back.length === 0) return;
  const mx = back.reduce((a, b) => a + b.p.x, 0) / back.length;
  const my = back.reduce((a, b) => a + b.p.y, 0) / back.length;
  const known = new Set<number>();
  for (const { i, p } of back) {
    pos[i] = { x: p.x - mx, y: p.y - my };
    count[i] = 1;
    known.add(i);
  }
  const near = pos.map(() => ({ x: 0, y: 0, k: 0 }));
  for (const e of gedges)
    for (const [from, to] of [
      [e.a, e.b],
      [e.b, e.a],
    ])
      if (known.has(from) && !known.has(to)) {
        near[to].x += pos[from].x;
        near[to].y += pos[from].y;
        near[to].k++;
      }
  near.forEach((v, i) => {
    if (v.k === 0) return;
    pos[i] = { x: v.x / v.k, y: v.y / v.k };
    count[i] = 1;
  });
}

function snapToGrid(pos: Point[], gedges: GEdge[], cfg: LayoutConfig, priority: number[]): Point[] {
  const n = pos.length;
  const lens = gedges.map((e) => Math.hypot(pos[e.a].x - pos[e.b].x, pos[e.a].y - pos[e.b].y)).sort((a, b) => a - b);
  const med = lens.length ? lens[Math.floor(lens.length / 2)] || 1 : 1;
  const s = cfg.targetEdgeCells / med;
  const order = [...Array(n).keys()].sort((a, b) => priority[b] - priority[a] || a - b);
  const taken = new Set<string>();
  const out: Point[] = new Array(n);
  for (const i of order) {
    const fx = pos[i].x * s;
    const fy = pos[i].y * s;
    const base = { x: Math.round(fx), y: Math.round(fy) };
    let best: Point | null = null;
    for (let r = 0; !best; r++) {
      let bestD = Infinity;
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const c = { x: base.x + dx, y: base.y + dy };
          if (taken.has(key(c))) continue;
          const d = (c.x - fx) ** 2 + (c.y - fy) ** 2;
          if (d < bestD - 1e-12) {
            bestD = d;
            best = c;
          }
        }
    }
    taken.add(key(best));
    out[i] = best;
  }
  return out;
}

// ---- labels ----

export const LABEL_FONT = 12;

export function textWidth(text: string, size = LABEL_FONT): number {
  let w = 0;
  for (const ch of text) {
    if (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af]/.test(ch)) w += 1.0;
    else if (/[A-Z]/.test(ch)) w += 0.66;
    else if (/[a-z0-9]/.test(ch)) w += 0.56;
    else if (/[/._-]/.test(ch)) w += 0.36;
    else w += 0.5;
  }
  return w * size;
}

type Rect = { x: number; y: number; width: number; height: number };

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Station marker diameter the labels keep clear of, the one the quality measure uses (OPEN FB4). */
const MARKER = 16;

/** Pieces of the straight run p→q that lie outside both end markers (a rail is hidden under its stations). */
function visiblePieces(p: Point, q: Point, ends: Point[]): [Point, Point][] {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const a = dx * dx + dy * dy;
  if (a <= 1e-9) return [];
  const r = MARKER / 2;
  const hidden: [number, number][] = [];
  for (const c of ends) {
    const fx = p.x - c.x;
    const fy = p.y - c.y;
    const b = 2 * (dx * fx + dy * fy);
    const disc = b * b - 4 * a * (fx * fx + fy * fy - r * r);
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const lo = Math.max(0, (-b - sq) / (2 * a));
    const hi = Math.min(1, (-b + sq) / (2 * a));
    if (hi > lo) hidden.push([lo, hi]);
  }
  hidden.sort((x, y) => x[0] - y[0]);
  const at = (t: number): Point => ({ x: p.x + dx * t, y: p.y + dy * t });
  const out: [Point, Point][] = [];
  let t = 0;
  for (const [lo, hi] of hidden) {
    if (lo > t) out.push([at(t), at(lo)]);
    t = Math.max(t, hi);
  }
  if (t < 1) out.push([at(t), at(1)]);
  return out;
}

/** True when the straight piece p→q runs through the open interior of the box (running along an edge does not count). */
function pieceInBox(p: Point, q: Point, b: Rect): boolean {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  for (const [pp, qq] of [
    [-dx, p.x - b.x],
    [dx, b.x + b.width - p.x],
    [-dy, p.y - b.y],
    [dy, b.y + b.height - p.y],
  ]) {
    if (pp === 0) {
      if (qq < 0) return false;
      continue;
    }
    const r = qq / pp;
    if (pp < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  if (Math.hypot(dx, dy) * (t1 - t0) <= 1e-9) return false;
  const mx = p.x + dx * ((t0 + t1) / 2);
  const my = p.y + dy * ((t0 + t1) / 2);
  const e = 1e-9;
  return mx > b.x + e && mx < b.x + b.width - e && my > b.y + e && my < b.y + b.height - e;
}

/**
 * Station labels (R14: fewer label overlaps). Each label tries spots around its station; a spot pays for every
 * other label it overlaps, every rail it covers (line rails most, passages and intercity rail less) and every
 * other station marker under it. A greedy pass in priority order places the labels, then repair passes move any
 * label whose best spot changed until nothing moves.
 */
function placeLabels(net: MetroNetwork, positions: Record<StationId, Point>, edges: RoutedEdge[], cell: number): LabelBox[] {
  const h = LABEL_FONT * 1.25;
  const r = 10;
  const pieces: { p: Point; q: Point; cost: number; box: Rect }[] = [];
  for (const e of edges) {
    const pts = e.grid.map((g) => ({ x: g.x * cell, y: g.y * cell }));
    const ends = [pts[0], pts[pts.length - 1]];
    const cost = e.transfer || e.intercity ? 4 : 10;
    for (let i = 0; i + 1 < pts.length; i++)
      for (const [p, q] of visiblePieces(pts[i], pts[i + 1], ends))
        pieces.push({ p, q, cost, box: { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) } });
  }
  const markers = net.stations.map((s) => ({ id: s.id, c: positions[s.id] }));
  const order = [...net.stations].sort((a, b) => Number(b.interchange) - Number(a.interchange) || b.score - a.score || cmp(a.id, b.id));
  const spots = (s: (typeof order)[number]): LabelBox[] => {
    const p = positions[s.id];
    const w = textWidth(s.label);
    const c: { dx: number; dy: number; anchor: LabelBox['anchor'] }[] = [
      { dx: r, dy: 0, anchor: 'start' },
      { dx: -r, dy: 0, anchor: 'end' },
      { dx: 0, dy: -r - h / 2, anchor: 'middle' },
      { dx: 0, dy: r + h / 2, anchor: 'middle' },
      { dx: r * 0.8, dy: -r * 0.8 - h / 3, anchor: 'start' },
      { dx: r * 0.8, dy: r * 0.8 + h / 3, anchor: 'start' },
      { dx: -r * 0.8, dy: r * 0.8 + h / 3, anchor: 'end' },
      { dx: -r * 0.8, dy: -r * 0.8 - h / 3, anchor: 'end' },
      // Shifted spots for crowded places: flush above or below the marker, or right and left a half line off.
      { dx: -r * 0.6, dy: -r - h / 2, anchor: 'start' },
      { dx: r * 0.6, dy: -r - h / 2, anchor: 'end' },
      { dx: -r * 0.6, dy: r + h / 2, anchor: 'start' },
      { dx: r * 0.6, dy: r + h / 2, anchor: 'end' },
      { dx: r, dy: -h * 0.8, anchor: 'start' },
      { dx: r, dy: h * 0.8, anchor: 'start' },
      { dx: -r, dy: -h * 0.8, anchor: 'end' },
      { dx: -r, dy: h * 0.8, anchor: 'end' },
      // In the wedge between a horizontal rail and a diagonal one, for stations with rails all round.
      { dx: h + 2, dy: 1 + h / 2, anchor: 'start' },
      { dx: h + 2, dy: -1 - h / 2, anchor: 'start' },
      { dx: -h - 2, dy: 1 + h / 2, anchor: 'end' },
      { dx: -h - 2, dy: -1 - h / 2, anchor: 'end' },
      // A long label slides sideways above or below its marker to clear a rail.
      { dx: w / 3, dy: -r - h / 2, anchor: 'middle' },
      { dx: -w / 3, dy: -r - h / 2, anchor: 'middle' },
      { dx: w / 3, dy: r + h / 2, anchor: 'middle' },
      { dx: -w / 3, dy: r + h / 2, anchor: 'middle' },
    ];
    return c.map(({ dx, dy, anchor }) => {
      const tx = p.x + dx;
      const ty = p.y + dy;
      const x = anchor === 'start' ? tx : anchor === 'end' ? tx - w : tx - w / 2;
      return { station: s.id, x, y: ty - h / 2, width: w, height: h, anchor, textX: tx, textY: ty + LABEL_FONT * 0.35 };
    });
  };
  const fixed = (box: LabelBox): number => {
    let cost = 0;
    for (const pc of pieces) if (overlap(box, { x: pc.box.x - 1, y: pc.box.y - 1, width: pc.box.width + 2, height: pc.box.height + 2 }) > 0 && pieceInBox(pc.p, pc.q, box)) cost += pc.cost;
    for (const m of markers) {
      if (m.id === box.station) continue;
      const nx = Math.max(box.x, Math.min(m.c.x, box.x + box.width));
      const ny = Math.max(box.y, Math.min(m.c.y, box.y + box.height));
      if (Math.hypot(m.c.x - nx, m.c.y - ny) < MARKER / 2) cost += 14;
    }
    return cost;
  };
  const pairCost = (a: LabelBox, b: LabelBox) => {
    const o = overlap(a, b);
    return o > 0 ? 12 + (o / (a.width * a.height)) * 20 : 0;
  };
  const cands = order.map((s) => spots(s).map((box, ci) => ({ box, base: ci * 0.15 + fixed(box) })));
  const chosen: (LabelBox | null)[] = order.map(() => null);
  const costAt = (k: number, c: { box: LabelBox; base: number }) => {
    let cost = c.base;
    chosen.forEach((o, j) => {
      if (o && j !== k) cost += pairCost(c.box, o);
    });
    return cost;
  };
  const bestFor = (k: number) => {
    let best = cands[k][0];
    let bestCost = Infinity;
    for (const c of cands[k]) {
      const cost = costAt(k, c);
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = c;
      }
    }
    return { best, bestCost };
  };
  order.forEach((_, k) => (chosen[k] = bestFor(k).best.box));
  for (let round = 0; round < 8; round++) {
    let moved = false;
    order.forEach((_, k) => {
      const cur = cands[k].find((c) => c.box === chosen[k])!;
      const { best, bestCost } = bestFor(k);
      if (best.box !== chosen[k] && bestCost < costAt(k, cur) - 1e-9) {
        chosen[k] = best.box;
        moved = true;
      }
    });
    if (!moved) break;
  }
  return (chosen as LabelBox[]).sort((a, b) => cmp(a.station, b.station));
}
