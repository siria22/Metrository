import { describe, expect, it } from 'vitest';
import { UNCLASSIFIED_DISTANCE } from '../src/identity/prototypes';
import type { RawGraph } from '../src/ir/types';
import { drawMap, EmptyMapError } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { renderArt } from '../src/render/poster';
import { CollectError, type CollectedSources, type CollectOptions, type CollectStats } from '../src/source/github';
import { build, openDownload, savePng, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import {
  artInput,
  artOptions,
  failureOf,
  fileBase,
  goFirst,
  initialState,
  localeOf,
  mapConfig,
  openDialog,
  progressShare,
  setPoster,
  setRepoInput,
  setToken,
  shareLink,
  sharedRepo,
  typeMatch,
  viewOf,
  type AppState,
  type MapView,
} from '../src/ui/state';
import { loadFixture } from './fixtures';

const PAGE = { origin: 'http://localhost:4173', pathname: '/' };
const engine = createEngine();
const ky = loadFixture('sindresorhus/ky');

function collectionOf(raw: RawGraph, isPrivate = false): Collection {
  return { raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate }, sources: {} as CollectedSources };
}

const kyCollection = collectionOf(ky);
const kyView: MapView = viewOf(kyCollection, drawMap(engine, ky, mapConfig()));

/** A store that keeps every state it was given, in order. */
function recordingStore(start: AppState): Store & { history: AppState[] } {
  let state = start;
  const history: AppState[] = [];
  return {
    history,
    get: () => state,
    set: (next) => {
      state = next;
      history.push(next);
    },
  };
}

/** Collection that reports the three phases and returns the given collection, recording the options it got. */
function fakeCollect(result: Collection | Error, seen: { input?: string; opts?: CollectOptions } = {}) {
  return async (input: string, opts: CollectOptions): Promise<Collection> => {
    seen.input = input;
    seen.opts = opts;
    opts.onProgress?.({ phase: 'repo' });
    opts.onProgress?.({ phase: 'tree' });
    opts.onProgress?.({ phase: 'files', done: 120, total: 201 });
    if (result instanceof Error) throw result;
    return result;
  };
}

const deps = (collect: ReturnType<typeof fakeCollect>) => ({ collect, engine, frame: async () => {} });

