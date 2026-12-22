import type { ScoringConfig } from '../ir/config';
import { betweenness, undirectedAdjacency } from '../graph/algorithms';
import type { Centrality, CleanGraph, ClusteredGraph, FileScore, ScoredGraph } from '../ir/types';
import { cmp, percentileRanks, rng } from '../ir/util';

export function pagerank(ids: string[], edges: { source: string; target: string; weight: number }[], d: number, iters: number): number[] {
  const n = ids.length;
  if (n === 0) return [];
  const index = new Map(ids.map((id, i) => [id, i]));
  const out: { to: number; w: number }[][] = Array.from({ length: n }, () => []);
  const outW = new Array<number>(n).fill(0);
  for (const e of edges) {
    const a = index.get(e.source)!;
    const b = index.get(e.target)!;
    out[a].push({ to: b, w: e.weight });
    outW[a] += e.weight;
  }
  let pr = new Array<number>(n).fill(1 / n);
  for (let it = 0; it < iters; it++) {
    const next = new Array<number>(n).fill((1 - d) / n);
    let dangling = 0;
    for (let i = 0; i < n; i++) {
      if (outW[i] === 0) {
        dangling += pr[i];
        continue;
      }
      for (const { to, w } of out[i]) next[to] += (d * pr[i] * w) / outW[i];
    }
    const share = (d * dangling) / n;
    for (let i = 0; i < n; i++) next[i] += share;
    pr = next;
  }
  return pr;
}

/** Share of imports the reliability check drops, and its seed (R33: 「import 일부가 바뀌어도」). */
export const RELIABILITY_DROP = 0.02;
const RELIABILITY_SEED = 7;
/** A metric's station weight is multiplied by its reliability to this power, so a metric that reshuffles loses its say fast. */
export const RELIABILITY_POWER = 4;

/** Rank agreement of two value lists over the same items (Spearman on average ranks), clipped to 0..1. */
export function rankAgreement(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3 || n !== b.length) return 1;
  const ra = percentileRanks(a);
  const rb = percentileRanks(b);
  const ma = ra.reduce((s, v) => s + v, 0) / n;
  const mb = rb.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  // A metric that is flat on either side cannot reorder files there; it keeps its weight.
  if (da < 1e-12 || db < 1e-12) return 1;
  return Math.max(0, Math.min(1, num / Math.sqrt(da * db)));
}

