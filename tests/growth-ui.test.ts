// SC4 growth view (S16): the slider over the M6 series, its states and its copy. GitHub is the growth fixture's
// fake (tests/fixtures/growth.ts); nothing here calls the real GitHub.
import { beforeAll, describe, expect, it } from 'vitest';
import { screenCopy, signed } from '../src/design/copy';
import { buildGrowthSeries, samplePoints, SNAPSHOT_CAP, type GrowthSeries } from '../src/growth';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { CollectError } from '../src/source/github';
import { openGrowth, type GrowthDeps, type Store } from '../src/ui/actions';
import { fetchRepository } from '../src/ui/collect';
import {
  clockOf,
  closeGrowth,
  growthModel,
  growthOpen,
  growthReady,
  initialState,
  mapConfig,
  setGrowthIndex,
  snapshotCounts,
  startBuild,
  startGrowth,
  viewOf,
  type AppState,
  type GrowthState,
  type MapView,
} from '../src/ui/state';
import { FAKE_RESET, GROWTH_REPO, GROWTH_VERSIONS, growthGitHub, sourcePaths } from './fixtures/growth';

const engine = createEngine();
const ko = screenCopy.ko;

/** The main map of the growth fixture, collected through the given fake. */
async function mainView(fetch: typeof globalThis.fetch): Promise<MapView> {
  const collection = await fetchRepository(GROWTH_REPO, { fetch });
  return viewOf(collection, drawMap(engine, collection.raw, mapConfig()));
}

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

const onMap = (view: MapView): AppState => ({ ...initialState('ko'), screen: 'map', view, repoInput: GROWTH_REPO });

/** M6 with a fake GitHub that may differ from the one the main map was collected with. */
const depsWith = (fetch: typeof globalThis.fetch): GrowthDeps => ({ series: (ref, opts) => buildGrowthSeries(ref, { ...opts, fetch }) });

/** Release tags of the fixture with `extra` patch releases, in release-date order. */
const tagsOf = (extra: number) => [...GROWTH_VERSIONS.map((v) => v.tag), ...Array.from({ length: extra }, (_, k) => `v1.0.${k + 1}`)];
const versionOf = (tag: string) => GROWTH_VERSIONS.find((v) => v.tag === tag) ?? GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1];