describe('screen state (M8, SYSTEM §4-9)', () => {
  it('starts on SC1 in the browser language', () => {
    expect(localeOf('ko-KR')).toBe('ko');
    expect(localeOf('en-US')).toBe('en');
    expect(localeOf(undefined)).toBe('en');
    const s = initialState('ko');
    expect([s.screen, s.repoInput, s.token, s.view, s.dialog]).toEqual(['first', '', '', null, null]);
  });

  it('fills the repository field from ?repo= of a shared link (R30)', () => {
    expect(sharedRepo('?repo=vitejs/vite')).toBe('vitejs/vite');
    expect(sharedRepo('?repo=%20honojs/hono%20')).toBe('honojs/hono');
    expect(sharedRepo('?repo=')).toBeNull();
    expect(sharedRepo('?sample')).toBeNull();
    expect(initialState('en', '?repo=vitejs/vite').repoInput).toBe('vitejs/vite');
  });

  it('builds from SC1 loading to SC2: steps 1 to 4, then the map (IA rule 「공유 링크로 열 때」)', async () => {
    const store = recordingStore(setRepoInput(initialState('ko'), 'sindresorhus/ky'));
    expect(await build(store, deps(fakeCollect(kyCollection)))).toBeNull();
    const steps = store.history.filter((s) => s.busy).map((s) => s.progress?.step);
    expect(steps).toEqual([1, 1, 2, 3, 4]);
    expect(store.history.filter((s) => s.busy).every((s) => s.screen === 'first')).toBe(true);
    expect(store.history.find((s) => s.progress?.step === 3)?.progress).toEqual({ step: 3, done: 120, total: 201 });
    const end = store.get();
    expect([end.screen, end.busy, end.failure, end.progress]).toEqual(['map', false, null, null]);
    expect([end.view?.owner, end.view?.name]).toEqual(['sindresorhus', 'ky']);
    expect(end.view?.draw.result.svg).toContain('<svg');
  });

  it('stays on SC1 with the error when the first build fails', async () => {
    const store = recordingStore(setRepoInput(initialState('ko'), 'https://github.com/vitejs/vitee'));
    const err = await build(store, deps(fakeCollect(new CollectError('not-found-or-private'))));
    expect(err).toBeInstanceOf(CollectError);
    const end = store.get();
    expect([end.screen, end.busy, end.view, end.progress]).toEqual(['first', false, null, null]);
    expect(end.failure).toEqual({ code: 'not-found-or-private', repo: 'vitejs/vitee' });
  });

  it('keeps the previous map and Identity card when a build on SC2 fails (AC1-1, SYSTEM §4-9)', async () => {
    const before = { ...initialState('ko'), screen: 'map' as const, view: kyView, repoInput: 'vitejs/vitee' };
    const store = recordingStore(before);
    await build(store, deps(fakeCollect(new CollectError('not-found-or-private'))));
    const end = store.get();
    expect(end.view).toBe(kyView);
    expect(end.screen).toBe('map');
    expect(end.failure?.repo).toBe('vitejs/vitee');
    // While collecting, SC2 keeps showing the previous map.
    expect(store.history.filter((s) => s.busy).every((s) => s.view === kyView && s.screen === 'map')).toBe(true);
  });

  it('ignores a build while one is running', async () => {
    const seen: { input?: string } = {};
    const store = recordingStore({ ...initialState('ko'), busy: true, repoInput: 'a/b' });
    await build(store, deps(fakeCollect(kyCollection, seen)));
    expect(seen.input).toBeUndefined();
    expect(store.history).toHaveLength(0);
  });

  it('hands the token to collection only; the state never puts it in the share link (R4, AC1-2)', async () => {
    const token = 'github_pat_SECRET123';
    const seen: { opts?: CollectOptions } = {};
    const store = recordingStore(setToken(setRepoInput(initialState('ko'), 'sindresorhus/ky'), ` ${token} `));
    await build(store, deps(fakeCollect(kyCollection, seen)));
    expect(seen.opts?.token).toBe(token);
    const view = store.get().view!;
    expect(shareLink(view, PAGE)).not.toContain(token);
    const svg = renderArt(artInput(view), artOptions(openDialog(store.get()).dialog!, shareLink(view, PAGE)));
    expect(svg).not.toContain(token);
  });

  it('sends no token when the field is empty', async () => {
    const seen: { opts?: CollectOptions } = {};
    await build(recordingStore(setRepoInput(initialState('ko'), 'sindresorhus/ky')), deps(fakeCollect(kyCollection, seen)));
    expect(seen.opts?.token).toBeUndefined();
  });

  it('turns thrown errors into failure codes', () => {
    expect(failureOf(new CollectError('rate-limit'), 'a/b')).toEqual({ code: 'rate-limit', repo: 'a/b' });
    expect(failureOf(new EmptyMapError('no-source'), ' a/b ')).toEqual({ code: 'no-source', repo: 'a/b' });
    expect(failureOf(new EmptyMapError('all-excluded'), 'a/b').code).toBe('unknown');
    expect(failureOf(new Error('boom'), 'not a repo')).toEqual({ code: 'unknown', repo: 'not a repo' });
  });

  it('brand click goes back to SC1 and closes the dialog', () => {
    const s = goFirst(openDialog({ ...initialState('ko'), screen: 'map', view: kyView }));
    expect([s.screen, s.dialog, s.view]).toEqual(['first', null, kyView]);
  });

  it('grows the progress bar with the files', () => {
    const share = (step: 1 | 2 | 3 | 4, done = 0, total = 0) => progressShare({ step, done, total });
    expect(share(1)).toBeLessThan(share(2));
    expect(share(2)).toBeLessThan(share(3, 1, 201));
    expect(share(3, 120, 201)).toBeCloseTo(0.578, 2);
    expect(share(3, 201, 201)).toBeLessThan(share(4));
    expect(share(3, 5, 0)).toBe(share(2));
  });

  it('computes similarity from the nearest distance and flags a weak match under 30% (SYSTEM §4-5)', () => {
    const at = (d: number) => typeMatch({ archetype: { primary: null, secondary: null, distances: [{ archetype: 'Loop Network', distance: d }, { archetype: 'Hub City', distance: d + 1 }] } });
    expect(at(0).similarity).toBe(100);
    expect(at(UNCLASSIFIED_DISTANCE).similarity).toBeCloseTo(50, 6);
    expect(at(3 * UNCLASSIFIED_DISTANCE).similarity).toBe(0);
    expect(at(2 * UNCLASSIFIED_DISTANCE * 0.71).similarity).toBeCloseTo(29, 6);
    expect(at(2 * UNCLASSIFIED_DISTANCE * 0.71).weak).toBe(true);
    expect(at(2 * UNCLASSIFIED_DISTANCE * 0.69).similarity).toBeCloseTo(31, 6);
    expect(at(2 * UNCLASSIFIED_DISTANCE * 0.69).weak).toBe(false);
    expect(at(2 * UNCLASSIFIED_DISTANCE * 0.71).next).toBe('Hub City');
  });
});

