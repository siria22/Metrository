import type { DependencyEdge, FileNode, RawGraph } from '../ir/types';
import { cmp, rng } from '../ir/util';

export type SyntheticKind = 'star' | 'path' | 'cycle' | 'grid' | 'caveman' | 'sbm' | 'components';

export const SYNTHETIC_KINDS: SyntheticKind[] = ['star', 'path', 'cycle', 'grid', 'caveman', 'sbm', 'components'];

const pad = (n: number, w = 4) => String(n).padStart(w, '0');

class Builder {
  files = new Map<string, FileNode>();
  edges = new Map<string, DependencyEdge>();
  packages = new Set<string>();
  constructor(private rand: () => number) {}

  file(path: string): string {
    if (!this.files.has(path)) this.files.set(path, { id: path, loc: 20 + Math.floor(this.rand() * 300) });
    return path;
  }

  edge(source: string, target: string): void {
    if (source === target) return;
    const id = `${source}>${target}:import`;
    if (!this.edges.has(id)) this.edges.set(id, { id, source, target, kind: 'import', weight: 1 });
  }

  build(name: string): RawGraph {
    return {
      meta: { owner: 'synthetic', name, ref: 'main', treeSha: name },
      files: [...this.files.values()].sort((a, b) => cmp(a.id, b.id)),
      edges: [...this.edges.values()].sort((a, b) => cmp(a.id, b.id)),
      packages: [...this.packages].sort(cmp),
    };
  }
}

function moduleCount(n: number): number {
  return Math.max(4, Math.min(24, Math.round(Math.sqrt(n) / 2)));
}

/** Node i of n lives in one of m module directories, in contiguous bands. */
function bandPath(i: number, n: number, m: number, prefix = 'src'): string {
  const mod = Math.min(m - 1, Math.floor((i * m) / n));
  return `${prefix}/mod${pad(mod, 2)}/f${pad(i)}.ts`;
}

/** Deterministic synthetic repositories for tests and the offline demo. */
export function synthetic(kind: SyntheticKind, n: number, seed = 1): RawGraph {
  const rand = rng(seed * 7919 + n);
  const b = new Builder(rand);
  const m = moduleCount(n);
  const name = `${kind}-${n}`;

  switch (kind) {
    case 'star': {
      const hub = b.file('src/core/hub.ts');
      for (let i = 1; i < n; i++) b.edge(b.file(bandPath(i, n, m)), hub);
      break;
    }
    case 'path':
    case 'cycle': {
      const nodes = Array.from({ length: n }, (_, i) => b.file(bandPath(i, n, m)));
      for (let i = 0; i + 1 < n; i++) b.edge(nodes[i], nodes[i + 1]);
      if (kind === 'cycle') b.edge(nodes[n - 1], nodes[0]);
      break;
    }
    case 'grid': {
      const w = Math.ceil(Math.sqrt(n));
      const h = Math.ceil(n / w);
      const at = (x: number, y: number) => y * w + x;
      const nodes = Array.from({ length: n }, (_, i) => {
        const y = Math.floor(i / w);
        const band = Math.min(m - 1, Math.floor((y * m) / h));
        return b.file(`src/row${pad(band, 2)}/c${pad(i)}.ts`);
      });
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = at(x, y);
          if (i >= n) continue;
          if (x + 1 < w && at(x + 1, y) < n) b.edge(nodes[i], nodes[at(x + 1, y)]);
          if (at(x, y + 1) < n) b.edge(nodes[i], nodes[at(x, y + 1)]);
        }
      break;
    }
    case 'caveman': {
      const size = 6;
      const caves = Math.max(2, Math.floor(n / size));
      const nodes: string[][] = [];
      for (let c = 0; c < caves; c++) {
        const band = Math.min(m - 1, Math.floor((c * m) / caves));
        nodes.push(Array.from({ length: size }, (_, k) => b.file(`src/cave${pad(band, 2)}/c${pad(c)}_${k}.ts`)));
      }
      for (let c = 0; c < caves; c++) {
        const cave = nodes[c];
        for (let i = 0; i < size; i++) for (let j = i + 1; j < size; j++) b.edge(cave[i], cave[j]);
        b.edge(cave[size - 1], nodes[(c + 1) % caves][0]);
      }
      break;
    }
    case 'sbm': {
      const blocks = 8;
      const per = Math.ceil(n / blocks);
      const nodes = Array.from({ length: n }, (_, i) => {
        const blk = Math.floor(i / per);
        const sub = Math.floor(((i % per) * 3) / per);
        return b.file(`src/block${blk}/part${sub}/f${pad(i)}.ts`);
      });
      for (let i = 0; i < n; i++) {
        const blk = Math.floor(i / per);
        const lo = blk * per;
        const hi = Math.min(n, lo + per);
        for (let k = 0; k < 3; k++) b.edge(nodes[i], nodes[lo + Math.floor(rand() * (hi - lo))]);
        if (rand() < 0.35) b.edge(nodes[i], nodes[Math.floor(rand() * n)]);
      }
      break;
    }
    case 'components': {
      const comps = 5;
      const per = Math.ceil(n / comps);
      let i = 0;
      for (let c = 0; c < comps; c++) {
        const root = `packages/pkg${c}`;
        b.packages.add(root);
        const count = Math.min(per, n - i);
        const nodes = Array.from({ length: count }, (_, k) => b.file(`${root}/src/${k % 3 === 0 ? 'core' : k % 3 === 1 ? 'ui' : 'util'}/f${pad(i + k)}.ts`));
        for (let k = 1; k < count; k++) {
          b.edge(nodes[k], nodes[Math.floor(rand() * k)]);
          if (rand() < 0.5) b.edge(nodes[k], nodes[Math.floor(rand() * count)]);
        }
        i += count;
      }
      break;
    }
  }
  return b.build(name);
}
