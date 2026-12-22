// SC2 map controls (preset, line and station counts, theme, aspect) and SC3 advanced settings (analysis scope
// toggles, file tree), S15. The values live in `AppState.controls`; the transitions here are pure, and
// actions.ts runs the engine with them. Nothing here collects: only the scope toggles fetch more files.
import { DEFAULT_PRESET_ID, presetById, type PresetId } from '../design/presets';
import { withConfig, type MetroConfig } from '../ir/config';
import { dirname } from '../ir/util';
import type { CompressionNote, MapDraw } from '../pipeline/draw';
import { applyPreset, presetOf, type PresetValues } from '../pipeline/preset';
import { EMPTY_TREE, type TreeSelection } from '../pipeline/tree';
import { renderSvg, type MapAspect } from '../render/render';
import type { CollectOptions } from '../source/github';
import type { Collection } from './collect';
import { viewOf, type AppState, type MapView } from './state';

export type MapTheme = 'paper' | 'night';

/** Why the last control change was not drawn. The map and the controls stay as they were. */
export type ControlError =
  /** A preset, line or station change left too few stations for the included files and folders (RC39). */
  | { kind: 'need'; need: number }
  /** A tree check that does not fit the station cap (PRD R8): `extra` more stations, `remaining` left. */
  | { kind: 'over'; path: string; extra: number; remaining: number }
  /** Every file left out by tree excludes: the map would have no station (PRD R3). */
  | { kind: 'all-excluded' };

export interface ControlsState {
  /** The preset last chosen; its button stays pressed while the counts move (Figma SC2 노선도 73:5785). */
  preset: PresetId;
  /** Values the map is drawn with; after automatic compression, the compressed ones (SYSTEM §4-4). */
  counts: PresetValues;
  theme: MapTheme;
  aspect: MapAspect;
  /** Right panel open; 닫기 folds it and the map card gets a 노선도 조절 button (IA rule 「패널 접기」). */
  panelOpen: boolean;
  /** 고급 설정 expanded: SC3. */
  advancedOpen: boolean;
  includeTests: boolean;
  /** 기본 제외 on: config files and side folders stay out (PRD R9). */
  defaultExcludes: boolean;
  tree: TreeSelection;
  /** Folders expanded in the file tree. */
  treeOpen: string[];
  treeQuery: string;
  /** The automatic compression of the first draw, kept while the counts are the compressed ones (AC2-4). */
  compression: CompressionNote | null;
  error: ControlError | null;
  /** Files of a scope toggle being fetched (SC3 불러오는 중); null when idle. */
  scope: { done: number; total: number } | null;
}

export const LINES_RANGE = { min: 2, max: 20 };
export const STATIONS_RANGE = { min: 10, max: 150 };

export function initialControls(): ControlsState {
  const p = presetById(DEFAULT_PRESET_ID);
  return {
    preset: p.id,
    counts: { maxLines: p.maxLines, maxStations: p.maxStations, maxCities: p.maxCities },
    theme: 'paper',
    aspect: 'auto',
    panelOpen: true,
    advancedOpen: false,
    includeTests: false,
    defaultExcludes: true,
    tree: EMPTY_TREE,
    treeOpen: [],
    treeQuery: '',
    compression: null,
    error: null,
    scope: null,
  };
}

/** The controls of a state; a state made before S15 has none and reads the initial ones. */
export const controlsOf = (s: AppState): ControlsState => s.controls ?? initialControls();

export const withControls = (s: AppState, patch: Partial<ControlsState>): AppState => ({ ...s, controls: { ...controlsOf(s), ...patch } });

/** Engine config of the controls. `auto` turns on automatic compression: only the first draw after collection (RC42). */
export function controlsConfig(c: ControlsState, auto: boolean): MetroConfig {
  const base = withConfig({
    compression: { auto },
    preprocess: { includeTests: c.includeTests, includeAuxiliary: !c.defaultExcludes, includeConfig: !c.defaultExcludes },
    render: { theme: c.theme },
  });
  return applyPreset(base, c.counts);
}

/** Collection options of the scope toggles (SYSTEM §1 FetchOptions): 기본 제외 covers configs and side folders. */
export function scopeOptions(c: ControlsState): Pick<CollectOptions, 'includeTests' | 'includeConfig' | 'includeAux'> {
  return { includeTests: c.includeTests, includeConfig: !c.defaultExcludes, includeAux: !c.defaultExcludes };
}

/** A new repository: preset values again, no tree checks, no leftover notice. Theme, aspect, scope and panels stay. */
export function controlsForBuild(c: ControlsState): ControlsState {
  const p = presetById(c.preset);
  return {
    ...c,
    counts: { maxLines: p.maxLines, maxStations: p.maxStations, maxCities: p.maxCities },
    tree: EMPTY_TREE,
    treeOpen: [],
    treeQuery: '',
    compression: null,
    error: null,
    scope: null,
  };
}

/** Controls after a draw: the counts the engine really used (the station floor is twice the lines). */
export function settled(c: ControlsState, draw: MapDraw, compression: CompressionNote | null): ControlsState {
  return { ...c, counts: presetOf(draw.config), compression, error: null, scope: null };
}

export function presetControls(c: ControlsState, id: PresetId): ControlsState {
  const p = presetById(id);
  return { ...c, preset: id, counts: { maxLines: p.maxLines, maxStations: p.maxStations, maxCities: p.maxCities }, compression: null };
}

