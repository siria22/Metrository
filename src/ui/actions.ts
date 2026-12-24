// Screen actions (SYSTEM §4-9): each reads the state, calls a module and replaces the state with a transition
// from state.ts. The DOM-free dependencies come in as arguments, so tests drive them with fakes.
import type { LastCommit } from '../ir/types';
import { drawMap, EmptyMapError } from '../pipeline/draw';
import type { PresetId } from '../design/presets';
import { admitTree, TreeCheckError } from '../pipeline/tree';
import type { MapAspect } from '../render/render';
import type { Engine } from '../pipeline/engine';
import type { CollectOptions, CommitPage, CommitPageOptions, RepoRef } from '../source/github';
import { receivedNothingNew, type Collection } from './collect';
import type { GrowthOptions, GrowthSeries } from '../growth';
import type { MetroConfig } from '../ir/config';
import type { MapDraw } from '../pipeline/draw';
import { applyPreset } from '../pipeline/preset';
import {
  buildFailed,
  failureOf,
  mapReady,
  openDialog,
  progressed,
  setLastCommit,
  setCopy,
  setPng,
  startBuild,
  type AppState,
} from './state';
import {
  controlsConfig,
  controlsForBuild,
  controlsOf,
  countControls,
  mapViewOf,
  presetControls,
  scopeOptions,
  settled,
  toggleCheck,
  withControls,
  type ControlsState,
  type MapTheme,
  type TreeCheck,
} from './controls';
import {
  canBuildGrowth,
  growthFailed,
  growthHasMore,
  growthNeedsList,
  growthProgressed,
  growthReady,
  listFailed,
  listLoaded,
  listRequested,
  openGrowthView,
  pickedCommits,
  startGrowth,
  type MapView,
} from './state';
import { isLocked } from './state';

export interface Store {
  get(): AppState;
  set(next: AppState): void;
}

export interface BuildDeps {
  collect: (input: string, opts: CollectOptions) => Promise<Collection>;
  engine: Engine;
  /** Resolves after the browser has painted, so step 4 shows before the synchronous draw. */
  frame: () => Promise<void>;
}

/**
 * Collects the repository in the field and draws its map (노선도 만들기, and `?repo=` on load). Success goes
 * to SC2; failure keeps the previous map and shows the error (AC1-1). Returns what was thrown, or null.
 */
export async function build(store: Store, deps: BuildDeps): Promise<unknown> {
  if (store.get().busy) return null;
  const { repoInput, token } = store.get();
  store.set(startBuild(store.get()));
  try {
    const controls = controlsForBuild(controlsOf(store.get()));
    const collection = await deps.collect(repoInput, {
      token: token.trim() || undefined,
      onProgress: (p) => store.set(progressed(store.get(), p)),
      ...scopeOptions(controls),
    });
    store.set(progressed(store.get(), { phase: 'draw' }));
    await deps.frame();
    // A new repository (or ref): no frame yet, the first map sets it (diff DF18).
    const draw = drawMap(deps.engine, collection.raw, controlsConfig(controls, true));
    const after = settled(controls, draw, draw.compression.applied ? draw.compression : null);
    store.set(withControls(mapReady(store.get(), mapViewOf(collection, draw, after)), after));
    return null;
  } catch (e) {
    store.set(buildFailed(store.get(), failureOf(e, repoInput)));
    return e;
  }
}

/** Opens the download dialog and asks M1 for the last commit date once (SYSTEM §4-9, RC15). */
export async function openDownload(store: Store, readLastCommit: (ref: RepoRef, token?: string) => Promise<LastCommit>): Promise<void> {
  const view = store.get().view;
  // 내려받기 is locked while a map loads (PRD R4); S27 disables the button, this keeps the action shut too.
  if (!view || isLocked(store.get(), 'download')) return;
  store.set(openDialog(store.get()));
  let lastCommit: LastCommit = null;
  try {
    lastCommit = await readLastCommit({ owner: view.owner, repo: view.name }, store.get().token.trim() || undefined);
  } catch {
    // M1 answers null on failure; a reader that throws counts the same: the poster leaves the date line out.
  }
  store.set(setLastCommit(store.get(), view, lastCommit));
}

/** Makes and saves the PNG: the button shows 「PNG 만드는 중」 meanwhile, and a failure shows the alert. */
export async function savePng(store: Store, save: () => Promise<void>): Promise<unknown> {
  if (store.get().dialog?.png === 'busy') return null;
  store.set(setPng(store.get(), 'busy'));
  try {
    await save();
    store.set(setPng(store.get(), 'idle'));
    return null;
  } catch (e) {
    store.set(setPng(store.get(), 'error'));
    return e;
  }
}

// ---- SC4 growth view (S16, S30; SYSTEM §4-7 v3, §4-9 v3) ----

export interface GrowthDeps {
  /** M1 `fetchCommitPage`; tests pass it with the growth fixture's fake GitHub. */
  commits: (ref: RepoRef, opts: CommitPageOptions) => Promise<CommitPage>;
  /** M6 `buildGrowthSeries`; tests pass it with the growth fixture's fake GitHub. */
  series: (ref: RepoRef, opts: GrowthOptions) => Promise<GrowthSeries>;
}

