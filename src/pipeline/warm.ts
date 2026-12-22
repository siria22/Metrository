// Layout continuation between growth snapshots (SYSTEM §4-7, OPEN YT-5). The latest snapshot is drawn
// like the main map; each earlier snapshot starts from its newer neighbour's station cells, prefers the
// neighbour's stations on an equal score, and keeps the latest snapshot's cities for the files it had.
import type { FileId, ModuleGraph, ModuleId, Point, StationId } from '../ir/types';
import { cmp } from '../ir/util';
import type { CityPlan } from './cities';
import type { MetroResult } from './generate';

/** A city of the latest snapshot. */
export interface WarmCity {
  id: string;
  name: string;
  files: readonly FileId[];
}

/** What one snapshot inherits (SYSTEM §1 WarmStart). */
export interface WarmStart {
  /** Grid cells of the newer neighbour's stations; a returning station starts the force model there. */
  positions: ReadonlyMap<StationId, Point>;
  /** Files the newer neighbour chose as stations; on an equal score they are chosen first. */
  selected: readonly FileId[];
  /** Cities of the latest snapshot, in its order; a file that exists there keeps that city. */
  cities: readonly WarmCity[];
}

/** The warm start for the snapshot before `neighbour`, with the cities of `latest`. */
export function warmStartFrom(neighbour: MetroResult, latest: MetroResult): WarmStart {
  const { cell, positions } = neighbour.layout;
  const cells = new Map<StationId, Point>();
  for (const id of Object.keys(positions).sort(cmp)) cells.set(id, { x: positions[id].x / cell, y: positions[id].y / cell });
  return {
    positions: cells,
    selected: [...neighbour.selected.selected],
    cities: latest.clustered.cities.map((c) => ({ id: c.id, name: c.name, files: [...c.files] })),
  };
}

/**
 * City plans that follow the latest snapshot. A module with files in the latest snapshot joins the city most of
 * those files had. A module the latest snapshot did not have joins the city its own plan mostly went to; when
 * nothing in its plan existed then, the plan becomes a new city after the inherited ones.
 */
export function followCities(plans: CityPlan[], mg: ModuleGraph, cities: readonly WarmCity[], maxCities: number): CityPlan[] {
  if (cities.length === 0) return plans;
  const cityOfFile = new Map<FileId, number>();
  cities.forEach((c, i) => c.files.forEach((f) => cityOfFile.set(f, i)));
  const size = new Map(mg.modules.map((m) => [m.id, m.files.length]));
  const top = (tally: Map<number, number>) => [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];

  const home = new Map<ModuleId, number>();
  for (const m of mg.modules) {
    const tally = new Map<number, number>();
    for (const f of m.files) {
      const c = cityOfFile.get(f);
      if (c !== undefined) tally.set(c, (tally.get(c) ?? 0) + 1);
    }
    const c = top(tally);
    if (c !== undefined) home.set(m.id, c);
  }

  const groups = new Map<string, { name: string; order: number; modules: ModuleId[] }>();
  const add = (key: string, name: string, order: number, m: ModuleId) => {
    const g = groups.get(key) ?? { name, order, modules: [] };
    g.modules.push(m);
    groups.set(key, g);
  };
  plans.forEach((p, pi) => {
    const tally = new Map<number, number>();
    for (const m of p.modules) {
      const c = home.get(m);
      if (c !== undefined) tally.set(c, (tally.get(c) ?? 0) + (size.get(m) ?? 0));
    }
    const fallback = top(tally);
    for (const m of p.modules) {
      const c = home.get(m) ?? fallback;
      if (c !== undefined) add(`old:${c}`, cities[c].name, c, m);
      else add(`new:${pi}`, p.name, cities.length + pi, m);
    }
  });

  const filesOf = (mods: ModuleId[]) => mods.reduce((s, m) => s + (size.get(m) ?? 0), 0);
  const out: CityPlan[] = [...groups.values()]
    .sort((a, b) => a.order - b.order)
    .map((g) => ({ name: g.name, modules: [...g.modules].sort(cmp), files: filesOf(g.modules) }));
  // More cities than allowed: the last ones join the largest city.
  while (out.length > Math.max(1, maxCities)) {
    const extra = out.pop()!;
    const big = out.reduce((b, c, i) => (c.files > out[b].files ? i : b), 0);
    out[big] = { ...out[big], modules: [...out[big].modules, ...extra.modules].sort(cmp), files: out[big].files + extra.files };
  }
  return out;
}
