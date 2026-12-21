// Multi-city split (input doc §28): parts of the repository that barely talk to each other become cities.
import type { CleanGraph, ModuleGraph, ModuleId } from '../ir/types';
import { cmp } from '../ir/util';

/** A city needs this share of files (and MIN_CITY_FILES); smaller pieces stay in the largest city. */
export const MIN_CITY_SHARE = 0.05;
export const MIN_CITY_FILES = 5;
/** A workspace package splits off when less than this share of its import weight leaves it… */
export const PACKAGE_COUPLING = 0.1;
/** …and it holds at least this share of files. */
export const PACKAGE_SHARE = 0.08;

export interface CityPlan {
  name: string;
  modules: ModuleId[];
  files: number;
}

const packageOf = (module: ModuleId, roots: string[]) => roots.find((r) => module === r || module.startsWith(`${r}/`)) ?? '';

export function findCities(mg: ModuleGraph, clean: CleanGraph, maxCities: number): CityPlan[] {
  const ids = mg.modules.map((m) => m.id);
  if (ids.length === 0) return [];
  const size = new Map(mg.modules.map((m) => [m.id, m.files.length]));
  const total = mg.modules.reduce((s, m) => s + m.files.length, 0);
  const roots = [...clean.packages].sort((a, b) => b.length - a.length || cmp(a, b));

  // 1. Connected components of the module graph.
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  for (const e of mg.edges) parent.set(find(e.a), find(e.b));
  const comps = new Map<string, ModuleId[]>();
  for (const id of ids) comps.set(find(id), [...(comps.get(find(id)) ?? []), id]);

  // 2. Inside a component, a loosely coupled workspace package of real size becomes its own candidate.
  const weightOf = new Map<string, number>();
  for (const e of mg.edges) {
    weightOf.set(e.a, (weightOf.get(e.a) ?? 0) + e.weight);
    weightOf.set(e.b, (weightOf.get(e.b) ?? 0) + e.weight);
  }
  const candidates: ModuleId[][] = [];
  for (const members of comps.values()) {
    const byPkg = new Map<string, ModuleId[]>();
    for (const m of members) byPkg.set(packageOf(m, roots), [...(byPkg.get(packageOf(m, roots)) ?? []), m]);
    if (byPkg.size < 2) {
      candidates.push(members);
      continue;
    }
    let rest = [...members];
    for (const [pkg, mods] of [...byPkg.entries()].sort((x, y) => cmp(x[0], y[0]))) {
      if (pkg === '') continue;
      const inside = new Set(mods);
      const files = mods.reduce((s, m) => s + size.get(m)!, 0);
      let out = 0;
      for (const e of mg.edges) if (inside.has(e.a) !== inside.has(e.b) && (inside.has(e.a) || inside.has(e.b))) out += e.weight;
      const all = mods.reduce((s, m) => s + (weightOf.get(m) ?? 0), 0);
      const coupling = all > 0 ? out / all : 0;
      if (coupling < PACKAGE_COUPLING && files >= PACKAGE_SHARE * total && rest.length > mods.length) {
        candidates.push(mods);
        rest = rest.filter((m) => !inside.has(m));
      }
    }
    candidates.push(rest);
  }

  // 3. Small pieces join the city they talk to most, else the largest one.
  const filesOf = (c: ModuleId[]) => c.reduce((s, m) => s + size.get(m)!, 0);
  let cities = candidates.map((c) => [...c].sort(cmp)).sort((a, b) => filesOf(b) - filesOf(a) || cmp(a[0], b[0]));
  const link = (a: ModuleId[], b: ModuleId[]) => {
    const sa = new Set(a);
    const sb = new Set(b);
    let w = 0;
    for (const e of mg.edges) if ((sa.has(e.a) && sb.has(e.b)) || (sa.has(e.b) && sb.has(e.a))) w += e.weight;
    return w;
  };
  const absorb = (small: number) => {
    const piece = cities[small];
    let target = 0;
    let best = 0;
    cities.forEach((c, i) => {
      if (i === small) return;
      const w = link(piece, c);
      if (w > best) {
        best = w;
        target = i;
      }
    });
    if (target === small) target = small === 0 ? 1 : 0;
    cities[target] = [...cities[target], ...piece].sort(cmp);
    cities = cities.filter((_, i) => i !== small).sort((a, b) => filesOf(b) - filesOf(a) || cmp(a[0], b[0]));
  };
  const minFiles = Math.max(MIN_CITY_FILES, MIN_CITY_SHARE * total);
  for (;;) {
    if (cities.length <= 1) break;
    const small = cities.findIndex((c) => filesOf(c) < minFiles);
    if (small < 0) break;
    absorb(small);
  }
  while (cities.length > Math.max(1, maxCities)) absorb(cities.length - 1);

  return cities.map((mods) => ({ name: cityName(mods, size, roots, clean.meta.name), modules: mods, files: filesOf(mods) }));
}

/** The package most of the city's files belong to, else its most common top folder. */
function cityName(mods: ModuleId[], size: Map<string, number>, roots: string[], repo: string): string {
  const tally = new Map<string, number>();
  for (const m of mods) {
    const pkg = packageOf(m, roots);
    const k = pkg ? pkg.split('/').pop()! : m === '.' ? repo : m.split('/')[0];
    tally.set(k, (tally.get(k) ?? 0) + size.get(m)!);
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0][0];
}
