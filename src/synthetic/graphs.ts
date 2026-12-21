import type { DependencyEdge, FileNode, RawGraph } from '../ir/types';
import { cmp, rng } from '../ir/util';

export type SyntheticKind =
  | 'star'
  | 'path'
  | 'cycle'
  | 'grid'
  | 'caveman'
  | 'sbm'
  | 'components'
  | 'tree'
  | 'mixed'
  | 'crossheavy'
  | 'manymodules'
  | 'isolated';

export const SYNTHETIC_KINDS: SyntheticKind[] = [
  'star',
  'path',
  'cycle',
  'grid',
  'caveman',
  'sbm',
  'components',
  'tree',
  'mixed',
  'crossheavy',
  'manymodules',
  'isolated',
];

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
    case 'tree': {
      // Balanced 3-ary tree; the root imports its children. Modules are the depth-2 subtrees.
      const nodes: string[] = [];
      const top = (i: number): number[] => {
        const path: number[] = [];
        while (i > 0) {
          path.unshift((i - 1) % 3);
          i = Math.floor((i - 1) / 3);
        }
        return path;
      };
      for (let i = 0; i < n; i++) {
        const p = top(i);
        const dir = p.length === 0 ? 'src' : p.length === 1 ? `src/t${p[0]}` : `src/t${p[0]}/t${p[0]}${p[1]}`;
        nodes.push(b.file(`${dir}/n${pad(i)}.ts`));
      }
      for (let i = 1; i < n; i++) b.edge(nodes[Math.floor((i - 1) / 3)], nodes[i]);
      break;
    }
    case 'mixed': {
      // One big module, a few medium ones and many tiny ones.
      const sizes: number[] = [];
      let left = n;
      let share = 0.4;
      while (left > 0) {
        const s = Math.max(2, Math.min(left, Math.round(n * share)));
        sizes.push(s);
        left -= s;
        share = Math.max(0.004, share * 0.55);
      }
      const mods: string[][] = sizes.map((size, mi) => Array.from({ length: size }, (_, k) => b.file(`src/part${pad(mi, 2)}/f${pad(mi * 1000 + k, 5)}.ts`)));
      const all = mods.flat();
      mods.forEach((files) => {
        for (let k = 1; k < files.length; k++) {
          b.edge(files[k], files[Math.floor(rand() * k)]);
          if (rand() < 0.4) b.edge(files[k], files[Math.floor(rand() * files.length)]);
        }
        b.edge(files[0], mods[0][Math.floor(rand() * mods[0].length)]);
      });
      for (let k = 0; k < n * 0.05; k++) b.edge(all[Math.floor(rand() * all.length)], all[Math.floor(rand() * all.length)]);
      break;
    }
    case 'crossheavy': {
      // Eight modules where half of all imports cross module borders.
      const nodes = Array.from({ length: n }, (_, i) => b.file(bandPath(i, n, 8)));
      for (let i = 1; i < n; i++) {
        const lo = Math.floor(i / Math.ceil(n / 8)) * Math.ceil(n / 8);
        b.edge(nodes[i], nodes[lo + Math.floor(rand() * Math.max(1, Math.min(i, n - 1) - lo + 1))]);
        b.edge(nodes[i], nodes[Math.floor(rand() * n)]);
        if (rand() < 0.5) b.edge(nodes[i], nodes[Math.floor(rand() * n)]);
      }
      break;
    }
    case 'manymodules': {
      // Few files per module: two files in each top folder. Six hidden areas shape the imports.
      const areas = 6;
      const per = Math.ceil(n / areas);
      const nodes = Array.from({ length: n }, (_, i) => b.file(`src/m${pad(Math.floor(i / 2), 3)}/f${pad(i)}.ts`));
      for (let i = 0; i < n; i++) {
        const area = Math.floor(i / per);
        const lo = area * per;
        const hi = Math.min(n, lo + per);
        if (i % 2 === 1) b.edge(nodes[i], nodes[i - 1]);
        b.edge(nodes[i], nodes[lo + Math.floor(rand() * (hi - lo))]);
        if (rand() < 0.08) b.edge(nodes[i], nodes[Math.floor(rand() * n)]);
      }
      break;
    }
    case 'isolated': {
      // A connected core, a quarter of files with no imports at all, and many two-file pairs.
      const core = Math.floor(n * 0.6);
      const pairs = Math.floor(n * 0.15 / 2);
      const nodes = Array.from({ length: core }, (_, i) => b.file(bandPath(i, core, Math.max(4, Math.round(m * 0.6)))));
      for (let i = 1; i < core; i++) {
        b.edge(nodes[i], nodes[Math.floor(rand() * i)]);
        if (rand() < 0.5) b.edge(nodes[i], nodes[Math.floor(rand() * core)]);
      }
      for (let k = 0; k < pairs; k++) b.edge(b.file(`scripts/pair${pad(k, 3)}/a.ts`), b.file(`scripts/pair${pad(k, 3)}/b.ts`));
      for (let i = core + pairs * 2; i < n; i++) b.file(`tools/lone${pad(i)}.ts`);
      break;
    }
  }
  return b.build(name);
}

