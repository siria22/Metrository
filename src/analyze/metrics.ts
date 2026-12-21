// Complexity at three levels (input doc §22-§24): the repository graph, the metro network, the layout.
import { bfs, components, directedAdjacency, scc, undirectedAdjacency } from '../graph/algorithms';
import type { CleanGraph, MetroLayout, MetroNetwork } from '../ir/types';
import { rng } from '../ir/util';
import { segCross } from '../pipeline/layout';
import { louvain } from '../pipeline/louvain';

/** Structural complexity of the clean graph (§23). Undirected and simple unless noted. */
export interface StructuralMetrics {
  V: number;
  E: number;
  components: number;
  /** Beta index E / V. */
  beta: number;
  /** Cycle rank μ = E - V + C. */
  cycleRank: number;
  /** Alpha index, only for a connected graph with V ≥ 3 and E ≤ 3V - 6. */
  alpha: number | null;
  /** Gamma index, same condition as alpha. */
  gamma: number | null;
  density: number;
  /** Louvain modularity Q. */
  modularity: number;
  /** Louvain community of each node, numbered by first appearance. */
  communities: number[];
  avgPathLength: number;
  diameter: number;
  /** True when path length and diameter come from sampled sources (large graphs). */
  pathSampled: boolean;
  /** Mean local clustering over nodes of degree 2 or more. */
  clustering: number;
  /** Shannon entropy (bits) of the degree distribution. */
  degreeEntropy: number;
  /** Freeman degree centralization, 0 (even) to 1 (star). */
  centralization: number;
  crossCommunityRatio: number;
  /** Directed dependency cycles: strongly connected components with 2 or more files. */
  sccCount: number;
  largestScc: number;
  degrees: number[];
}

export interface StructuralOptions {
  /** Above this node count, path measures use sampled BFS sources. */
  exactPathLimit?: number;
  pathSamples?: number;
}

/** `pairs` are directed (importer, imported); everything but the SCC counts treats them as undirected. */
export function structuralMetrics(n: number, pairs: [number, number][], opts: StructuralOptions = {}): StructuralMetrics {
  const adj = undirectedAdjacency(n, pairs);
  const degrees = adj.map((a) => a.length);
  const E = degrees.reduce((s, d) => s + d, 0) / 2;
  const comp = components(adj);
  const C = comp.count;
  const cycleRank = E - n + C;
  const planar = C === 1 && n >= 3 && E <= 3 * n - 6;

  // Path length and diameter over reachable pairs.
  const exactLimit = opts.exactPathLimit ?? 1500;
  let sources = Array.from({ length: n }, (_, i) => i);
  const pathSampled = n > exactLimit;
  if (pathSampled) {
    const rand = rng(23);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [sources[i], sources[j]] = [sources[j], sources[i]];
    }
    sources = sources.slice(0, opts.pathSamples ?? 128).sort((a, b) => a - b);
  }
  let distSum = 0;
  let pairsSeen = 0;
  let diameter = 0;
  for (const s of sources) {
    const d = bfs(adj, s);
    for (let t = 0; t < n; t++) {
      if (t === s || d[t] < 0) continue;
      distSum += d[t];
      pairsSeen++;
      if (d[t] > diameter) diameter = d[t];
    }
  }

  let ccSum = 0;
  let ccNodes = 0;
  const mark = new Int32Array(n).fill(-1);
  for (let v = 0; v < n; v++) {
    const k = adj[v].length;
    if (k < 2) continue;
    for (const w of adj[v]) mark[w] = v;
    let links = 0;
    for (const w of adj[v]) for (const x of adj[w]) if (x > w && mark[x] === v) links++;
    ccSum += (2 * links) / (k * (k - 1));
    ccNodes++;
  }

  const hist = new Map<number, number>();
  degrees.forEach((d) => hist.set(d, (hist.get(d) ?? 0) + 1));
  const degreeEntropy = n ? [...hist.values()].reduce((s, c) => s - (c / n) * Math.log2(c / n), 0) : 0;
  const maxDeg = n ? Math.max(...degrees) : 0;
  const centralization = n >= 3 ? degrees.reduce((s, d) => s + (maxDeg - d), 0) / ((n - 1) * (n - 2)) : 0;

  const edges: { a: number; b: number; w: number }[] = [];
  adj.forEach((list, a) => list.forEach((b) => b > a && edges.push({ a, b, w: 1 })));
  const communities = louvain(n, edges);
  const { q, cross } = modularity(edges, communities);

  const sc = scc(directedAdjacency(n, pairs));
  const cyclic = sc.sizes.filter((s) => s >= 2);
  return {
    V: n,
    E,
    components: C,
    beta: n ? E / n : 0,
    cycleRank,
    alpha: planar ? (E - n + 1) / (2 * n - 5) : null,
    gamma: planar ? E / (3 * n - 6) : null,
    density: n >= 2 ? E / ((n * (n - 1)) / 2) : 0,
    modularity: q,
    communities,
    avgPathLength: pairsSeen ? distSum / pairsSeen : 0,
    diameter,
    pathSampled,
    clustering: ccNodes ? ccSum / ccNodes : 0,
    degreeEntropy,
    centralization,
    crossCommunityRatio: E ? cross / E : 0,
    sccCount: cyclic.length,
    largestScc: cyclic.length ? Math.max(...cyclic) : 0,
    degrees,
  };
}

