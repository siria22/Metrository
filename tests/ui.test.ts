import { describe, expect, it } from 'vitest';
import type { RawGraph } from '../src/ir/types';
import { drawMap, EmptyMapError } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { renderArt } from '../src/render/poster';
import { CollectError, type CollectedSources, type CollectOptions, type CollectStats } from '../src/source/github';
import { screenCopy } from '../src/design/copy';
import { cityG, complexitySign, type IdentityResult } from '../src/identity';
import { build, openDownload, savePng, type Store } from '../src/ui/actions';
import { identityCard } from '../src/ui/card';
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
    expect(failureOf(new EmptyMapError('all-excluded'), 'a/b').code).toBe('all-excluded');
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
    // diff DF11: the image language starts as the screen language.
    expect(d).toEqual({ poster: true, lastCommit: undefined, png: 'idle', theme: 'paper', aspect: 'auto', copy: 'idle', lang: 'ko' });
    expect(artOptions(d, 'L')).toEqual({ theme: 'paper', aspect: 'auto', poster: true, shareLink: 'L', lastCommit: null, lang: 'ko' });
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
    // Diff DF46: the bare date in both image languages.
    expect(renderArt(artInput(kyView), artOptions(d, null))).toContain('>2026-12-19</text>');
    expect(renderArt(artInput(kyView), artOptions({ ...d, lang: 'en' }, null))).toContain('>2026-12-19</text>');
  });

  it('settles the date as none when the last-commit reader throws', async () => {
    const store = recordingStore(onMap);
    await openDownload(store, async () => {
      throw new Error('network');
    });
    expect(store.get().dialog?.lastCommit).toBeNull();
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

describe('SC2 identity card (IA SC2.6 to SC2.9, v3 S29: AC3-1, AC3-2 screen part, OPEN W6, YT-24)', () => {
  const base = kyView.identity;
  const unclassified = (similarity: number, weak: boolean, degree: IdentityResult['degree'] = 'somewhat'): IdentityResult => ({
    ...base,
    archetype: { primary: null, secondary: null, distances: base.archetype.distances },
    combined: 'Unclassified',
    nearest: 'Modular Metropolis',
    second: 'Loop Network',
    similarity,
    weak,
    degree,
    urban: 'Single City',
    scale: 'Town',
    ncs: 63.4,
    complexity: { ...base.complexity, nearest: 'osaka', relation: 'like' },
  });

  it('shows the frame texts for an unclassified, weak repository (DF6, DF7, DF8, DF38, DF39, DF40)', () => {
    const card = identityCard(unclassified(17, true), screenCopy.ko, 'vitejs/vite');
    const { g, parts } = base.complexity;
    expect(card.map((i) => [i.name, i.value, ...i.glosses])).toEqual([
      // DF39: one line under an Unclassified type, the nearest type's shape and the degree word, no type name.
      ['유형', 'Modular Metropolis', '단단히 묶인 부분 여러 개로 나뉜 모양에 조금 가까워요'],
      ['도시 구성', 'Single City', '모든 길이 도심으로 모이는 도시예요'],
      ['규모', 'Town', '하루면 구석구석 둘러볼 수 있는 아담한 소도시예요'],
      // DF22: the G and its sign line on the complexity card, then the comparison card with the heading alone. DF40: the
      // G with the stations and lines it counted; DF38: the city alone.
      ['복잡도', `${Math.round(g)}: 역 ${parts.S}개, 노선 ${parts.L}개`, `${complexitySign(g, cityG('osaka'), 'like')} 오사카`],
      ['복잡도', '이 저장소는 "오사카"만큼 복잡해요'],
    ]);
    expect(card.map((i) => i.slot)).toEqual(['type', 'urban', 'scale', 'complexity', 'comparison']);
  });

  it('writes the same line when the match is not weak (DF7: no next-type line either way; DF39: one line)', () => {
    const [type] = identityCard(unclassified(62, false, 'fairly'), screenCopy.ko, 'a/b');
    expect(type.glosses).toEqual(['단단히 묶인 부분 여러 개로 나뉜 모양에 꽤 가까워요']);
  });

  it('shows a classified type by name with its gloss sentence alone, no closeness line and no similarity (DF28)', () => {
    const id: IdentityResult = { ...base, archetype: { ...base.archetype, primary: 'Hub City', secondary: null }, combined: 'Hub City', nearest: 'Hub City', degree: 'very', weak: false };
    const [type] = identityCard(id, screenCopy.ko, 'a/b');
    expect([type.value, ...type.glosses]).toEqual(['Hub City', '노선들이 허브 하나에 몰린 구조예요']);
  });

  it('reads the card from the M4 result of the drawn map', () => {
    const [type, urban, scale, , comparison] = identityCard(kyView.identity, screenCopy.en, 'sindresorhus/ky');
    const id = kyView.identity;
    expect(type.value).toBe(id.archetype.primary ? id.combined : id.nearest);
    expect(type.glosses).toEqual(id.archetype.primary ? [screenCopy.en.identity.typeGloss(id.archetype.primary, id.archetype.secondary)] : [screenCopy.en.identity.closeToShape(id.nearest, id.degree)]);
    expect([urban.value, scale.value]).toEqual([id.urban, id.scale]);
    expect(comparison.value).toBe(screenCopy.en.identity.compare(id.complexity.nearest, id.complexity.relation));
  });
});