export interface PlantedOptions {
  groups: number;
  modulesPerGroup: number;
  filesPerModule: number;
  /** Chance per file of an import into another module of the same group. */
  pGroup: number;
  /** Chance per file of an import into another group. */
  pOut: number;
  seed?: number;
}

/**
 * A graph with known logical groups: each group spans several modules whose folder names do not
 * reveal the group. Used to score line clustering against the truth.
 */
export function planted(o: PlantedOptions): { raw: RawGraph; truth: Record<string, number> } {
  const rand = rng((o.seed ?? 1) * 104729 + o.groups * 31 + o.modulesPerGroup);
  const b = new Builder(rand);
  const total = o.groups * o.modulesPerGroup;
  const names = Array.from({ length: total }, (_, i) => i);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const truth: Record<string, number> = {};
  const mods: string[][] = [];
  for (let g = 0; g < o.groups; g++)
    for (let k = 0; k < o.modulesPerGroup; k++) {
      const mi = g * o.modulesPerGroup + k;
      const files = Array.from({ length: o.filesPerModule }, (_, f) => b.file(`src/m${pad(names[mi], 3)}/f${pad(mi * 100 + f, 5)}.ts`));
      files.forEach((f) => (truth[f] = g));
      mods.push(files);
    }
  const pick = (list: string[]) => list[Math.floor(rand() * list.length)];
  for (let mi = 0; mi < total; mi++) {
    const g = Math.floor(mi / o.modulesPerGroup);
    const files = mods[mi];
    for (let f = 0; f < files.length; f++) {
      if (f > 0) b.edge(files[f], files[Math.floor(rand() * f)]);
      b.edge(files[f], pick(files));
      if (rand() < o.pGroup) {
        const other = g * o.modulesPerGroup + Math.floor(rand() * o.modulesPerGroup);
        if (other !== mi) b.edge(files[f], pick(mods[other]));
      }
      if (rand() < o.pOut) {
        const og = (g + 1 + Math.floor(rand() * (o.groups - 1))) % o.groups;
        b.edge(files[f], pick(mods[og * o.modulesPerGroup + Math.floor(rand() * o.modulesPerGroup)]));
      }
    }
  }
  return { raw: b.build(`planted-${o.groups}x${o.modulesPerGroup}`), truth };
}

/** Graph families used to calibrate and test the archetype classifier (input doc §29 Phase A). */
export type FamilyKind = 'star' | 'path' | 'cycle' | 'grid' | 'sbm' | 'caveman' | 'tree';
export const FAMILY_KINDS: FamilyKind[] = ['star', 'path', 'cycle', 'grid', 'sbm', 'caveman', 'tree'];

/**
 * One member of a family: the pure shape with seeded noise that keeps the shape (a few short
 * chords, a few missing grid links, uneven caves and branching), so seeds really differ.
 */
