import type { ScoringConfig } from '../ir/config';
import { betweenness, undirectedAdjacency } from '../graph/algorithms';
import type { Centrality, CleanGraph, ClusteredGraph, FileScore, ScoredGraph } from '../ir/types';
import { percentileRanks } from '../ir/util';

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

/** Graph-only centrality (§14.3): computed from the clean graph and reused across clustering changes. */
export function graphCentrality(clean: CleanGraph, cfg: ScoringConfig): Centrality {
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
  const wt = cfg.weights;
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
