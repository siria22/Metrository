// Screen actions (SYSTEM §4-9): each reads the state, calls a module and replaces the state with a transition
// from state.ts. The DOM-free dependencies come in as arguments, so tests drive them with fakes.
import type { LastCommit } from '../ir/types';
import { drawMap } from '../pipeline/draw';
import type { Engine } from '../pipeline/engine';
import type { CollectOptions, RepoRef } from '../source/github';
import type { Collection } from './collect';
import type { GrowthOptions, GrowthSeries } from '../growth';
import {
  buildFailed,
  failureOf,
  mapConfig,
  mapReady,
  openDialog,
  progressed,
  setLastCommit,
  setCopy,
  setPng,
  startBuild,
  viewOf,
  type AppState,
} from './state';
import { growthFailed, growthNeedsBuild, growthProgressed, growthReady, reopenGrowth, startGrowth } from './state';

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
    const collection = await deps.collect(repoInput, {
      token: token.trim() || undefined,
      onProgress: (p) => store.set(progressed(store.get(), p)),
    });
    store.set(progressed(store.get(), { phase: 'draw' }));
    await deps.frame();
    const draw = drawMap(deps.engine, collection.raw, mapConfig());
    store.set(mapReady(store.get(), viewOf(collection, draw)));
    return null;
  } catch (e) {
    store.set(buildFailed(store.get(), failureOf(e, repoInput)));
    return e;
  }
}

/** Opens the download dialog and asks M1 for the last commit date once (SYSTEM §4-9, RC15). */
export async function openDownload(store: Store, readLastCommit: (ref: RepoRef, token?: string) => Promise<LastCommit>): Promise<void> {
  const view = store.get().view;
  if (!view) return;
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
