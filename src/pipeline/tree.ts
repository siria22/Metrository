// Tree check resolution (SYSTEM §4-3): file-tree include and exclude checks become the pinned and
// excluded files station selection reads.
import type { MetroConfig } from '../ir/config';
import type { FileId, RawGraph } from '../ir/types';
import { cmp, dirname, normalizePath } from '../ir/util';
import type { Engine } from './engine';
import { applyPreset, presetOf } from './preset';
import { SelectionError, selectStations, stationNeed } from './select';

/** File-tree checks: file or folder paths relative to the repository root (a module is a folder). */
export interface TreeSelection {
  include: string[];
  exclude: string[];
}

export const EMPTY_TREE: TreeSelection = { include: [], exclude: [] };

/** How one folder include is met. */
export interface FolderInclude {
  path: string;
  /** The file that stands for the folder on the map, or null when no file under it may be a station. */
  file: FileId | null;
  /** 'station': the folder already had a station, nothing was added. 'pinned': a file under it is pinned. */
  via: 'station' | 'pinned' | 'none';
}

export interface TreeResolution {
  /** Files station selection must take: included files and one file for each folder that had no station. */
  pinned: FileId[];
  /** Files left out of station selection. They stay in analysis and in line grouping. */
  excluded: FileId[];
  folders: FolderInclude[];
  /** Checked paths that match no file or folder in the analysis scope; they are ignored. */
  unknown: string[];
  /** Stations selection must place: the pinned files and each line's minimum stations. */
  need: number;
  /** The station cap. */
  cap: number;
  /** How many more stations the checks can still take (cap - need). */
  remaining: number;
}

/** The checks need more stations than the cap allows (OPEN FB5). */
export class TreeCheckError extends Error {
  readonly code = 'over-budget';
  constructor(
    public need: number,
    public cap: number,
  ) {
    super(`over-budget: ${need} > ${cap}`);
    this.name = 'TreeCheckError';
  }
}

const tidy = (paths: string[]) => [...new Set(paths.map((p) => normalizePath(p.trim())).filter((p) => p !== ''))].sort(cmp);
const depth = (path: string) => path.split('/').length;

/**
 * Turns tree checks into pinned and excluded files. The deepest check on a file's path wins (OPEN D10).
 * A folder include pins the folder's highest-scoring file unless the folder already has a station.
 * Throws TreeCheckError when the stations to place exceed the cap, SelectionError('conflict') when one
 * path is both included and excluded. Pins and excludes already in `config.selection` count as checks.
 */
