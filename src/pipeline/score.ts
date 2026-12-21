import type { ScoringConfig } from '../ir/config';
import type { CleanGraph, ClusteredGraph, FileScore, ScoredGraph } from '../ir/types';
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

/** Stage D: station importance (graph-only metrics) and transfer importance (needs the lines). */
export function scoreFiles(clean: CleanGraph, clustered: ClusteredGraph, cfg: ScoringConfig): ScoredGraph {
  const ids = clean.files.map((f) => f.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const fanIn = new Array<number>(n).fill(0);
  const fanOut = new Array<number>(n).fill(0);
  const crossIn = new Array<number>(n).fill(0);
  const crossOut = new Array<number>(n).fill(0);
  const touched: Set<string>[] = Array.from({ length: n }, () => new Set());
  for (const e of clean.edges) {
    const a = index.get(e.source)!;
    const b = index.get(e.target)!;
    fanOut[a]++;
    fanIn[b]++;
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la !== lb) {
      crossOut[a] += e.weight;
      crossIn[b] += e.weight;
      touched[a].add(lb);
      touched[b].add(la);
    }
  }
  const pr = pagerank(ids, clean.edges, cfg.pagerankDamping, cfg.pagerankIterations);
  const loc = clean.files.map((f) => f.loc);
  const pPr = percentileRanks(pr);
  const pIn = percentileRanks(fanIn);
  const pOut = percentileRanks(fanOut);
  const pLoc = percentileRanks(loc.map((l) => Math.log1p(l)));
  const cross = crossIn.map((c, i) => c + crossOut[i]);
  const pCross = percentileRanks(cross);
  const otherLines = Math.max(1, clustered.lines.length - 1);
  const wt = cfg.weights;
  const wsum = wt.pagerank + wt.fanIn + wt.fanOut + wt.loc || 1;

  const scores: Record<string, FileScore> = {};
  ids.forEach((id, i) => {
    const station = (wt.pagerank * pPr[i] + wt.fanIn * pIn[i] + wt.fanOut * pOut[i] + wt.loc * pLoc[i]) / wsum;
    const transfer = cross[i] === 0 ? 0 : 0.6 * pCross[i] + 0.4 * (touched[i].size / otherLines);
    scores[id] = {
      file: id,
      fanIn: fanIn[i],
      fanOut: fanOut[i],
      pagerank: pr[i],
      loc: loc[i],
      crossIn: crossIn[i],
      crossOut: crossOut[i],
      linesTouched: touched[i].size,
      station,
      transfer,
    };
  });
  return { scores };
}
