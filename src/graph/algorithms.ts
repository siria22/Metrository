// Graph algorithms shared by scoring, metrics and identity. Nodes are 0..n-1; results are deterministic.
import { rng } from '../ir/util';

/** Simple undirected adjacency: no self loops, no duplicate neighbours, neighbours sorted. */
export function undirectedAdjacency(n: number, pairs: [number, number][]): number[][] {
  const sets = Array.from({ length: n }, () => new Set<number>());
  for (const [a, b] of pairs) {
    if (a === b || a < 0 || b < 0 || a >= n || b >= n) continue;
    sets[a].add(b);
    sets[b].add(a);
  }
  return sets.map((s) => [...s].sort((x, y) => x - y));
}

export function directedAdjacency(n: number, pairs: [number, number][]): number[][] {
  const sets = Array.from({ length: n }, () => new Set<number>());
  for (const [a, b] of pairs) if (a !== b && a >= 0 && b >= 0 && a < n && b < n) sets[a].add(b);
  return sets.map((s) => [...s].sort((x, y) => x - y));
}

export interface BetweennessOptions {
  /** Above this node count, pivots are sampled. */
  exactLimit?: number;
  samples?: number;
  seed?: number;
}

/**
 * Brandes betweenness on an unweighted undirected graph; each unordered pair counted once.
 * Large graphs use `samples` seeded pivots scaled by n / samples, so the result stays deterministic.
 */
export function betweenness(n: number, adj: number[][], opts: BetweennessOptions = {}): number[] {
  const exactLimit = opts.exactLimit ?? 1200;
  let sources = Array.from({ length: n }, (_, i) => i);
  let scale = 0.5;
  if (n > exactLimit) {
    const k = Math.min(n, opts.samples ?? 256);
    const rand = rng(opts.seed ?? 17);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [sources[i], sources[j]] = [sources[j], sources[i]];
    }
    sources = sources.slice(0, k).sort((a, b) => a - b);
    scale = (0.5 * n) / k;
  }
  const bc = new Array<number>(n).fill(0);
  const sigma = new Float64Array(n);
  const dist = new Int32Array(n);
  const delta = new Float64Array(n);
  const order = new Int32Array(n);
  for (const s of sources) {
    sigma.fill(0);
    dist.fill(-1);
    delta.fill(0);
    sigma[s] = 1;
    dist[s] = 0;
    let head = 0;
    let tail = 0;
    order[tail++] = s;
    while (head < tail) {
      const v = order[head++];
      for (const w of adj[v]) {
        if (dist[w] < 0) {
          dist[w] = dist[v] + 1;
          order[tail++] = w;
        }
        if (dist[w] === dist[v] + 1) sigma[w] += sigma[v];
      }
    }
    for (let i = tail - 1; i > 0; i--) {
      const w = order[i];
      for (const v of adj[w]) if (dist[v] === dist[w] - 1) delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
      bc[w] += delta[w];
    }
  }
  return bc.map((v) => v * scale);
}

/** Connected components of an undirected graph: component id per node, ids by first node. */
export function components(adj: number[][]): { id: number[]; count: number; sizes: number[] } {
  const n = adj.length;
  const id = new Array<number>(n).fill(-1);
  const sizes: number[] = [];
  for (let s = 0; s < n; s++) {
    if (id[s] >= 0) continue;
    const c = sizes.length;
    let size = 0;
    const stack = [s];
    id[s] = c;
    while (stack.length) {
      const v = stack.pop()!;
      size++;
      for (const w of adj[v])
        if (id[w] < 0) {
          id[w] = c;
          stack.push(w);
        }
    }
    sizes.push(size);
  }
  return { id, count: sizes.length, sizes };
}

/** BFS hop distances from s (-1 when unreachable). */
export function bfs(adj: number[][], s: number): Int32Array {
  const dist = new Int32Array(adj.length).fill(-1);
  dist[s] = 0;
  const q = [s];
  for (let h = 0; h < q.length; h++) {
    const v = q[h];
    for (const w of adj[v])
      if (dist[w] < 0) {
        dist[w] = dist[v] + 1;
        q.push(w);
      }
  }
  return dist;
}

/** Strongly connected components (Tarjan, iterative). Returns component id per node and sizes. */
export function scc(out: number[][]): { id: number[]; sizes: number[] } {
  const n = out.length;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const id = new Array<number>(n).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  let counter = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] >= 0) continue;
    const work: [number, number][] = [[root, 0]];
    index[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = 1;
    while (work.length) {
      const top = work[work.length - 1];
      const v = top[0];
      if (top[1] < out[v].length) {
        const w = out[v][top[1]++];
        if (index[w] < 0) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        work.pop();
        if (work.length) {
          const u = work[work.length - 1][0];
          low[u] = Math.min(low[u], low[v]);
        }
        if (low[v] === index[v]) {
          const c = sizes.length;
          let size = 0;
          for (;;) {
            const w = stack.pop()!;
            onStack[w] = 0;
            id[w] = c;
            size++;
            if (w === v) break;
          }
          sizes.push(size);
        }
      }
    }
  }
  return { id, sizes };
}

/** Number of undirected edges that are bridges (removing one disconnects its component). */
export function bridgeCount(adj: number[][]): number {
  const n = adj.length;
  const disc = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  let time = 0;
  let bridges = 0;
  for (let root = 0; root < n; root++) {
    if (disc[root] >= 0) continue;
    const work: [number, number, number][] = [[root, -1, 0]];
    disc[root] = low[root] = time++;
    while (work.length) {
      const top = work[work.length - 1];
      const [v, parent] = top;
      if (top[2] < adj[v].length) {
        const w = adj[v][top[2]++];
        if (w === parent) continue;
        if (disc[w] < 0) {
          disc[w] = low[w] = time++;
          work.push([w, v, 0]);
        } else low[v] = Math.min(low[v], disc[w]);
      } else {
        work.pop();
        if (parent >= 0) {
          low[parent] = Math.min(low[parent], low[v]);
          if (low[v] > disc[parent]) bridges++;
        }
      }
    }
  }
  return bridges;
}
