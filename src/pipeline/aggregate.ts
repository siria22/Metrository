import type { AggregationConfig } from '../ir/config';
import type { CleanGraph, FileId, ModuleEdge, ModuleGraph, ModuleId, ModuleNode } from '../ir/types';
import { basename, cmp, dirname, pairKey, stripExt } from '../ir/util';
import { louvain, type WEdge } from './louvain';

const TRANSPARENT = new Set(['src', 'lib', 'source']);

function packageRootOf(file: string, roots: string[]): string {
  for (const r of roots) if (file.startsWith(`${r}/`)) return r;
  return '';
}

/** exp(entropy) of the module size distribution: 4 equal modules give 4, one giant module gives about 1. */
export function effectiveCount(map: Record<FileId, ModuleId>): number {
  const sizes = new Map<ModuleId, number>();
  for (const m of Object.values(map)) sizes.set(m, (sizes.get(m) ?? 0) + 1);
  const total = Object.keys(map).length || 1;
  let h = 0;
  for (const n of sizes.values()) {
    const p = n / total;
    h -= p * Math.log(p);
  }
  return Math.exp(h);
}

/** Physical module of a file: its package root plus `depth` directory levels (src/lib do not count). */
export function moduleAt(file: string, depth: number, roots: string[]): ModuleId {
  const root = packageRootOf(file, roots);
  const rel = root ? file.slice(root.length + 1) : file;
  const dirs = dirname(rel).split('/').filter((s) => s !== '');
  const keep = dirs.length > 0 && TRANSPARENT.has(dirs[0]) ? depth + 1 : depth;
  const parts = [root, ...dirs.slice(0, keep)].filter((s) => s !== '');
  return parts.length ? parts.join('/') : '.';
}

function displayName(id: ModuleId, repoName: string): string {
  if (id === '.') return repoName;
  const segs = id.split('/');
  const last = segs[segs.length - 1];
  if (TRANSPARENT.has(last) && segs.length > 1) return segs[segs.length - 2];
  return last;
}

/** Stage B: aggregates the file graph into physical modules. */
export function aggregateModules(clean: CleanGraph, cfg: AggregationConfig): ModuleGraph {
  const roots = [...clean.packages].sort((a, b) => b.length - a.length || cmp(a, b));
  const fileIds = clean.files.map((f) => f.id);
  let strategy: string;
  let fileModule: Record<FileId, ModuleId> = {};

  const assign = (depth: number) => {
    const map: Record<FileId, ModuleId> = {};
    for (const f of fileIds) map[f] = moduleAt(f, depth, roots);
    return map;
  };

  if (cfg.depth !== 'auto') {
    fileModule = assign(cfg.depth);
    strategy = `directory depth ${cfg.depth}`;
  } else {
    // Shallowest depth whose module sizes are spread enough (effective count, not raw count:
    // one giant folder plus many tiny ones should not pass).
    let best = { depth: 0, eff: -1, map: {} as Record<FileId, ModuleId> };
    for (let d = 0; d <= 4; d++) {
      const map = assign(d);
      const eff = effectiveCount(map);
      if (eff > best.eff + 1e-9) best = { depth: d, eff, map };
      if (eff >= cfg.minModules) {
        best = { depth: d, eff, map };
        break;
      }
    }
    fileModule = best.map;
    strategy = `directory depth ${best.depth}`;
    const split = splitLarge(fileIds, fileModule, best.depth, roots, cfg.maxModuleShare);
    if (split.count > 0) {
      fileModule = split.map;
      strategy += ` + ${split.count} large split`;
    }
  }

  if (effectiveCount(fileModule) < cfg.minModules && fileIds.length >= 12) {
    fileModule = splitByCommunities(clean, fileModule);
    strategy += ' + community split';
  }

  return buildModuleGraph(clean, fileModule, strategy);
}

/** Splits modules holding more than `share` of all files one directory level deeper, while that still divides them. */
function splitLarge(fileIds: FileId[], start: Record<FileId, ModuleId>, depth: number, roots: string[], share: number) {
  const map = { ...start };
  const fileDepth = new Map(fileIds.map((f) => [f, depth]));
  const stuck = new Set<ModuleId>();
  let count = 0;
  for (let round = 0; round < 6; round++) {
    const sizes = new Map<ModuleId, FileId[]>();
    for (const f of fileIds) sizes.set(map[f], [...(sizes.get(map[f]) ?? []), f]);
    const limit = Math.max(24, share * fileIds.length);
    const big = [...sizes.entries()].filter(([m, fs]) => fs.length > limit && !stuck.has(m)).sort((a, b) => cmp(a[0], b[0]));
    if (big.length === 0) break;
    for (const [m, fs] of big) {
      const next = new Map(fs.map((f) => [f, moduleAt(f, fileDepth.get(f)! + 1, roots)]));
      if (new Set(next.values()).size < 2) {
        stuck.add(m);
        continue;
      }
      for (const f of fs) {
        map[f] = next.get(f)!;
        fileDepth.set(f, fileDepth.get(f)! + 1);
      }
      count++;
    }
  }
  return { map, count };
}