/** Newman modularity of a partition of an unweighted graph, plus the number of edges between communities. */
export function modularity(edges: { a: number; b: number; w: number }[], comm: number[]): { q: number; cross: number } {
  const m = edges.reduce((s, e) => s + e.w, 0);
  if (m === 0) return { q: 0, cross: 0 };
  const inside = new Map<number, number>();
  const degree = new Map<number, number>();
  let cross = 0;
  for (const e of edges) {
    degree.set(comm[e.a], (degree.get(comm[e.a]) ?? 0) + e.w);
    degree.set(comm[e.b], (degree.get(comm[e.b]) ?? 0) + e.w);
    if (comm[e.a] === comm[e.b]) inside.set(comm[e.a], (inside.get(comm[e.a]) ?? 0) + e.w);
    else cross += e.w;
  }
  let q = 0;
  for (const [c, d] of degree) q += (inside.get(c) ?? 0) / m - (d / (2 * m)) ** 2;
  return { q, cross };
}

/** Structural metrics of the clean graph, files in clean order. */
export function graphStructure(clean: CleanGraph, opts?: StructuralOptions): StructuralMetrics {
  const index = new Map(clean.files.map((f, i) => [f.id, i]));
  return structuralMetrics(
    clean.files.length,
    clean.edges.map((e) => [index.get(e.source)!, index.get(e.target)!] as [number, number]),
    opts,
  );
}

/** Network Complexity Score (§24): an experimental 0-100 measure of how much the map has to show. */
export function ncs(V: number, L: number, T: number, beta: number): number {
  return 30 * Math.min(V / 150, 1) + 20 * Math.min(L / 15, 1) + 30 * Math.min(T / 0.35, 1) + 20 * Math.min(beta / 3, 1);
}

export interface RepresentationMetrics {
  stations: number;
  /** Distinct station pairs joined by a line segment or a transfer. */
  links: number;
  lines: number;
  transferRatio: number;
  beta: number;
  ncs: number;
}

export function representationMetrics(net: MetroNetwork): RepresentationMetrics {
  const pairs = new Set<string>();
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const l of net.lines) for (const g of l.segments) pairs.add(key(g.a, g.b));
  for (const t of net.transfers) pairs.add(key(t.a, t.b));
  for (const c of net.intercity ?? []) pairs.add(key(c.a, c.b));
  const V = net.stations.length;
  const T = V ? net.stations.filter((s) => s.interchange).length / V : 0;
  const beta = V ? pairs.size / V : 0;
  return { stations: V, links: pairs.size, lines: net.lines.length, transferRatio: T, beta, ncs: ncs(V, net.lines.length, T, beta) };
}

export interface VisualMetrics {
  /** Pairs of route pieces that cross. */
  crossings: number;
  /** Direction changes inside routes. */
  bends: number;
  /** Pairs of station labels that overlap. */
  labelOverlaps: number;
  /** Route cells that sit on a station the route does not serve. */
  passThroughs: number;
}

export function visualMetrics(layout: MetroLayout): VisualMetrics {
  const routes = layout.edges.map((e) => e.grid);
  let crossings = 0;
  for (let i = 0; i < routes.length; i++)
    for (let j = i + 1; j < routes.length; j++)
      for (let a = 0; a + 1 < routes[i].length; a++)
        for (let b = 0; b + 1 < routes[j].length; b++) if (segCross(routes[i][a], routes[i][a + 1], routes[j][b], routes[j][b + 1])) crossings++;

  let bends = 0;
  for (const r of routes)
    for (let k = 1; k + 1 < r.length; k++) {
      const d1x = Math.sign(r[k].x - r[k - 1].x);
      const d1y = Math.sign(r[k].y - r[k - 1].y);
      const d2x = Math.sign(r[k + 1].x - r[k].x);
      const d2y = Math.sign(r[k + 1].y - r[k].y);
      if (d1x !== d2x || d1y !== d2y) bends++;
    }

  let labelOverlaps = 0;
  const L = layout.labels;
  for (let i = 0; i < L.length; i++)
    for (let j = i + 1; j < L.length; j++) {
      const a = L[i];
      const b = L[j];
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) labelOverlaps++;
    }

  const cellOf = new Map(Object.entries(layout.positions).map(([id, p]) => [`${p.x / layout.cell},${p.y / layout.cell}`, id]));
  let passThroughs = 0;
  for (const e of layout.edges)
    for (let i = 0; i + 1 < e.grid.length; i++) {
      const a = e.grid[i];
      const b = e.grid[i + 1];
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      const sx = Math.sign(b.x - a.x);
      const sy = Math.sign(b.y - a.y);
      for (let k = i === 0 ? 1 : 0; k < steps; k++) {
        const id = cellOf.get(`${a.x + sx * k},${a.y + sy * k}`);
        if (id && id !== e.a && id !== e.b) passThroughs++;
      }
    }
  return { crossings, bends, labelOverlaps, passThroughs };
}

export interface ComplexityReport {
  structural: StructuralMetrics;
  representation: RepresentationMetrics;
  visual: VisualMetrics;
}

export function complexityReport(res: { clean: CleanGraph; network: MetroNetwork; layout: MetroLayout; structure?: StructuralMetrics }): ComplexityReport {
  return {
    structural: res.structure ?? graphStructure(res.clean),
    representation: representationMetrics(res.network),
    visual: visualMetrics(res.layout),
  };
}
