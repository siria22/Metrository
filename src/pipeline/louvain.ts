export interface WEdge {
  a: number;
  b: number;
  w: number;
}

/**
 * Deterministic Louvain on an undirected weighted graph of n nodes (0..n-1).
 * Nodes are visited in index order and ties go to the smallest community id,
 * so the same input always gives the same partition. Returns community per node,
 * numbered by first appearance.
 */
export function louvain(n: number, edges: WEdge[], resolution = 1): number[] {
  let membership = Array.from({ length: n }, (_, i) => i);
  let nodeCount = n;
  let level = edges.filter((e) => e.w > 0);
  for (let round = 0; round < 20; round++) {
    const { comm, moved } = onePass(nodeCount, level, resolution);
    if (!moved) break;
    const renum = renumber(comm);
    membership = membership.map((c) => renum.map[c]);
    const agg = new Map<string, WEdge>();
    for (const e of level) {
      const a = renum.map[e.a];
      const b = renum.map[e.b];
      const key = a <= b ? `${a},${b}` : `${b},${a}`;
      const prev = agg.get(key);
      if (prev) prev.w += e.w;
      else agg.set(key, { a: Math.min(a, b), b: Math.max(a, b), w: e.w });
    }
    level = [...agg.values()].sort((x, y) => x.a - y.a || x.b - y.b);
    nodeCount = renum.count;
  }
  return renumber(membership).map;
}

function renumber(comm: number[]): { map: number[]; count: number } {
  const seen = new Map<number, number>();
  const map = comm.map((c) => {
    if (!seen.has(c)) seen.set(c, seen.size);
    return seen.get(c)!;
  });
  return { map, count: seen.size };
}

function onePass(n: number, edges: WEdge[], gamma: number): { comm: number[]; moved: boolean } {
  const adj: { to: number; w: number }[][] = Array.from({ length: n }, () => []);
  const k = new Array<number>(n).fill(0);
  let m2 = 0;
  for (const e of edges) {
    if (e.a === e.b) {
      adj[e.a].push({ to: e.a, w: e.w });
      k[e.a] += 2 * e.w;
      m2 += 2 * e.w;
    } else {
      adj[e.a].push({ to: e.b, w: e.w });
      adj[e.b].push({ to: e.a, w: e.w });
      k[e.a] += e.w;
      k[e.b] += e.w;
      m2 += 2 * e.w;
    }
  }
  const comm = Array.from({ length: n }, (_, i) => i);
  if (m2 === 0) return { comm, moved: false };
  const tot = [...k];
  let moved = false;
  for (let sweep = 0; sweep < 50; sweep++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      const own = comm[i];
      const links = new Map<number, number>();
      for (const { to, w } of adj[i]) {
        if (to === i) continue;
        links.set(comm[to], (links.get(comm[to]) ?? 0) + w);
      }
      tot[own] -= k[i];
      let best = own;
      let bestGain = (links.get(own) ?? 0) - (gamma * tot[own] * k[i]) / m2;
      const cands = [...links.keys()].sort((x, y) => x - y);
      for (const c of cands) {
        const gain = links.get(c)! - (gamma * tot[c] * k[i]) / m2;
        if (gain > bestGain + 1e-12) {
          best = c;
          bestGain = gain;
        }
      }
      tot[best] += k[i];
      if (best !== own) {
        comm[i] = best;
        changed = true;
        moved = true;
      }
    }
    if (!changed) break;
  }
  return { comm, moved };
}
