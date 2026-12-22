// Screen actions (SYSTEM §4-9): each reads the state, calls a module and replaces the state with a transition
// from state.ts. The DOM-free dependencies come in as arguments, so tests drive them with fakes.
import type { LastCommit } from '../ir/types';
import { drawMap } from '../pipeline/draw';
import type { Engine } from '../pipeline/engine';
import type { CollectOptions, RepoRef } from '../source/github';
import type { Collection } from './collect';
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
