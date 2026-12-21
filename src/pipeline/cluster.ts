import type { ClusteringConfig } from '../ir/config';
import type { ClusteredGraph, Line, ModuleGraph, ModuleId } from '../ir/types';
import { cmp, pairKey } from '../ir/util';

const TRANSPARENT = new Set(['src', 'lib', 'source']);

interface Group {
  id: string;
  modules: ModuleId[];
  files: number;
}

/**
 * Stage C: turns physical modules into logical lines.
 * Modules are atomic. When there are more modules than lines allowed, the pair with the strongest
 * size-normalised association (linked file pairs / sqrt(size a * size b)) merges first, so a big
 * group does not swallow everything. Nothing merges below the cap.
 */
export function clusterModules(mg: ModuleGraph, cfg: ClusteringConfig): ClusteredGraph {
  const size = new Map(mg.modules.map((m) => [m.id, m.files.length]));
  const groups = new Map<string, Group>();
  for (const m of mg.modules) groups.set(m.id, { id: m.id, modules: [m.id], files: m.files.length });

  const pairs = new Map<string, number>();
  for (const e of mg.edges) pairs.set(pairKey(e.a, e.b), e.pairs);
  const assoc = (a: string, b: string) => {
    const p = pairs.get(pairKey(a, b));
    return p ? p / Math.sqrt(groups.get(a)!.files * groups.get(b)!.files) : 0;
  };
  const neighbors = (g: string) => {
    const out: [string, number][] = [];
    for (const other of groups.keys()) {
      if (other === g) continue;
      const v = assoc(g, other);
      if (v > 0) out.push([other, v]);
    }
    return out;
  };

  const merge = (keepId: string, goneId: string) => {
    const keep = groups.get(keepId)!;
    const gone = groups.get(goneId)!;
    keep.modules.push(...gone.modules);
    keep.files += gone.files;
    groups.delete(goneId);
    for (const other of groups.keys()) {
      if (other === keepId) continue;
      const v = (pairs.get(pairKey(goneId, other)) ?? 0) + (pairs.get(pairKey(keepId, other)) ?? 0);
      pairs.delete(pairKey(goneId, other));
      if (v > 0) pairs.set(pairKey(keepId, other), v);
    }
    pairs.delete(pairKey(keepId, goneId));
  };

  const orderPair = (a: string, b: string): [string, string] => {
    const ga = groups.get(a)!;
    const gb = groups.get(b)!;
    if (ga.files !== gb.files) return ga.files > gb.files ? [a, b] : [b, a];
    return a < b ? [a, b] : [b, a];
  };

  const smallest = (except?: string) =>
    [...groups.values()]
      .filter((g) => g.id !== except)
      .sort((x, y) => x.files - y.files || cmp(x.id, y.id))[0];

  // Smallest group first: it joins the neighbour with the best association plus path affinity
  // (sibling folders such as adapters/bun and adapters/deno belong together). Big physical
  // modules are therefore the last to merge.
  const segs = new Map(mg.modules.map((m) => [m.id, m.id.split('/').filter((x) => x !== '.' && !TRANSPARENT.has(x))]));
  const affinity = (a: Group, b: Group) => {
    let best = 0;
    for (const ma of a.modules)
      for (const mb of b.modules) {
        const sa = segs.get(ma)!;
        const sb = segs.get(mb)!;
        let k = 0;
        while (k < sa.length && k < sb.length && sa[k] === sb[k]) k++;
        const v = k / Math.max(sa.length, sb.length, 1);
        if (v > best) best = v;
      }
    return best;
  };
  while (groups.size > Math.max(1, cfg.maxLines)) {
    const g = smallest()!;
    let best: { id: string; v: number; mods: number; files: number } | null = null;
    for (const other of [...groups.values()].sort((x, y) => cmp(x.id, y.id))) {
      if (other.id === g.id) continue;
      const v = assoc(g.id, other.id) + affinity(g, other);
      if (v <= 0) continue;
      const tie = best && Math.abs(v - best.v) <= 1e-12;
      // On a tie, join the group that already gathers siblings, then the smaller one.
      const better =
        !best ||
        v > best.v + 1e-12 ||
        (tie && (other.modules.length > best.mods || (other.modules.length === best.mods && other.files < best.files)));
      if (better) best = { id: other.id, v, mods: other.modules.length, files: other.files };
    }
    const target = best ? best.id : smallest(g.id)!.id;
    const [keep, gone] = orderPair(target, g.id);
    merge(keep, gone);
  }

  // Lines with fewer than minLineFiles files join their strongest neighbour.
  for (;;) {
    if (groups.size <= 1) break;
    const tiny = [...groups.values()]
      .filter((g) => g.files < cfg.minLineFiles)
      .sort((x, y) => x.files - y.files || cmp(x.id, y.id))[0];
    if (!tiny) break;
    const nb = neighbors(tiny.id).sort((x, y) => y[1] - x[1] || cmp(x[0], y[0]))[0];
    const target = nb ? nb[0] : smallest(tiny.id)!.id;
    const [keep, gone] = orderPair(target, tiny.id);
    merge(keep, gone);
  }

  const modName = new Map(mg.modules.map((m) => [m.id, m.name]));
  const modFiles = new Map(mg.modules.map((m) => [m.id, m.files]));
  const sorted = [...groups.values()]
    .map((g) => {
      const mods = [...g.modules].sort((x, y) => (size.get(y) ?? 0) - (size.get(x) ?? 0) || cmp(x, y));
      return { ...g, modules: mods, primary: mods[0] };
    })
    .sort((x, y) => y.files - x.files || cmp(x.primary, y.primary));

  const groupName = (mods: ModuleId[], primary: ModuleId): [string, number] => {
    if (mods.length < 2) return [modName.get(primary) ?? primary, 0];
    const lists = mods.map((m) => segs.get(m) ?? []);
    let k = 0;
    while (lists.every((l) => k < l.length && l[k] === lists[0][k])) k++;
    return k > 0 ? [lists[0][k - 1], 0] : [modName.get(primary) ?? primary, mods.length - 1];
  };
  const lines: Line[] = sorted.map((g, i) => ({
    id: `L${String(i + 1).padStart(2, '0')}`,
    index: i,
    name: groupName(g.modules, g.primary)[0],
    nameExtra: groupName(g.modules, g.primary)[1],
    modules: [...g.modules].sort(cmp),
    files: g.modules.flatMap((m) => modFiles.get(m) ?? []).sort(cmp),
    city: 'C1',
  }));
  const fileLine: Record<string, string> = {};
  const moduleLine: Record<string, string> = {};
  for (const l of lines) {
    for (const f of l.files) fileLine[f] = l.id;
    for (const m of l.modules) moduleLine[m] = l.id;
  }
  return { lines, cities: [{ id: 'C1', lines: lines.map((l) => l.id) }], fileLine, moduleLine };
}