export function resolveTree(engine: Engine, raw: RawGraph, config: MetroConfig, tree: TreeSelection): TreeResolution {
  const sel = config.selection;
  const include = tidy([...tree.include, ...sel.pinned]);
  const exclude = tidy([...tree.exclude, ...sel.excluded]);
  const both = include.filter((p) => exclude.includes(p));
  if (both.length) throw new SelectionError('conflict', both);

  const withSelection = (pinned: FileId[], excluded: FileId[]): MetroConfig => ({ ...config, selection: { ...sel, pinned, excluded } });

  // The tree shows analysed files and files left out as small groups (pinning one brings its group back).
  // Pins only move small groups between the two lists, so any scope gives the same set. Passing every
  // include keeps the cache key of the first round below.
  const first = engine.scope(raw, withSelection(include, []));
  const files = new Set([...first.clean.files.map((f) => f.id), ...first.clean.isolated]);
  const folders = new Set<string>();
  for (const f of files) for (let d = dirname(f); d !== '' && !folders.has(d); d = dirname(d)) folders.add(d);

  const checks = new Map<string, 'include' | 'exclude'>();
  const unknown: string[] = [];
  for (const [list, kind] of [
    [include, 'include'],
    [exclude, 'exclude'],
  ] as const)
    for (const p of list) {
      if (files.has(p) || folders.has(p)) checks.set(p, kind);
      else unknown.push(p);
    }
  const stateOf = (file: FileId): 'include' | 'exclude' | undefined => {
    for (let p = file; p !== ''; p = dirname(p)) {
      const c = checks.get(p);
      if (c) return c;
    }
    return undefined;
  };

  // Deeper folders first, so a pin in a subfolder also meets an include of its parent.
  const folderIncludes = include.filter((p) => !files.has(p) && folders.has(p)).sort((a, b) => depth(b) - depth(a) || cmp(a, b));
  // A folder whose files were all left out as small groups is met by its largest such file.
  const loc = new Map<string, number>();
  for (const r of raw.files) loc.set(normalizePath(r.id), Math.max(loc.get(normalizePath(r.id)) ?? 0, r.loc || 0));
  const byLoc = (a: FileId, b: FileId) => (loc.get(b) ?? 0) - (loc.get(a) ?? 0) || cmp(a, b);

  const pins = include.filter((p) => files.has(p));
  // Each round either adds a pin for a folder without a station or settles; a folder is pinned at most once.
  for (;;) {
    const s = engine.scope(raw, withSelection([...pins].sort(cmp), []));
    const excluded = s.clean.files.map((f) => f.id).filter((f) => stateOf(f) === 'exclude');
    const pinSet = new Set(pins);
    const exSet = new Set(excluded);
    const need = stationNeed(s.clustered, pinSet, exSet, sel.minStationsPerLine).total;
    if (need > sel.maxStations) throw new TreeCheckError(need, sel.maxStations);
    const score = (f: FileId) => s.scored.scores[f]?.station ?? 0;
    const byScore = (a: FileId, b: FileId) => score(b) - score(a) || cmp(a, b);
    const chosen = selectStations(s.clean, s.clustered, s.scored, { ...sel, pinned: [...pins].sort(cmp), excluded }).selected;

    const report: FolderInclude[] = [];
    let added = false;
    for (const folder of folderIncludes) {
      const under = (f: FileId) => f.startsWith(`${folder}/`);
      const pinned = pins.filter(under).sort(byScore)[0];
      if (pinned) {
        report.push({ path: folder, file: pinned, via: 'pinned' });
        continue;
      }
      const station = chosen.filter(under).sort(byScore)[0];
      if (station) {
        report.push({ path: folder, file: station, via: 'station' });
        continue;
      }
      const best =
        s.clean.files.map((f) => f.id).filter((f) => under(f) && !exSet.has(f)).sort(byScore)[0] ??
        s.clean.isolated.filter((f) => under(f) && stateOf(f) !== 'exclude').sort(byLoc)[0];
      if (!best) {
        report.push({ path: folder, file: null, via: 'none' });
        continue;
      }
      pins.push(best);
      added = true;
      report.push({ path: folder, file: best, via: 'pinned' });
    }
    if (!added) {
      return {
        pinned: [...pins].sort(cmp),
        excluded,
        folders: report.sort((a, b) => cmp(a.path, b.path)),
        unknown: unknown.sort(cmp),
        need,
        cap: sel.maxStations,
        remaining: sel.maxStations - need,
      };
    }
  }
}

export type TreeAdmission =
  | { accepted: true; tree: TreeSelection; resolution: TreeResolution }
  /** The new check did not fit: `tree` and `resolution` are still the current ones, `need` is what the new checks would have needed. */
  | { accepted: false; tree: TreeSelection; resolution: TreeResolution; need: number };

/**
 * One tree check at a time (PRD R8): takes `next` when its stations fit the cap, otherwise keeps
 * `current` and reports how many stations it still has room for.
 */
export function admitTree(engine: Engine, raw: RawGraph, config: MetroConfig, current: TreeSelection, next: TreeSelection): TreeAdmission {
  const cfg = applyPreset(config, presetOf(config));
  try {
    return { accepted: true, tree: next, resolution: resolveTree(engine, raw, cfg, next) };
  } catch (e) {
    if (!(e instanceof TreeCheckError)) throw e;
    return { accepted: false, tree: current, resolution: resolveTree(engine, raw, cfg, current), need: e.need };
  }
}
