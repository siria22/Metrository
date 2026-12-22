// Repository Fingerprint (input doc §26): eight traits on a 0-100 scale, from the clean graph.
import type { StructuralMetrics } from '../pipeline/metrics';
import { bridgeCount, directedAdjacency, scc, undirectedAdjacency } from '../graph/algorithms';

export const TRAITS = ['scale', 'connectivity', 'centralization', 'modularity', 'cyclicity', 'independence', 'hierarchy', 'uniformity'] as const;
export type Trait = (typeof TRAITS)[number];
export type Fingerprint = Record<Trait, number>;

/** The traits the archetype classifier compares (input doc §27.1 columns plus uniformity). */
export const ARCHETYPE_TRAITS: Trait[] = ['centralization', 'modularity', 'cyclicity', 'hierarchy', 'connectivity', 'uniformity'];

const clamp = (v: number) => Math.max(0, Math.min(100, v));

/** Gini coefficient of non-negative values (0 = all equal). */
export function gini(values: number[]): number {
  const n = values.length;
  const sum = values.reduce((s, v) => s + v, 0);
  if (n === 0 || sum === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  let acc = 0;
  sorted.forEach((v, i) => (acc += (2 * (i + 1) - n - 1) * v));
  return acc / (n * sum);
}

/** Longest chain (in files) of the condensation DAG, and the share of files outside dependency cycles. */
export function hierarchyParts(n: number, pairs: [number, number][]): { levels: number; acyclicShare: number } {
  const out = directedAdjacency(n, pairs);
  const { id, sizes } = scc(out);
  const k = sizes.length;
  const dagOut = Array.from({ length: k }, () => new Set<number>());
  const indeg = new Array<number>(k).fill(0);
  for (let v = 0; v < n; v++)
    for (const w of out[v])
      if (id[v] !== id[w] && !dagOut[id[v]].has(id[w])) {
        dagOut[id[v]].add(id[w]);
        indeg[id[w]]++;
      }
  const depth = new Array<number>(k).fill(1);
  const queue: number[] = [];
  for (let c = 0; c < k; c++) if (indeg[c] === 0) queue.push(c);
  let levels = k ? 1 : 0;
  for (let h = 0; h < queue.length; h++) {
    const c = queue[h];
    for (const d of dagOut[c]) {
      depth[d] = Math.max(depth[d], depth[c] + 1);
      if (depth[d] > levels) levels = depth[d];
      if (--indeg[d] === 0) queue.push(d);
    }
  }
  const cyclic = sizes.filter((s) => s >= 2).reduce((s, v) => s + v, 0);
  return { levels, acyclicShare: n ? (n - cyclic) / n : 0 };
}

export function fingerprint(n: number, pairs: [number, number][], s: StructuralMetrics, files = n): Fingerprint {
  const bridges = bridgeCount(undirectedAdjacency(n, pairs));
  const { levels, acyclicShare } = hierarchyParts(n, pairs);
  const avgDegree = n ? (2 * s.E) / n : 0;
  const depthScale = n >= 2 ? 2 * Math.log2(n) : 1;
  return {
    scale: clamp((100 * Math.log10(Math.max(1, files))) / 4),
    connectivity: clamp((100 * avgDegree) / 8),
    centralization: clamp(100 * s.centralization),
    modularity: clamp(100 * s.modularity),
    cyclicity: clamp(s.E ? (100 * (s.E - bridges)) / s.E : 0),
    independence: clamp(100 * (1 - s.crossCommunityRatio)),
    hierarchy: clamp(100 * acyclicShare * Math.min(1, levels / depthScale)),
    uniformity: clamp(100 * (1 - gini(s.degrees))),
  };
}