describe('download dialog state (SC5, R23, R30)', () => {
  const onMap: AppState = { ...initialState('ko'), screen: 'map', view: kyView };

  it('names files <owner>-<repo> (SYSTEM §4-8)', () => {
    expect(fileBase(kyView)).toBe('sindresorhus-ky');
    expect(fileBase({ ...kyView, owner: 'a b', name: 'c/d' })).toBe('a-b-c-d');
  });

  it('makes the ?repo= link from the page address, or the site address when the build has one', () => {
    expect(shareLink(kyView, PAGE)).toBe('http://localhost:4173/?repo=sindresorhus/ky');
    expect(shareLink(kyView, { origin: 'https://x.github.io', pathname: '/metrository/' })).toBe('https://x.github.io/metrository/?repo=sindresorhus/ky');
    expect(shareLink(kyView, PAGE, 'https://x.github.io/metrository/')).toBe('https://x.github.io/metrository/?repo=sindresorhus/ky');
    expect(shareLink(kyView, PAGE, '  ')).toBe('http://localhost:4173/?repo=sindresorhus/ky');
  });

  it('makes no share link for a private repository (AC1-2)', () => {
    expect(shareLink({ ...kyView, isPrivate: true }, PAGE)).toBeNull();
  });

  it('opens with the poster on, paper theme and auto aspect (OPEN D22)', () => {
    const d = openDialog(onMap).dialog!;
    expect(d).toEqual({ poster: true, lastCommit: undefined, png: 'idle' });
    expect(artOptions(d, 'L')).toEqual({ theme: 'paper', aspect: 'auto', poster: true, shareLink: 'L', lastCommit: null });
    expect(openDialog(initialState('ko')).dialog).toBeNull();
  });

  it('puts the dialog link into the poster QR, the same address (AC6-1 part)', () => {
    const link = shareLink(kyView, PAGE);
    const svg = renderArt(artInput(kyView), artOptions(openDialog(onMap).dialog!, link));
    expect(svg).toContain(`data-link="${link}"`);
    const mapOnly = renderArt(artInput(kyView), artOptions(setPoster(openDialog(onMap), false).dialog!, link));
    expect(mapOnly).not.toContain('data-link');
  });

  it('asks for the last commit when the dialog opens and puts the date on the poster', async () => {
    const asked: string[] = [];
    const store = recordingStore(onMap);
    await openDownload(store, async (ref, token) => {
      asked.push(`${ref.owner}/${ref.repo}:${token ?? ''}`);
      return { date: '2026-12-19T10:00:00Z' };
    });
    expect(asked).toEqual(['sindresorhus/ky:']);
    const d = store.get().dialog!;
    expect(d.lastCommit).toEqual({ date: '2026-12-19T10:00:00Z' });
    expect(renderArt(artInput(kyView), artOptions(d, null))).toContain('Last commit 2026-12-19');
  });

  it('drops a last-commit answer that comes back after the map changed', async () => {
    const store = recordingStore(onMap);
    let answer!: (v: { date: string }) => void;
    const pending = openDownload(store, () => new Promise((r) => (answer = r)));
    const other = viewOf(kyCollection, drawMap(engine, ky, mapConfig()));
    store.set({ ...store.get(), view: other });
    answer({ date: '2026-01-01' });
    await pending;
    expect(store.get().dialog?.lastCommit).toBeUndefined();
  });

  it('shows 「PNG 만드는 중」 while saving and the alert when it fails', async () => {
    const store = recordingStore(openDialog(onMap));
    await savePng(store, async () => {});
    expect(store.history.map((s) => s.dialog?.png)).toEqual(['busy', 'idle']);
    const failing = recordingStore(openDialog(onMap));
    const err = await savePng(failing, async () => {
      throw new Error('canvas too large');
    });
    expect(err).toBeInstanceOf(Error);
    expect(failing.get().dialog?.png).toBe('error');
    expect(setPoster(failing.get(), false).dialog?.png).toBe('idle');
  });
});