export function family(kind: FamilyKind, n: number, seed: number): RawGraph {
  const rand = rng(seed * 15485863 + n * 31 + kind.length);
  const b = new Builder(rand);
  const m = moduleCount(n);
  const nodes = Array.from({ length: n }, (_, i) => b.file(bandPath(i, n, m)));
  switch (kind) {
    case 'star':
      for (let i = 1; i < n; i++) {
        b.edge(nodes[i], nodes[0]);
        if (rand() < 0.01) b.edge(nodes[i], nodes[1 + Math.floor(rand() * (n - 1))]);
      }
      break;
    case 'path':
    case 'cycle':
      for (let i = 0; i + 1 < n; i++) {
        b.edge(nodes[i], nodes[i + 1]);
        if (i + 2 < n && rand() < 0.02) b.edge(nodes[i], nodes[i + 2]);
      }
      if (kind === 'cycle') b.edge(nodes[n - 1], nodes[0]);
      break;
    case 'grid': {
      const w = Math.ceil(Math.sqrt(n));
      for (let i = 0; i < n; i++) {
        if ((i + 1) % w !== 0 && i + 1 < n && rand() >= 0.03) b.edge(nodes[i], nodes[i + 1]);
        if (i + w < n && rand() >= 0.03) b.edge(nodes[i], nodes[i + w]);
      }
      break;
    }
    case 'sbm':
      return synthetic('sbm', n, seed);
    case 'caveman': {
      const caves: number[][] = [];
      for (let i = 0; i < n; ) {
        const size = Math.min(n - i, 5 + Math.floor(rand() * 3));
        caves.push(Array.from({ length: size }, (_, k) => i + k));
        i += size;
      }
      caves.forEach((cave, c) => {
        for (let x = 0; x < cave.length; x++) for (let y = x + 1; y < cave.length; y++) b.edge(nodes[cave[x]], nodes[cave[y]]);
        const next = caves[(c + 1) % caves.length];
        b.edge(nodes[cave[cave.length - 1]], nodes[next[0]]);
        if (rand() < 0.1) b.edge(nodes[cave[0]], nodes[caves[Math.floor(rand() * caves.length)][0]]);
      });
      break;
    }
    case 'tree': {
      let next = 1;
      for (let p = 0; p < n && next < n; p++) {
        const kids = 2 + Math.floor(rand() * 3);
        for (let k = 0; k < kids && next < n; k++) b.edge(nodes[p], nodes[next++]);
      }
      break;
    }
  }
  return b.build(`family-${kind}-${n}-${seed}`);
}

/**
 * A monorepo of workspace packages that import each other a little: package sizes 45%, 30%, 25%
 * and about `coupling` of each file's imports going to another package. Not in SYNTHETIC_KINDS.
 */
export function workspaces(n: number, coupling = 0.03, seed = 1): RawGraph {
  const rand = rng(seed * 104723 + n);
  const b = new Builder(rand);
  const shares = [0.45, 0.3, 0.25];
  const names = ['app', 'core', 'ui'];
  const pkgs: string[][] = [];
  let i = 0;
  shares.forEach((share, p) => {
    const count = p === shares.length - 1 ? n - i : Math.round(n * share);
    const root = `packages/${names[p]}`;
    b.packages.add(root);
    const parts = ['api', 'model', 'util', 'view'];
    pkgs.push(Array.from({ length: count }, (_, k) => b.file(`${root}/src/${parts[k % parts.length]}/f${pad(i + k)}.ts`)));
    i += count;
  });
  pkgs.forEach((files, p) => {
    for (let k = 1; k < files.length; k++) {
      b.edge(files[k], files[Math.floor(rand() * k)]);
      if (rand() < 0.6) b.edge(files[k], files[Math.floor(rand() * files.length)]);
      if (rand() < coupling * 2 && p > 0) b.edge(pkgs[0][Math.floor(rand() * pkgs[0].length)], files[k]);
    }
  });
  return b.build(`workspaces-${n}`);
}