/** The repository of a map, with its branch when the address named one, so the commit list is the drawn branch's (RC38). */
function growthRef(view: MapView): RepoRef {
  const branch = view.collection.sources.tree.ref.ref;
  return branch ? { owner: view.owner, repo: view.name, ref: branch } : { owner: view.owner, repo: view.name };
}

/**
 * The config the series asks for: the main map's, with the values it asked for before automatic compression and
 * compression on, so each snapshot compresses by the `drawMap` rule on its own (SYSTEM §4-7 v3).
 */
export function growthConfig(draw: MapDraw): MetroConfig {
  return applyPreset({ ...draw.config, compression: { ...draw.config.compression, auto: true } }, draw.compression.from);
}

/**
 * 성장 보기: opens SC4 and asks for the first commit page, one call (PRD AC5-1). Opening it again on the same map
 * shows it as it was and asks nothing. Returns what was thrown, or null.
 */
export async function openGrowth(store: Store, deps: GrowthDeps): Promise<unknown> {
  const s = store.get();
  if (!s.view || s.busy) return null;
  store.set(openGrowthView(s, s.view));
  return growthNeedsList(store.get()) ? moreCommits(store, deps) : null;
}

/**
 * The next commit page: the first one when none landed (also the 다시 시도 of a failed list), else 「더 보기」 from the
 * pinned top commit (SYSTEM §4-1 v3). Returns what was thrown, or null.
 */
export async function moreCommits(store: Store, deps: GrowthDeps): Promise<unknown> {
  const s = store.get();
  const g = s.growth;
  if (!g || !s.view || g.view !== s.view || g.listBusy) return null;
  if (g.pages.length > 0 && !growthHasMore(g)) return null;
  const view = g.view;
  store.set(listRequested(s, view));
  try {
    const page = await deps.commits(growthRef(view), { token: s.token.trim() || undefined, after: g.pages[g.pages.length - 1] });
    store.set(listLoaded(store.get(), view, page));
    return null;
  } catch (e) {
    store.set(listFailed(store.get(), view, failureOf(e, `${view.owner}/${view.name}`)));
    return e;
  }
}

/**
 * 시점 노선도 만들기 and 다시 시도: builds the series of the picked commits (2 to 12) with the map's blob cache, so a
 * retry, with a token added or not, takes the same picks and downloads only bodies it has not seen (SYSTEM §4-7 v3).
 * A limit or network stop comes back in the series (`stoppedBy`); anything else thrown is the failure shown above the
 * card. Returns what was thrown, or null.
 */
export async function buildGrowth(store: Store, deps: GrowthDeps): Promise<unknown> {
  const s = store.get();
  const g = s.growth;
  const view = s.view;
  if (!view || s.busy || !g || g.view !== view || !canBuildGrowth(g)) return null;
  const picked = pickedCommits(g);
  store.set(startGrowth(s, view));
  try {
    const series = await deps.series(growthRef(view), {
      token: store.get().token.trim() || undefined,
      picked,
      config: growthConfig(view.draw),
      main: view.collection.sources,
      cache: g.cache,
      onSnapshot: (done, total) => store.set(growthProgressed(store.get(), view, done, total)),
    });
    store.set(growthReady(store.get(), view, series));
    return null;
  } catch (e) {
    store.set(growthFailed(store.get(), view, failureOf(e, `${view.owner}/${view.name}`)));
    return e;
  }
}

// ---- S15: map controls (SC2) and advanced settings (SC3) ----
// Every control redraws at once from the RawGraph in memory; none of them collects (IA rule 「조절」, AC2-1).
// Only the scope toggles fetch, and only the paths not fetched before (SYSTEM §4-1).

/**
 * Draws the map again with `next`. A redraw never compresses (RC42). When the engine refuses (tree checks over
 * the cap, every file excluded), the map and the controls stay and the reason shows. Returns what was thrown.
 */
export function redraw(store: Store, engine: Engine, next: ControlsState): unknown {
  const s = store.get();
  const view = s.view;
  // While a scope toggle fetches, the map is about to change under the controls: they wait (see toggleScope).
  if (!view || s.busy || controlsOf(s).scope) return null;
  try {
    // The same repository: its frame carries over and only grows (diff DF18).
    const draw = drawMap(engine, view.collection.raw, controlsConfig(next, false), next.tree, view.draw.frameBasis);
    const after = settled(next, draw, next.compression);
    store.set(withControls({ ...s, view: mapViewOf(view.collection, draw, after), failure: null }, after));
    return null;
  } catch (e) {
    if (e instanceof TreeCheckError) store.set(withControls(s, { error: { kind: 'need', need: e.need } }));
    else if (e instanceof EmptyMapError) store.set(withControls(s, { error: { kind: 'all-excluded' } }));
    else store.set({ ...s, failure: failureOf(e, `${view.owner}/${view.name}`) });
    return e;
  }
}