/** A count moved by hand: compression stays off from now on, cities go back to the preset's (SYSTEM §4-4). */
export function countControls(c: ControlsState, patch: { maxLines?: number; maxStations?: number }): ControlsState {
  const cities = presetById(c.preset).maxCities;
  return { ...c, counts: { ...c.counts, ...patch, maxCities: cities }, compression: null };
}

export type TreeCheck = 'include' | 'exclude';

/** Clicking a check: on → off; off → on, taking the path out of the other list (one path is never in both). */
export function toggleCheck(tree: TreeSelection, path: string, kind: TreeCheck): TreeSelection {
  const other: TreeCheck = kind === 'include' ? 'exclude' : 'include';
  const has = tree[kind].includes(path);
  return {
    [kind]: has ? tree[kind].filter((p) => p !== path) : [...tree[kind], path],
    [other]: tree[other].filter((p) => p !== path),
  } as unknown as TreeSelection;
}

export const toggleFolder = (c: ControlsState, path: string): ControlsState => ({
  ...c,
  treeOpen: c.treeOpen.includes(path) ? c.treeOpen.filter((p) => p !== path) : [...c.treeOpen, path],
});

/**
 * The map view of a draw. While the compression notice stands, the Identity card's complexity is the NCS
 * before compression (CompressionNote.ncsBefore): the score of the repository, not of the thinned map (CASES D-1b).
 * A non-auto aspect draws the screen map on that canvas, like the map-only download (SYSTEM §1 ArtOptions).
 */
export function mapViewOf(collection: Collection, draw: MapDraw, controls: ControlsState): MapView {
  const r = draw.result;
  const shaped =
    controls.aspect === 'auto'
      ? draw
      : { ...draw, result: { ...r, svg: renderSvg(r.layout, draw.config.render, r.reduced.report, r.identity, { aspect: controls.aspect }) } };
  const view = viewOf(collection, shaped);
  const note = controls.compression;
  return note ? { ...view, identity: { ...view.identity, ncs: note.ncsBefore } } : view;
}

/** Whole-number NCS before compression, as the notice and the card show it. */
export const ncsShown = (note: CompressionNote) => Math.round(note.ncsBefore);

// ---- file tree (SC3.9) ----

export interface TreeRow {
  path: string;
  name: string;
  depth: number;
  folder: boolean;
  open: boolean;
  /** Stations under a folder; null for a file. */
  stations: number | null;
  include: boolean;
  exclude: boolean;
}

interface Node {
  path: string;
  name: string;
  folder: boolean;
  children: Node[];
}

/** The tree of the files in analysis scope: analysed files and small groups left out (SYSTEM §4-3, RC40). */
function treeOf(view: MapView): Node {
  const root: Node = { path: '', name: '', folder: true, children: [] };
  const folders = new Map<string, Node>([['', root]]);
  const folderOf = (path: string): Node => {
    const hit = folders.get(path);
    if (hit) return hit;
    const node: Node = { path, name: path.slice(path.lastIndexOf('/') + 1), folder: true, children: [] };
    folders.set(path, node);
    folderOf(dirname(path)).children.push(node);
    return node;
  };
  const clean = view.draw.result.clean;
  const files = [...new Set([...clean.files.map((f) => f.id), ...clean.isolated])];
  for (const f of files) folderOf(dirname(f)).children.push({ path: f, name: f.slice(f.lastIndexOf('/') + 1), folder: false, children: [] });
  const sort = (n: Node) => {
    n.children.sort((a, b) => Number(b.folder) - Number(a.folder) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    n.children.forEach(sort);
  };
  sort(root);
  return root;
}

const treeCache = new WeakMap<MapView, Node>();

/** Stations of the drawn map under each folder (and the root ''). */
function stationCounts(view: MapView): Map<string, number> {
  const counts = new Map<string, number>();
  for (const st of view.draw.result.network.stations)
    for (let d = dirname(st.file); ; d = dirname(d)) {
      counts.set(d, (counts.get(d) ?? 0) + 1);
      if (d === '') break;
    }
  return counts;
}

/**
 * Visible rows: folders first, then files, by name. Without a query, the children of expanded folders;
 * with one, every file or folder whose name holds it (case ignored) and the folders above it, expanded.
 */
export function treeRows(view: MapView, c: ControlsState): TreeRow[] {
  let root = treeCache.get(view);
  if (!root) treeCache.set(view, (root = treeOf(view)));
  const counts = stationCounts(view);
  const q = c.treeQuery.trim().toLowerCase();
  const open = new Set(c.treeOpen);
  const rows: TreeRow[] = [];
  const row = (n: Node, depth: number, isOpen: boolean): TreeRow => ({
    path: n.path,
    name: n.name,
    depth,
    folder: n.folder,
    open: isOpen,
    stations: n.folder ? (counts.get(n.path) ?? 0) : null,
    include: c.tree.include.includes(n.path),
    exclude: c.tree.exclude.includes(n.path),
  });
  if (!q) {
    const walk = (n: Node, depth: number) => {
      for (const ch of n.children) {
        const isOpen = ch.folder && open.has(ch.path);
        rows.push(row(ch, depth, isOpen));
        if (isOpen) walk(ch, depth + 1);
      }
    };
    walk(root, 0);
    return rows;
  }
  const hits = (n: Node): boolean => n.name.toLowerCase().includes(q) || n.children.some(hits);
  const walk = (n: Node, depth: number) => {
    for (const ch of n.children) {
      if (!hits(ch)) continue;
      const deeper = ch.folder && ch.children.some(hits);
      rows.push(row(ch, depth, deeper));
      if (deeper) walk(ch, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}
