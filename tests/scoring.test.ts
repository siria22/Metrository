import { describe, expect, it } from 'vitest';
import { betweenness, undirectedAdjacency } from '../src/graph/algorithms';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { nmi } from '../src/pipeline/quality';
import { planted, synthetic } from '../src/synthetic/graphs';

/** Independent oracle: all-pairs BFS with path counting. */
function bruteBetweenness(n: number, pairs: [number, number][]): number[] {
  const adj = Array.from({ length: n }, () => [] as number[]);
  for (const [a, b] of pairs) {
    adj[a].push(b);
    adj[b].push(a);
  }
  const dist: number[][] = [];
  const sigma: number[][] = [];
  for (let s = 0; s < n; s++) {
    const d = new Array(n).fill(-1);
    const sg = new Array(n).fill(0);
    d[s] = 0;
    sg[s] = 1;
    const q = [s];
    while (q.length) {
      const v = q.shift()!;
      for (const w of adj[v]) {
        if (d[w] < 0) {
          d[w] = d[v] + 1;
          q.push(w);
        }
        if (d[w] === d[v] + 1) sg[w] += sg[v];
      }
    }
    dist.push(d);
    sigma.push(sg);
  }
  const bc = new Array(n).fill(0);
  for (let s = 0; s < n; s++)
    for (let t = s + 1; t < n; t++) {
      if (dist[s][t] <= 0) continue;
      for (let v = 0; v < n; v++) {
        if (v === s || v === t || dist[s][v] < 0 || dist[v][t] < 0) continue;
        if (dist[s][v] + dist[v][t] === dist[s][t]) bc[v] += (sigma[s][v] * sigma[v][t]) / sigma[s][t];
      }
    }
  return bc;
}

const SMALL: Record<string, [number, [number, number][]]> = {
  star: [6, [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5]]],
  path: [6, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]],
  cycle: [7, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0]]],
  grid: [9, [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [0, 3], [3, 6], [1, 4], [4, 7], [2, 5], [5, 8]]],
  twoComponents: [8, [[0, 1], [1, 2], [2, 0], [2, 3], [4, 5], [5, 6], [6, 7], [7, 4], [4, 6]]],
};

describe('betweenness centrality (LA2)', () => {
  for (const [name, [n, pairs]] of Object.entries(SMALL)) {
    it(`${name}: Brandes equals the all-pairs count`, () => {
      const got = betweenness(n, undirectedAdjacency(n, pairs));
      const want = bruteBetweenness(n, pairs);
      got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 9));
    });
  }

  it('samples pivots deterministically on big graphs', () => {
    const raw = synthetic('sbm', 3000);
    const idx = new Map(raw.files.map((f, i) => [f.id, i]));
    const adj = undirectedAdjacency(
      raw.files.length,
      raw.edges.map((e) => [idx.get(e.source)!, idx.get(e.target)!] as [number, number]),
    );
    const a = betweenness(raw.files.length, adj, { exactLimit: 1000, samples: 128, seed: 5 });
    const b = betweenness(raw.files.length, adj, { exactLimit: 1000, samples: 128, seed: 5 });
    expect(a).toEqual(b);
    expect(a.some((v) => v > 0)).toBe(true);
  });
});

describe('station and transfer scores are computed separately (LA2)', () => {
  const raw = synthetic('crossheavy', 600);
  const base = generate(raw, withConfig({}));
  const files = Object.keys(base.scored.scores);

  it('station weights do not move transfer scores', () => {
    const res = generate(raw, withConfig({ scoring: { weights: { pagerank: 1, fanIn: 0, fanOut: 0, loc: 0, betweenness: 0 } } }));
    expect(files.some((f) => res.scored.scores[f].station !== base.scored.scores[f].station)).toBe(true);
    for (const f of files) expect(res.scored.scores[f].transfer).toBe(base.scored.scores[f].transfer);
  });

  it('transfer weights do not move station scores', () => {
    const res = generate(raw, withConfig({ scoring: { transferWeights: { cross: 0, lines: 1, ratio: 0, cities: 0 } } }));
    expect(files.some((f) => res.scored.scores[f].transfer !== base.scored.scores[f].transfer)).toBe(true);
    for (const f of files) expect(res.scored.scores[f].station).toBe(base.scored.scores[f].station);
  });

  it('betweenness feeds the station score', () => {
    const top = files.reduce((a, b) => (base.scored.scores[a].betweenness >= base.scored.scores[b].betweenness ? a : b));
    expect(base.scored.scores[top].betweenness).toBeGreaterThan(0);
  });
});

/** Planted graphs: logical groups span several modules whose folder names do not reveal the group. */
const PLANTED = [
  { groups: 6, modulesPerGroup: 4, filesPerModule: 12, pGroup: 0.6, pOut: 0.05 },
  { groups: 6, modulesPerGroup: 4, filesPerModule: 12, pGroup: 0.4, pOut: 0.1 },
  { groups: 6, modulesPerGroup: 4, filesPerModule: 12, pGroup: 0.3, pOut: 0.15 },
  { groups: 8, modulesPerGroup: 3, filesPerModule: 20, pGroup: 0.5, pOut: 0.08 },
  { groups: 5, modulesPerGroup: 6, filesPerModule: 8, pGroup: 0.5, pOut: 0.08 },
  { groups: 10, modulesPerGroup: 3, filesPerModule: 10, pGroup: 0.5, pOut: 0.06 },
];

export function clusteringScores(method: 'merge' | 'louvain'): number[] {
  return PLANTED.map((o) => {
    const { raw, truth } = planted({ ...o, seed: 3 });
    const res = generate(raw, withConfig({ clustering: { maxLines: o.groups, method } }));
    const files = Object.keys(truth).sort();
    return nmi(
      files.map((f) => res.clustered.fileLine[f]),
      files.map((f) => String(truth[f])),
    );
  });
}

describe('line clustering method (LA2)', () => {
  it('nmi is 1 for identical partitions and 0 for independent ones', () => {
    expect(nmi(['a', 'a', 'b', 'b'], ['x', 'x', 'y', 'y'])).toBeCloseTo(1, 9);
    expect(nmi(['a', 'b', 'a', 'b'], ['x', 'x', 'y', 'y'])).toBeCloseTo(0, 9);
  });

  it('the default method recovers planted groups at least as well as the other', () => {
    const merge = clusteringScores('merge');
    const louvain = clusteringScores('louvain');
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const def = withConfig({}).clustering.method;
    const [mine, other] = def === 'merge' ? [mean(merge), mean(louvain)] : [mean(louvain), mean(merge)];
    console.log(`NMI merge ${merge.map((x) => x.toFixed(3)).join(' ')} mean ${mean(merge).toFixed(3)}`);
    console.log(`NMI louvain ${louvain.map((x) => x.toFixed(3)).join(' ')} mean ${mean(louvain).toFixed(3)}`);
    expect(mine).toBeGreaterThanOrEqual(other);
  });
});
