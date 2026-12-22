import type { ClusteringConfig } from '../ir/config';
import type { CleanGraph, ClusteredGraph, Line, ModuleGraph, ModuleId } from '../ir/types';
import { cmp, pairKey } from '../ir/util';
import { buildModuleGraph } from './aggregate';
import { findCities, type CityPlan } from './cities';
import { louvain } from './louvain';
import { allocate } from './select';
import { followCities, type WarmCity } from './warm';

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
  // Louvain variant: modularity communities of the module graph become the starting groups.
  if (cfg.method === 'louvain' && groups.size > Math.max(1, cfg.maxLines)) {
    const ids = mg.modules.map((m) => m.id);
    const at = new Map(ids.map((id, i) => [id, i]));
    const wedges = mg.edges.map((e) => ({ a: at.get(e.a)!, b: at.get(e.b)!, w: e.weight }));
    // Raise the resolution until there are at least as many communities as lines allowed,
    // so the line slider keeps working; the capping below then merges down.
    const totalFiles = mg.modules.reduce((s, m) => s + m.files.length, 0) || 1;
    const enough = (c: number[]) => {
      const files = new Map<number, number>();
      c.forEach((k, i) => files.set(k, (files.get(k) ?? 0) + mg.modules[i].files.length));
      return files.size >= cfg.maxLines && Math.max(...files.values()) / totalFiles <= Math.max(0.2, 2.5 / cfg.maxLines);
    };
    let comm = louvain(ids.length, wedges);
    for (const gamma of [1.5, 2, 3, 5, 8, 13, 21]) {
      if (enough(comm)) break;
      comm = louvain(ids.length, wedges, gamma);
    }
    const members = new Map<number, string[]>();
    ids.forEach((id, i) => members.set(comm[i], [...(members.get(comm[i]) ?? []), id]));
    for (const list of members.values()) {
      const [keep, ...rest] = [...list].sort((x, y) => (size.get(y) ?? 0) - (size.get(x) ?? 0) || cmp(x, y));
      for (const gone of rest) merge(keep, gone);
    }
  }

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
  return { lines, cities: [{ id: 'C1', name: '', lines: lines.map((l) => l.id), files: lines.flatMap((l) => l.files).sort(cmp) }], fileLine, moduleLine };
}

/**
 * Stage C with cities: splits the repository into cities first, then gives each city lines
 * (square-root share of maxLines, at least one) and clusters inside it. Lines are numbered
 * globally by size. With one city this is exactly clusterModules.
 */
export function clusterCities(mg: ModuleGraph, clean: CleanGraph, cfg: ClusteringConfig, follow?: readonly WarmCity[]): ClusteredGraph {
  const maxCities = Math.min(cfg.maxCities, cfg.maxLines);
  // A growth snapshot keeps the latest snapshot's cities (SYSTEM §4-7).
  const plans = follow?.length ? followCities(findCities(mg, clean, maxCities), mg, follow, maxCities) : findCities(mg, clean, maxCities);
  if (plans.length <= 1) {
    const one = clusterModules(mg, cfg);
    one.cities[0].name = plans[0]?.name ?? clean.meta.name;
    return one;
  }
  const subs = plans.map((plan) => cityModules(mg, clean, plan));
  const extra = allocate(
    cfg.maxLines - plans.length,
    plans.map((p) => Math.sqrt(p.files)),
    subs.map((sub) => sub.modules.length - 1),
  );
  const parts: { line: Line; city: number }[] = [];
  plans.forEach((_, ci) => {
    for (const line of clusterModules(subs[ci], { ...cfg, maxLines: 1 + extra[ci] }).lines) parts.push({ line, city: ci });
  });
  parts.sort((x, y) => y.line.files.length - x.line.files.length || cmp(x.line.modules[0], y.line.modules[0]));
  const cityId = (ci: number) => `C${ci + 1}`;
  // Split modules can repeat a folder name across cities (core, ui); such lines take their city's name in front.
  const nameCount = new Map<string, number>();
  for (const { line } of parts) nameCount.set(line.name, (nameCount.get(line.name) ?? 0) + 1);
  const lineName = (line: Line, ci: number) => ((nameCount.get(line.name) ?? 0) > 1 && plans[ci].name ? `${plans[ci].name}/${line.name}` : line.name);
  const lines: Line[] = parts.map(({ line, city }, i) => ({ ...line, name: lineName(line, city), id: `L${String(i + 1).padStart(2, '0')}`, index: i, city: cityId(city) }));
  const fileLine: Record<string, string> = {};
  const moduleLine: Record<string, string> = {};
  for (const l of lines) {
    for (const f of l.files) fileLine[f] = l.id;
    for (const m of l.modules) moduleLine[m] = l.id;
  }
  const cities = plans.map((p, ci) => ({
    id: cityId(ci),
    name: p.name,
    lines: lines.filter((l) => l.city === cityId(ci)).map((l) => l.id),
    files: lines.filter((l) => l.city === cityId(ci)).flatMap((l) => l.files).sort(cmp),
  }));
  return { lines, cities, fileLine, moduleLine };
}

/** A city module this big, and holding more than CITY_MODULE_SHARE of its city, splits one folder level deeper (R35). */
export const CITY_SPLIT_FILES = 24;
export const CITY_MODULE_SHARE = 0.3;

/**
 * The module graph of one city. A workspace package that is one module would otherwise give its city a single
 * line however many files it holds (v1-metro-poc/MC5); such a module splits by its next folder level, so the
 * city can draw two or more lines. A module whose files share no deeper folder stays whole.
 */
export function cityModules(mg: ModuleGraph, clean: CleanGraph, plan: CityPlan): ModuleGraph {
  const inside = new Set(plan.modules);
  const whole: ModuleGraph = {
    modules: mg.modules.filter((m) => inside.has(m.id)),
    edges: mg.edges.filter((e) => inside.has(e.a) && inside.has(e.b)),
    fileModule: Object.fromEntries(Object.entries(mg.fileModule).filter(([, m]) => inside.has(m))),
    strategy: mg.strategy,
  };
  const limit = Math.max(CITY_SPLIT_FILES, CITY_MODULE_SHARE * plan.files);
  const fileModule: Record<string, ModuleId> = {};
  let split = 0;
  for (const m of whole.modules) {
    const deeper = (f: string) => {
      const rest = m.id === '.' ? f : f.slice(m.id.length + 1);
      const i = rest.indexOf('/');
      return i < 0 ? m.id : m.id === '.' ? rest.slice(0, i) : `${m.id}/${rest.slice(0, i)}`;
    };
    const next = m.files.length > limit && !m.id.includes('~') ? m.files.map(deeper) : m.files.map(() => m.id);
    const parts = new Set(next).size;
    if (parts >= 2) split++;
    m.files.forEach((f, k) => (fileModule[f] = parts >= 2 ? next[k] : m.id));
  }
  if (!split) return whole;
  const files = new Set(Object.keys(fileModule));
  const local: CleanGraph = {
    ...clean,
    files: clean.files.filter((f) => files.has(f.id)),
    edges: clean.edges.filter((e) => files.has(e.source) && files.has(e.target)),
  };
  return buildModuleGraph(local, fileModule, `${mg.strategy} + city split`);
}
