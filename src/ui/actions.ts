// Screen actions (SYSTEM §4-9): each reads the state, calls a module and replaces the state with a transition
// from state.ts. The DOM-free dependencies come in as arguments, so tests drive them with fakes.
import type { LastCommit } from '../ir/types';
import { drawMap, EmptyMapError } from '../pipeline/draw';
import type { PresetId } from '../design/presets';
import { admitTree, TreeCheckError } from '../pipeline/tree';
import type { MapAspect } from '../render/render';
import type { Engine } from '../pipeline/engine';
import type { CollectOptions, RepoRef } from '../source/github';
import { receivedNothingNew, type Collection } from './collect';
import type { GrowthOptions, GrowthSeries } from '../growth';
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
import { growthFailed, growthNeedsBuild, growthProgressed, growthReady, reopenGrowth, startGrowth } from './state';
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

// ---- SC4 growth view (S16, SYSTEM §4-7) ----

export interface GrowthDeps {
  /** M6 `buildGrowthSeries`; tests pass it with the growth fixture's fake GitHub. */
  series: (ref: RepoRef, opts: GrowthOptions) => Promise<GrowthSeries>;
}

/**
 * 성장 보기 (and 다시 시도): opens SC4 and builds the growth series of the map on screen. Snapshots are drawn with
 * the config the main map was drawn with and the main collection seeds the blob cache, so the newest snapshot
 * fetches no body and draws exactly like the main map (SYSTEM §4-7). A map that already has a finished series, or
 * one being built, only reopens. A limit or network stop comes back in the series (`stoppedBy`); anything else
 * thrown is the failure shown above the card. Returns what was thrown, or null.
 */
export async function openGrowth(store: Store, deps: GrowthDeps, retry = false): Promise<unknown> {
  const s = store.get();
  const view = s.view;
  if (!view || s.busy) return null;
  if (!retry && !growthNeedsBuild(s)) {
    store.set(reopenGrowth(s));
    return null;
  }
  if (s.growth?.view === view && s.growth.busy) return null;
  store.set(startGrowth(s, view));
  try {
    const series = await deps.series(
      { owner: view.owner, repo: view.name },
      {
        token: store.get().token.trim() || undefined,
        config: view.draw.config,
        main: view.collection.sources,
        onSnapshot: (done, total) => store.set(growthProgressed(store.get(), view, done, total)),
      },
    );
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
    const draw = drawMap(engine, view.collection.raw, controlsConfig(next, false), next.tree);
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
    const draw = drawMap(deps.engine, collection.raw, controlsConfig(next, false), next.tree);
    const after = settled(next, draw, next.compression);
    store.set(withControls({ ...store.get(), view: mapViewOf(collection, draw, after), failure: null }, after));
    return null;
  } catch (e) {
    if (stale()) return e;
    const back = withControls(store.get(), { includeTests: before.includeTests, defaultExcludes: before.defaultExcludes, scope: null });
    if (e instanceof EmptyMapError) store.set(withControls(back, { error: { kind: 'all-excluded' } }));
    else if (e instanceof TreeCheckError) store.set(withControls(back, { error: { kind: 'need', need: e.need } }));
    else store.set({ ...back, failure: failureOf(e, `${view.owner}/${view.name}`) });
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