/** When directories give too few groups, split each module along its internal dependency communities. */
function splitByCommunities(clean: CleanGraph, fileModule: Record<FileId, ModuleId>): Record<FileId, ModuleId> {
  const ids = clean.files.map((f) => f.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const edges: WEdge[] = [];
  const fanIn = new Map<string, number>();
  for (const e of clean.edges) {
    fanIn.set(e.target, (fanIn.get(e.target) ?? 0) + 1);
    if (fileModule[e.source] !== fileModule[e.target]) continue;
    edges.push({ a: index.get(e.source)!, b: index.get(e.target)!, w: e.weight });
  }
  const comm = louvain(ids.length, edges);
  const groups = new Map<string, FileId[]>();
  ids.forEach((id, i) => {
    const key = `${fileModule[id]}#${comm[i]}`;
    const g = groups.get(key) ?? [];
    g.push(id);
    groups.set(key, g);
  });
  const out: Record<FileId, ModuleId> = {};
  const rest = new Map<ModuleId, FileId[]>();
  for (const files of groups.values()) {
    const mod = fileModule[files[0]];
    if (files.length < 3) {
      const r = rest.get(mod) ?? [];
      r.push(...files);
      rest.set(mod, r);
      continue;
    }
    const hub = [...files].sort((a, b) => (fanIn.get(b) ?? 0) - (fanIn.get(a) ?? 0) || cmp(a, b))[0];
    const id = `${mod === '.' ? '' : `${mod}/`}~${stripExt(basename(hub))}`;
    for (const f of files) out[f] = id;
  }
  for (const [mod, files] of rest) for (const f of files) out[f] = mod;
  return out;
}

export function buildModuleGraph(clean: CleanGraph, fileModule: Record<FileId, ModuleId>, strategy: string): ModuleGraph {
  const loc = new Map(clean.files.map((f) => [f.id, f.loc]));
  const mods = new Map<ModuleId, ModuleNode>();
  for (const f of clean.files) {
    const id = fileModule[f.id];
    const m = mods.get(id) ?? { id, name: '', files: [], loc: 0 };
    m.files.push(f.id);
    m.loc += loc.get(f.id) ?? 0;
    mods.set(id, m);
  }
  const names = new Map<string, number>();
  for (const m of mods.values()) {
    m.name = displayName(m.id.replace(/\/~/, '/').replace(/^~/, ''), clean.meta.name);
    names.set(m.name, (names.get(m.name) ?? 0) + 1);
  }
  for (const m of mods.values()) {
    if ((names.get(m.name) ?? 0) > 1 && m.id.includes('/')) {
      const segs = m.id.replace(/~/g, '').split('/').filter((s) => !TRANSPARENT.has(s));
      if (segs.length >= 2) m.name = `${segs[segs.length - 2]}/${segs[segs.length - 1]}`;
    }
  }

  const agg = new Map<string, { a: ModuleId; b: ModuleId; edges: number; pairs: Set<string>; ab: boolean; ba: boolean }>();
  for (const e of clean.edges) {
    const ma = fileModule[e.source];
    const mb = fileModule[e.target];
    if (ma === mb) continue;
    const key = pairKey(ma, mb);
    const [a, b] = ma < mb ? [ma, mb] : [mb, ma];
    const rec = agg.get(key) ?? { a, b, edges: 0, pairs: new Set<string>(), ab: false, ba: false };
    rec.edges += e.weight;
    rec.pairs.add(pairKey(e.source, e.target));
    if (ma === a) rec.ab = true;
    else rec.ba = true;
    agg.set(key, rec);
  }
  const edges: ModuleEdge[] = [...agg.values()]
    .map((r) => {
      const sa = mods.get(r.a)!.files.length;
      const sb = mods.get(r.b)!.files.length;
      return {
        a: r.a,
        b: r.b,
        edges: r.edges,
        pairs: r.pairs.size,
        bidirectional: r.ab && r.ba,
        weight: r.pairs.size / Math.sqrt(sa * sb),
      };
    })
    .sort((x, y) => cmp(x.a, y.a) || cmp(x.b, y.b));

  return {
    modules: [...mods.values()].map((m) => ({ ...m, files: m.files.sort(cmp) })).sort((x, y) => cmp(x.id, y.id)),
    edges,
    fileModule,
    strategy,
  };
}