describe('SC4 slider stops (PRD AC5-1, SYSTEM §4-7)', () => {
  for (const extra of [0, 3, 10]) {
    const tags = tagsOf(extra);
    it(`${tags.length} release tags: ${Math.min(tags.length, SNAPSHOT_CAP)} stops, first and last tag in, each the map of that tag's files`, async () => {
      const gh = growthGitHub({ extraReleases: extra });
      const view = await mainView(gh.fetch);
      const store = recordingStore(onMap(view));
      expect(await openGrowth(store, depsWith(gh.fetch))).toBeNull();
      expect(growthOpen(store.get())).toBe(true);

      const expected = samplePoints(tags, SNAPSHOT_CAP);
      const m = growthModel(store.get().growth!);
      expect(m.stops).toHaveLength(Math.min(tags.length, SNAPSHOT_CAP));
      expect(m.dots.filter((d) => d !== 'missing')).toHaveLength(expected.length);
      expect(m.missing).toBe(0);
      expect(m.notice).toBeNull();
      // The slider starts on the newest snapshot, which draws exactly like the main map; only the head's ref line
      // differs: the snapshot names its commit (short sha), the main map its branch (S23, PRD R12).
      expect(m.index).toBe(expected.length - 1);
      const noRef = (svg: string) => svg.replace(/<text class="hd-branch"[^>]*>[^<]*<\/text>/, '');
      expect(noRef(m.stops[m.index].svg)).toBe(noRef(view.draw.result.svg));

      // Slide from the first stop to the last: one map per stop, drawn from that tag's files.
      let s = setGrowthIndex(store.get(), 0);
      const seen: string[] = [];
      for (let i = 0; i < expected.length; i++) {
        s = setGrowthIndex(s, i);
        const at = growthModel(s.growth!);
        const stop = at.stops[at.index];
        seen.push(stop.label);
        expect(stop.graph.files.map((f) => f.id)).toEqual(sourcePaths(versionOf(stop.label)));
        expect(stop.svg.startsWith('<svg')).toBe(true);
        expect(at.dots.indexOf('current')).toBe(i);
        expect(ko.growth.position(at.missing + at.index + 1, at.dots.length)).toBe(`시점 ${expected.length}개 중 ${i + 1}번째`);
      }
      expect(seen).toEqual(expected);
      expect([seen[0], seen[seen.length - 1]]).toEqual([tags[0], tags[tags.length - 1]]);
      // Past the last stop the slider stays on it.
      expect(growthModel(setGrowthIndex(s, expected.length + 3).growth!).index).toBe(expected.length - 1);
      // The caption says how the stops were picked (SC4.7): n is the snapshots picked, at most 12 (OPEN YT-14).
      expect(ko.growth.basis(m.basis!.mode, m.basis!.points, m.basis!.cap)).toBe(
        `릴리스 태그 ${expected.length}개로 시점을 나눴어요. 태그가 12개보다 많으면 처음과 마지막을 넣어 고르게 뽑아요.`,
      );
    });
  }

  it('the main collection seeds the cache: the newest snapshot downloads no body', async () => {
    const gh = growthGitHub();
    const view = await mainView(gh.fetch);
    const before = gh.calls.length;
    await openGrowth(recordingStore(onMap(view)), depsWith(gh.fetch));
    const newest = GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1].commit;
    const growthCalls = gh.calls.slice(before);
    expect(growthCalls.filter((u) => u.includes(`/${newest}/`))).toEqual([]);
    expect(growthCalls.some((u) => u.includes(`/${GROWTH_VERSIONS[0].commit}/`))).toBe(true);
  });

  it('hands M6 the token, the config the main map was drawn with and the main collection', async () => {
    const gh = growthGitHub();
    const view = await mainView(gh.fetch);
    const seen: Parameters<GrowthDeps['series']>[] = [];
    const store = recordingStore({ ...onMap(view), token: ' github_pat_SECRET ' });
    await openGrowth(store, {
      series: async (ref, opts) => {
        seen.push([ref, opts]);
        return { mode: 'releases', snapshots: [], available: 0, skipped: [] };
      },
    });
    expect(seen).toHaveLength(1);
    const [ref, opts] = seen[0];
    expect(ref).toEqual({ owner: 'growth-owner', repo: 'growth-fixture' });
    expect(opts.token).toBe('github_pat_SECRET');
    expect(opts.config).toBe(view.draw.config);
    expect(opts.main).toBe(view.collection.sources);
  });
});