/** fanIn, fanOut, PageRank and betweenness of one graph (no reliability). */
function centralityValues(clean: CleanGraph, cfg: ScoringConfig) {
  const ids = clean.files.map((f) => f.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const fanIn = new Array<number>(n).fill(0);
  const fanOut = new Array<number>(n).fill(0);
  const pairs: [number, number][] = [];
  for (const e of clean.edges) {
    const a = index.get(e.source)!;
    const b = index.get(e.target)!;
    fanOut[a]++;
    fanIn[b]++;
    pairs.push([a, b]);
  }
  const pagerankValues = pagerank(ids, clean.edges, cfg.pagerankDamping, cfg.pagerankIterations);
  const bc = betweenness(n, undirectedAdjacency(n, pairs), {
    exactLimit: cfg.betweennessExactLimit,
    samples: cfg.betweennessSamples,
    seed: 17,
  });
  return { ids, fanIn, fanOut, pagerank: pagerankValues, betweenness: bc };
}

/**
 * Graph-only centrality (§14.3): computed from the clean graph and reused across clustering changes.
 * Reliability (R33): the same metrics on a copy with RELIABILITY_DROP of the imports removed (seeded, over
 * the id-sorted edges), and each metric's rank agreement with itself. Path-like and lattice-like graphs
 * have PageRank and betweenness orders that one missing import rewrites; those metrics then weigh less.
 */
export function graphCentrality(clean: CleanGraph, cfg: ScoringConfig): Centrality {
  const c = centralityValues(clean, cfg);
  const rand = rng(RELIABILITY_SEED);
  const edges = [...clean.edges].sort((x, y) => cmp(x.id, y.id)).filter(() => rand() >= RELIABILITY_DROP);
  const d = centralityValues({ ...clean, edges }, cfg);
  const reliability = {
    pagerank: rankAgreement(c.pagerank, d.pagerank),
    fanIn: rankAgreement(c.fanIn, d.fanIn),
    fanOut: rankAgreement(c.fanOut, d.fanOut),
    betweenness: rankAgreement(c.betweenness, d.betweenness),
  };
  return { ...c, reliability };
}

/**
 * Stage D: station importance (graph-only metrics) and transfer importance (needs the lines and cities).
 * The two scores use separate weights, so tuning one never moves the other.
 */
export function scoreFiles(clean: CleanGraph, clustered: ClusteredGraph, cfg: ScoringConfig, centrality?: Centrality): ScoredGraph {
  const c = centrality ?? graphCentrality(clean, cfg);
  const ids = c.ids;
  const index = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const crossIn = new Array<number>(n).fill(0);
  const crossOut = new Array<number>(n).fill(0);
  const total = new Array<number>(n).fill(0);
  const touched: Set<string>[] = Array.from({ length: n }, () => new Set());
  const cities: Set<string>[] = Array.from({ length: n }, () => new Set());
  const cityOf = new Map(clustered.lines.map((l) => [l.id, l.city]));
  for (const e of clean.edges) {
    const a = index.get(e.source)!;
    const b = index.get(e.target)!;
    total[a] += e.weight;
    total[b] += e.weight;
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la === lb) continue;
    crossOut[a] += e.weight;
    crossIn[b] += e.weight;
    touched[a].add(lb);
    touched[b].add(la);
    if (cityOf.get(la) !== cityOf.get(lb)) {
      cities[a].add(cityOf.get(lb)!);
      cities[b].add(cityOf.get(la)!);
    }
  }
  const loc = clean.files.map((f) => f.loc);
  const pPr = percentileRanks(c.pagerank);
  const pIn = percentileRanks(c.fanIn);
  const pOut = percentileRanks(c.fanOut);
  const pBc = percentileRanks(c.betweenness);
  const pLoc = percentileRanks(loc.map((l) => Math.log1p(l)));
  const cross = crossIn.map((v, i) => v + crossOut[i]);
  const pCross = percentileRanks(cross);
  const otherLines = Math.max(1, clustered.lines.length - 1);
  const otherCities = Math.max(1, clustered.cities.length - 1);
  // File size is the one measure imports never move; graph metrics weigh by their reliability (R33).
  const rel = c.reliability ?? { pagerank: 1, fanIn: 1, fanOut: 1, betweenness: 1 };
  const k = (r: number) => r ** RELIABILITY_POWER;
  const w0 = cfg.weights;
  const wt = {
    pagerank: w0.pagerank * k(rel.pagerank),
    fanIn: w0.fanIn * k(rel.fanIn),
    fanOut: w0.fanOut * k(rel.fanOut),
    loc: w0.loc,
    betweenness: w0.betweenness * k(rel.betweenness),
  };
  const wsum = wt.pagerank + wt.fanIn + wt.fanOut + wt.loc + wt.betweenness || 1;
  const tw = cfg.transferWeights;
  const tsum = tw.cross + tw.lines + tw.ratio + tw.cities || 1;

  const scores: Record<string, FileScore> = {};
  ids.forEach((id, i) => {
    const station = (wt.pagerank * pPr[i] + wt.fanIn * pIn[i] + wt.fanOut * pOut[i] + wt.loc * pLoc[i] + wt.betweenness * pBc[i]) / wsum;
    const externalRatio = total[i] > 0 ? cross[i] / total[i] : 0;
    const transfer =
      cross[i] === 0
        ? 0
        : (tw.cross * pCross[i] + tw.lines * (touched[i].size / otherLines) + tw.ratio * externalRatio + tw.cities * (cities[i].size / otherCities)) / tsum;
    scores[id] = {
      file: id,
      fanIn: c.fanIn[i],
      fanOut: c.fanOut[i],
      pagerank: c.pagerank[i],
      betweenness: c.betweenness[i],
      loc: loc[i],
      crossIn: crossIn[i],
      crossOut: crossOut[i],
      linesTouched: touched[i].size,
      citiesTouched: cities[i].size,
      externalRatio,
      station,
      transfer,
    };
  });
  return { scores };
}
