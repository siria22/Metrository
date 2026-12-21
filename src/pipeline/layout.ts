import type { LayoutConfig } from '../ir/config';
import type { LabelBox, LineId, MetroLayout, MetroNetwork, Point, RoutedEdge, StationId } from '../ir/types';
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

function segCross(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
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

/** Stage: grid-based octilinear layout. Deterministic for a given network and seed. */
export function layoutNetwork(net: MetroNetwork, cfg: LayoutConfig, showLabels = true): MetroLayout {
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

  const pos = forceLayout(net, idx, gedges, triples, cfg);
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
      c += Math.max(0, len - (e.transfer ? 1 : T)) * 0.9;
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
  for (let pass = 0; pass < cfg.optimizePasses; pass++) {
    let improved = false;
    for (const s of order) {
      const before = localCost(s);
      const home = grid[s];
      let best = { cost: before, p: home };
      for (const d of MOVES) {
        const cand = { x: home.x + d.x, y: home.y + d.y };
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

  // Final routes, chosen with crossings in mind, in a fixed order.
  const finalRoutes: Point[][] = [];
  gedges.forEach((e) => {
    const variants = routeVariants(grid[e.a], grid[e.b]);
    let best = variants[0];
    let bestCost = Infinity;
    for (const v of variants) {
      const blocked = cellsOn(v).filter((c) => occupied.has(key(c))).length;
      const cost = blocked * 10 + routeCrossings(v, finalRoutes);
      if (cost < bestCost) {
        bestCost = cost;
        best = v;
      }
    }
    finalRoutes.push(best);
  });

  const cell = cfg.cell;
  const positions: Record<StationId, Point> = {};
  ids.forEach((id, i) => (positions[id] = { x: grid[i].x * cell, y: grid[i].y * cell }));
  const edges: RoutedEdge[] = gedges.map((e, i) => ({
    a: ids[e.a],
    b: ids[e.b],
    lines: e.lines,
    transfer: e.transfer,
    grid: finalRoutes[i].map((p) => ({ x: p.x, y: p.y })),
  }));

  const labels = showLabels ? placeLabels(net, positions, edges, cell) : [];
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
  const bounds = xs.length
    ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { network: net, cell, positions, edges, labels, bounds };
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

/** Continuous layout: lines start as spokes, then a force model with line straightening relaxes them. */
function forceLayout(net: MetroNetwork, idx: Map<string, number>, gedges: GEdge[], triples: [number, number, number][], cfg: LayoutConfig): Point[] {
  const n = net.stations.length;
  const rand = rng(cfg.seed);
  const pos: Point[] = Array.from({ length: n }, () => ({ x: 0, y: 0 }));
  const count = new Array<number>(n).fill(0);
  const L = Math.max(1, net.lines.length);
  net.lines.forEach((line, li) => {
    const ang = (2 * Math.PI * li) / L;
    const len = line.stations.length;
    line.stations.forEach((s, k) => {
      const i = idx.get(s)!;
      const t = k - (len - 1) / 2 + len * 0.35;
      pos[i].x += Math.cos(ang) * t + Math.cos(ang + Math.PI / 2) * (li % 2 ? 0.6 : -0.6);
      pos[i].y += Math.sin(ang) * t + Math.sin(ang + Math.PI / 2) * (li % 2 ? 0.6 : -0.6);
      count[i]++;
    });
  });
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
  let temp = Math.sqrt(n) * 0.5;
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
      const f = ((d - ideal) * (e.transfer ? 2 : 1) * Math.max(1, e.lines.length)) / d;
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

function boxHitsSegment(b: { x: number; y: number; width: number; height: number }, p: Point, q: Point): boolean {
  const inside = (pt: Point) => pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
  if (inside(p) || inside(q)) return true;
  const c = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
  for (let i = 0; i < 4; i++) if (segCross(p, q, c[i], c[(i + 1) % 4])) return true;
  return false;
}

function overlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function placeLabels(net: MetroNetwork, positions: Record<StationId, Point>, edges: RoutedEdge[], cell: number): LabelBox[] {
  const h = LABEL_FONT * 1.25;
  const r = 10;
  const segs: [Point, Point][] = [];
  for (const e of edges)
    for (let i = 0; i + 1 < e.grid.length; i++)
      segs.push([
        { x: e.grid[i].x * cell, y: e.grid[i].y * cell },
        { x: e.grid[i + 1].x * cell, y: e.grid[i + 1].y * cell },
      ]);
  const stationBoxes = net.stations.map((s) => ({ id: s.id, x: positions[s.id].x - 8, y: positions[s.id].y - 8, width: 16, height: 16 }));
  const order = [...net.stations].sort((a, b) => Number(b.interchange) - Number(a.interchange) || b.score - a.score || cmp(a.id, b.id));
  const placed: LabelBox[] = [];
  for (const s of order) {
    const p = positions[s.id];
    const w = textWidth(s.label);
    const cands: { dx: number; dy: number; anchor: LabelBox['anchor'] }[] = [
      { dx: r, dy: 0, anchor: 'start' },
      { dx: -r, dy: 0, anchor: 'end' },
      { dx: 0, dy: -r - h / 2, anchor: 'middle' },
      { dx: 0, dy: r + h / 2, anchor: 'middle' },
      { dx: r * 0.8, dy: -r * 0.8 - h / 3, anchor: 'start' },
      { dx: r * 0.8, dy: r * 0.8 + h / 3, anchor: 'start' },
      { dx: -r * 0.8, dy: r * 0.8 + h / 3, anchor: 'end' },
      { dx: -r * 0.8, dy: -r * 0.8 - h / 3, anchor: 'end' },
    ];
    let best: LabelBox | null = null;
    let bestCost = Infinity;
    cands.forEach((c, ci) => {
      const tx = p.x + c.dx;
      const ty = p.y + c.dy;
      const x = c.anchor === 'start' ? tx : c.anchor === 'end' ? tx - w : tx - w / 2;
      const box = { station: s.id, x, y: ty - h / 2, width: w, height: h, anchor: c.anchor, textX: tx, textY: ty + LABEL_FONT * 0.35 };
      let cost = ci * 0.15;
      for (const o of placed) cost += (overlap(box, o) / (w * h)) * 20;
      for (const sb of stationBoxes) if (sb.id !== s.id && overlap(box, sb) > 0) cost += 8;
      for (const [a, b] of segs) if (boxHitsSegment(box, a, b)) cost += 2;
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = box;
      }
    });
    placed.push(best!);
  }
  return placed.sort((a, b) => cmp(a.station, b.station));
}