describe('SC4 states (ia.json SC4 기본, 빈 상태, 불러오는 중, 오류)', () => {
  it('while building: progress (done/total) over the dimmed card, the newest snapshot first', async () => {
    const gh = growthGitHub();
    const view = await mainView(gh.fetch);
    const store = recordingStore(onMap(view));
    await openGrowth(store, depsWith(gh.fetch));
    const building = store.history.filter((s) => s.growth?.busy).map((s) => growthModel(s.growth!));
    expect(building[0].notice).toEqual({ kind: 'progress', done: 0, total: 0 });
    expect(building.slice(1).map((m) => m.notice)).toEqual([1, 2, 3, 4, 5].map((done) => ({ kind: 'progress', done, total: 5 })));
    expect(building.every((m) => m.dim)).toBe(true);
    expect(building[2].dots).toEqual(['missing', 'missing', 'missing', 'done', 'current']);
    expect(ko.growth.building(2, 5)).toBe('시점 노선도를 만드는 중 (2/5)');
  });

  it('a rate limit keeps the snapshots made (the newest), shows the reason, the reset time and what is left', async () => {
    const view = await mainView(growthGitHub().fetch);
    const store = recordingStore(onMap(view));
    // releases, tags, then the trees of v1.0.0 and v0.4.0; the next API call is refused.
    await openGrowth(store, depsWith(growthGitHub({ limitAfter: 4 }).fetch));
    const m = growthModel(store.get().growth!);
    expect(m.stops.map((s) => s.label)).toEqual(['v0.4.0', 'v1.0.0']);
    expect(m.notice).toEqual({ kind: 'stopped', code: 'rate-limit', made: 2, rest: 3, resetAt: FAKE_RESET * 1000 });
    expect(m.dots).toEqual(['missing', 'missing', 'missing', 'done', 'current']);
    const clock = clockOf(FAKE_RESET * 1000);
    expect(ko.growth.stopped('rate-limit', 2, 3, clock)).toBe(`GitHub 호출 한도에 걸려 시점 2개까지만 만들었어요. ${clock} 뒤에 다시 시도하면 남은 3개를 이어서 만들어요.`);

    // 다시 시도: the stopped series stays on screen while the new one is built, then the full series replaces it.
    const before = store.get().growth!.series;
    store.history.length = 0;
    await openGrowth(store, depsWith(growthGitHub().fetch), true);
    expect(store.history.filter((s) => s.growth?.busy).every((s) => s.growth!.series === before)).toBe(true);
    const full = growthModel(store.get().growth!);
    expect([full.stops.length, full.missing, full.notice]).toEqual([5, 0, null]);
  });

  it('a limit before any snapshot: nothing made, every picked snapshot left, no slider stop', async () => {
    const view = await mainView(growthGitHub().fetch);
    const store = recordingStore(onMap(view));
    await openGrowth(store, depsWith(growthGitHub({ limitAfter: 2 }).fetch));
    const m = growthModel(store.get().growth!);
    expect(m.stops).toEqual([]);
    expect(m.notice).toEqual({ kind: 'stopped', code: 'rate-limit', made: 0, rest: 5, resetAt: FAKE_RESET * 1000 });
    expect(m.empty).toBeNull();
    expect(ko.growth.stopped('rate-limit', 0, 5, '15:20')).toBe('GitHub 호출 한도에 걸려 시점 노선도를 만들지 못했어요. 15:20 뒤에 다시 시도해 주세요.');
    expect(ko.growth.stopped('network', 7, 5, null)).toBe(
      'GitHub에서 파일을 받지 못해 시점 7개까지만 만들었어요. 네트워크 연결을 확인하고 다시 시도하면 남은 5개를 이어서 만들어요.',
    );
  });

  it('a failure other than a stop is shown with its error text', async () => {
    const view = await mainView(growthGitHub().fetch);
    const store = recordingStore(onMap(view));
    const err = await openGrowth(store, {
      series: async () => {
        throw new CollectError('not-found-or-private');
      },
    });
    expect(err).toBeInstanceOf(CollectError);
    const m = growthModel(store.get().growth!);
    expect(m.notice).toEqual({ kind: 'failure', failure: { code: 'not-found-or-private', repo: GROWTH_REPO } });
    expect(store.get().view).toBe(view);
  });

  describe('series shapes', () => {
    let view: MapView;
    let full: GrowthSeries;
    beforeAll(async () => {
      const gh = growthGitHub();
      view = await mainView(gh.fetch);
      full = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config: view.draw.config, main: view.collection.sources });
    });
    const shown = (series: GrowthSeries) => growthModel(growthReady(startGrowth(onMap(view), view), view, series).growth!);

    it('skipped snapshots are not stops; the caption names them after the basis', () => {
      const m = shown({ ...full, skipped: ['v0.0.9', 'v0.0.10'] });
      expect(m.stops).toHaveLength(5);
      expect(m.dots).toHaveLength(5);
      expect(m.skipped).toEqual(['v0.0.9', 'v0.0.10']);
      expect(ko.growth.skipped(m.skipped)).toBe('분석할 소스 파일이 없는 시점 2개(v0.0.9, v0.0.10)는 건너뛰었어요.');
      expect(screenCopy.en.growth.skipped(['v0.0.9'])).toBe('Left out 1 snapshot with no source files to analyze: v0.0.9.');
    });

    it('more than 12 tags: the basis counts the 12 snapshots picked, not the tags there were (SC4.7, CASES H-1a)', () => {
      const m = shown({ ...full, available: 30 });
      expect(m.basis).toEqual({ mode: 'releases', points: SNAPSHOT_CAP, cap: SNAPSHOT_CAP });
      expect(ko.growth.basis(m.basis!.mode, m.basis!.points, m.basis!.cap)).toBe(
        '릴리스 태그 12개로 시점을 나눴어요. 태그가 12개보다 많으면 처음과 마지막을 넣어 고르게 뽑아요.',
      );
    });

    it('one month and no tags: the empty state of the frame', () => {
      const m = shown({ mode: 'monthly', snapshots: [full.snapshots[4]], available: 1, skipped: [] });
      expect(m.empty).toEqual({ monthly: true, drawable: 1 });
      expect(ko.growth.emptyMonthly).toBe(
        '이 저장소는 릴리스 태그가 없고 커밋도 한 달 안에만 있어 시점이 하나뿐이에요. 노선도로 돌아가면 지금 구조를 볼 수 있어요.',
      );
    });

    it('nothing drawable at any snapshot: the empty state says so', () => {
      const m = shown({ mode: 'releases', snapshots: [], available: 5, skipped: GROWTH_VERSIONS.map((v) => v.tag) });
      expect(m.empty).toEqual({ monthly: false, drawable: 0 });
      expect(ko.growth.emptyDrawable(0)).toBe('이 저장소는 그릴 소스 파일이 있는 시점이 없어요. 노선도로 돌아가면 지금 구조를 볼 수 있어요.');
    });

    it('two snapshots or more are never the empty state', () => {
      expect(shown({ ...full, snapshots: full.snapshots.slice(3) }).empty).toBeNull();
    });

    it('the line above the map: change from the snapshot before, counts for the first', () => {
      const [a, b] = full.snapshots.map(snapshotCounts);
      expect(a.files).toBe(sourcePaths(GROWTH_VERSIONS[0]).length);
      expect(ko.growth.change(b.files - a.files, b.stations - a.stations)).toBe(`파일 ${signed(b.files - a.files)}, 역 ${signed(b.stations - a.stations)}`);
      expect(ko.growth.counts(26, 14)).toBe('파일 26개, 역 14개');
    });
  });
});