export const choosePreset = (store: Store, engine: Engine, id: PresetId) => redraw(store, engine, presetControls(controlsOf(store.get()), id));

export const setCounts = (store: Store, engine: Engine, patch: { maxLines?: number; maxStations?: number }) =>
  redraw(store, engine, countControls(controlsOf(store.get()), patch));

/** Theme and aspect keep the counts and the compression notice; the engine reruns only its render stage. */
export const setLook = (store: Store, engine: Engine, patch: { theme?: MapTheme; aspect?: MapAspect }) =>
  redraw(store, engine, { ...controlsOf(store.get()), ...patch });

/**
 * One tree check (PRD R8). The check is taken only when its stations fit the cap; otherwise the tree stays and
 * the refusal names how many more stations it needs and how many are left (SYSTEM §4-3, OPEN FB5).
 */
export function checkTree(store: Store, engine: Engine, path: string, kind: TreeCheck): unknown {
  const s = store.get();
  const view = s.view;
  if (!view || s.busy || controlsOf(s).scope) return null;
  const c = controlsOf(s);
  const next = toggleCheck(c.tree, path, kind);
  const admission = admitTree(engine, view.collection.raw, controlsConfig(c, false), c.tree, next);
  if (!admission.accepted) {
    const r = admission.resolution;
    store.set(withControls(s, { error: { kind: 'over', path, extra: admission.need - r.need, remaining: r.remaining } }));
    return null;
  }
  return redraw(store, engine, { ...c, tree: next });
}

export interface ScopeDeps {
  engine: Engine;
  /** Fetches only the new paths of the kept tree and rebuilds the graph (`fetchMoreRepository`). */
  collectMore: (prev: Collection, opts: CollectOptions) => Promise<Collection>;
}

/**
 * A scope toggle (테스트 파일 포함, 기본 제외): fetches the files it brings in, then redraws with the same counts and
 * checks. The analysis count shows the progress meanwhile (SC3 불러오는 중). A failed fetch keeps the map and the
 * toggles as they were and shows the error above the map.
 */
export async function toggleScope(store: Store, deps: ScopeDeps, patch: { includeTests?: boolean; defaultExcludes?: boolean }): Promise<unknown> {
  const s = store.get();
  const view = s.view;
  if (!view || s.busy || controlsOf(s).scope) return null;
  const before = controlsOf(s);
  store.set(withControls(s, { ...patch, error: null, scope: { done: 0, total: 0 } }));
  // A new build started meanwhile (busy, or a different map): this fetch is for the old map and is dropped.
  const stale = () => store.get().busy || store.get().view !== view;
  try {
    const collection = await deps.collectMore(view.collection, {
      token: store.get().token.trim() || undefined,
      ...scopeOptions({ ...before, ...patch }),
      onProgress: (p) => {
        if (p.phase === 'files' && !stale()) store.set(withControls(store.get(), { scope: { done: p.done, total: p.total } }));
      },
    });
    if (stale()) return null;
    // Not one new file came in (PRD R21, AC4-1): the toggle goes back and says so; the map and the count stay.
    if (receivedNothingNew(view.collection, collection)) {
      const toggle = patch.includeTests !== undefined ? 'tests' : 'defaults';
      store.set(withControls(store.get(), { includeTests: before.includeTests, defaultExcludes: before.defaultExcludes, scope: null, error: { kind: 'unfetched', toggle } }));
      return null;
    }
    // Panel and tree folding may have moved during the fetch; counts and checks could not (redraw waits).
    const next: ControlsState = { ...controlsOf(store.get()), ...patch, error: null };
    const draw = drawMap(deps.engine, collection.raw, controlsConfig(next, false), next.tree, view.draw.frameBasis);
    const after = settled(next, draw, next.compression);
    store.set(withControls({ ...store.get(), view: mapViewOf(collection, draw, after), failure: null }, after));
    return null;
  } catch (e) {
    if (stale()) return e;
    const back = withControls(store.get(), { includeTests: before.includeTests, defaultExcludes: before.defaultExcludes, scope: null });
    if (e instanceof EmptyMapError) store.set(withControls(back, { error: { kind: 'all-excluded' } }));
    else if (e instanceof TreeCheckError) store.set(withControls(back, { error: { kind: 'need', need: e.need } }));
    else store.set({ ...back, failure: failureOf(e, `${view.owner}/${view.name}`), limitScope: patch });
    return e;
  }
}

/**
 * 「링크 복사」 (IA SC5.8): writes the share link to the clipboard and records whether it worked, so the dialog can
 * say so. There is nothing to copy for a private repository (null link).
 */
export async function copyLink(store: Store, link: string | null, write: (text: string) => Promise<void>): Promise<void> {
  if (!store.get().dialog || link === null) return;
  let ok = true;
  try {
    await write(link);
  } catch {
    ok = false;
  }
  store.set(setCopy(store.get(), ok ? 'done' : 'failed'));
}