describe('SC4 open and close (ia.json flows, IA rule 「자리」, 「상단 바」)', () => {
  it('closing goes back to SC2; opening again on the same map fetches nothing', async () => {
    const gh = growthGitHub();
    const view = await mainView(gh.fetch);
    const store = recordingStore(onMap(view));
    await openGrowth(store, depsWith(gh.fetch));
    store.set(setGrowthIndex(store.get(), 1));
    store.set(closeGrowth(store.get()));
    expect(growthOpen(store.get())).toBe(false);
    expect(store.get().screen).toBe('map');
    const calls = gh.calls.length;
    await openGrowth(store, depsWith(gh.fetch));
    expect(gh.calls.length).toBe(calls);
    expect(growthOpen(store.get())).toBe(true);
    expect(store.get().growth!.index).toBe(1);
  });

  it('노선도 만들기 closes SC4 and drops its series; an answer for the old map is ignored', async () => {
    const view = await mainView(growthGitHub().fetch);
    let answer!: (s: GrowthSeries) => void;
    const store = recordingStore(onMap(view));
    const pending = openGrowth(store, { series: () => new Promise((r) => (answer = r)) });
    expect(growthOpen(store.get())).toBe(true);
    store.set(startBuild(store.get()));
    expect(store.get().growth).toBeNull();
    answer({ mode: 'releases', snapshots: [], available: 0, skipped: [] });
    await pending;
    expect(store.get().growth).toBeNull();
  });

  it('a series that lands after SC4 was closed is kept for the next open', async () => {
    const view = await mainView(growthGitHub().fetch);
    let answer!: (s: GrowthSeries) => void;
    const store = recordingStore(onMap(view));
    const pending = openGrowth(store, { series: () => new Promise((r) => (answer = r)) });
    store.set(closeGrowth(store.get()));
    answer({ mode: 'releases', snapshots: [], available: 3, skipped: ['a', 'b', 'c'] });
    await pending;
    const g = store.get().growth as GrowthState;
    expect([g.open, g.busy, g.series?.available]).toEqual([false, false, 3]);
  });

  it('opening needs a map and does nothing while a map is being built', async () => {
    let called = 0;
    const deps: GrowthDeps = {
      series: async () => {
        called++;
        return { mode: null, snapshots: [], available: 0, skipped: [] };
      },
    };
    await openGrowth(recordingStore(initialState('ko')), deps);
    const view = await mainView(growthGitHub().fetch);
    await openGrowth(recordingStore({ ...onMap(view), busy: true }), deps);
    expect(called).toBe(0);
  });
});

describe('signed counts (COPY §4)', () => {
  it('puts + on a gain, - on a loss and no sign on 0', () => {
    expect([signed(0), signed(12), signed(-3), signed(1234), signed(-0.4), signed(-1500)]).toEqual(['0', '+12', '-3', '+1,234', '0', '-1,500']);
  });
});
