// SC4 growth view (S16, S30): the commit picker, the slider over the M6 series, their states and their copy. GitHub
// is the growth fixture's fake (tests/fixtures/growth.ts); nothing here calls the real GitHub.
import { describe, expect, it } from 'vitest';
import { screenCopy, signed } from '../src/design/copy';
import { buildGrowthSeries, SNAPSHOT_CAP, type GrowthSeries, type Snapshot } from '../src/growth';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { CollectError, fetchCommitPage } from '../src/source/github';
import { buildGrowth, growthConfig, moreCommits, openGrowth, type GrowthDeps, type Store } from '../src/ui/actions';
import { fetchRepository } from '../src/ui/collect';
import {
  canBuildGrowth,
  closeGrowth,
  commitRows,
  growthHasMore,
  growthModel,
  growthOpen,
  growthReady,
  initialState,
  mapConfig,
  pickedCommits,
  setGrowthIndex,
  snapshotLine,
  startBuild,
  startGrowth,
  togglePick,
  viewOf,
  type AppState,
  type GrowthState,
  type MapView,
} from '../src/ui/state';
import { commitList, FAKE_RESET, GROWTH_API, GROWTH_REPO, GROWTH_VERSIONS, growthGitHub, sourcePaths } from './fixtures/growth';

const engine = createEngine();
const ko = screenCopy.ko;
const en = screenCopy.en;
/** Rows of the fake history: more than one page, so 「더 보기」 has a second page of 30. */
const HISTORY = 130;
const ROWS = commitList(HISTORY);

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

/** M1 and M6 with a fake GitHub that may differ from the one the main map was collected with. */
const depsWith = (fetch: typeof globalThis.fetch): GrowthDeps => ({
  commits: (ref, opts) => fetchCommitPage(ref, { ...opts, fetch }),
  series: (ref, opts) => buildGrowthSeries(ref, { ...opts, fetch }),
});

const g = (store: Store): GrowthState => store.get().growth!;
const pick = (store: Store, ...rows: number[]) => {
  for (const r of rows) store.set(togglePick(store.get(), commitRows(g(store))[r].sha));
};
const firstLine = (message: string) => message.split('\n')[0];
const apis = (calls: string[]) => calls.filter((u) => u.startsWith('https://api.github.com/'));

/** SC4 opened over the main map, the first page in. */
async function opened(o: { limitAfter?: number } = {}) {
  const main = growthGitHub({ history: HISTORY });
  const view = await mainView(main.fetch);
  const gh = growthGitHub({ history: HISTORY, ...o });
  const store = recordingStore(onMap(view));
  const deps = depsWith(gh.fetch);
  expect(await openGrowth(store, deps)).toBeNull();
  return { view, gh, store, deps };
}

describe('SC4 commit picker (PRD R24, R25, AC5-1; CASES G-1 to G-3)', () => {
  it('성장 보기 asks for the latest 100 commits with one call and nothing else; rows carry message, author and date', async () => {
    const { gh, store } = await opened();
    expect(growthOpen(store.get())).toBe(true);
    expect(apis(gh.calls)).toEqual([`${GROWTH_API}/commits?per_page=100`]);
    const rows = commitRows(g(store));
    expect(rows).toHaveLength(100);
    expect(growthHasMore(g(store))).toBe(true);
    rows.forEach((row, i) => {
      expect(row.sha).toBe(ROWS[i].sha);
      expect(row.message).toBe(firstLine(ROWS[i].message));
      const meta = ko.growth.commitMeta(row.author, row.date.slice(0, 10));
      expect(meta).toBe(`${ROWS[i].author}, ${ROWS[i].date.slice(0, 10)}`);
      // No e-mail address anywhere in what a row shows (the answer carries three per commit).
      expect(`${row.message} ${meta}`).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    });
    expect(canBuildGrowth(g(store))).toBe(false);
    expect(growthModel(g(store)).empty).toBe('pick');
  });

  it('「더 보기」 stacks the next page from the pinned top commit; the last page ends it', async () => {
    const { gh, store, deps } = await opened();
    const before = gh.calls.length;
    expect(await moreCommits(store, deps)).toBeNull();
    expect(gh.calls.slice(before)).toEqual([`${GROWTH_API}/commits?sha=${ROWS[0].sha}&per_page=100&page=2`]);
    expect(commitRows(g(store)).map((r) => r.sha)).toEqual(ROWS.map((r) => r.sha));
    expect(growthHasMore(g(store))).toBe(false);
    // Nothing more to ask.
    expect(await moreCommits(store, deps)).toBeNull();
    expect(gh.calls.length).toBe(before + 1);
  });

  it('fewer than 2 picked locks the build; at 12 a 13th is not picked; a pick can be taken back', async () => {
    const { store } = await opened();
    pick(store, 0);
    expect(g(store).picked).toHaveLength(1);
    expect(canBuildGrowth(g(store))).toBe(false);
    expect(ko.growth.picked(1)).toBe('고른 커밋 1개');
    pick(store, 1);
    expect(canBuildGrowth(g(store))).toBe(true);
    pick(store, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11);
    expect(g(store).picked).toHaveLength(SNAPSHOT_CAP);
    const at12 = store.get();
    pick(store, 12);
    expect(store.get()).toBe(at12);
    expect(g(store).picked).not.toContain(commitRows(g(store))[12].sha);
    expect(ko.growth.picked(g(store).picked.length)).toBe('고른 커밋 12개');
    pick(store, 3);
    expect(g(store).picked).toHaveLength(11);
    pick(store, 12);
    expect(g(store).picked).toContain(commitRows(g(store))[12].sha);
  });

  it('hands M6 the picks oldest first, the token, the asked config, the main collection and the map’s cache', async () => {
    const { view, store } = await opened();
    store.set({ ...store.get(), token: ' github_pat_FAKE_FOR_QA_ONLY ' });
    pick(store, 0, 49, 99);
    const seen: Parameters<GrowthDeps['series']>[] = [];
    const deps: GrowthDeps = {
      commits: async () => {
        throw new Error('not asked');
      },
      series: async (ref, opts) => {
        seen.push([ref, opts]);
        return { snapshots: [], picked: 3, skipped: [] };
      },
    };
    await buildGrowth(store, deps);
    await buildGrowth(store, deps);
    expect(seen).toHaveLength(2);
    const [ref, opts] = seen[0];
    expect(ref).toEqual({ owner: 'growth-owner', repo: 'growth-fixture' });
    expect(opts.token).toBe('github_pat_FAKE_FOR_QA_ONLY');
    expect(opts.picked.map((c) => c.sha)).toEqual([99, 49, 0].map((i) => ROWS[i].sha));
    expect(opts.config).toEqual(growthConfig(view.draw));
    expect(opts.config.compression.auto).toBe(true);
    expect(opts.main).toBe(view.collection.sources);
    // 다시 시도 takes the same picks and the same blob cache (SYSTEM §4-7 v3).
    expect(seen[1][1].picked).toEqual(opts.picked);
    expect(seen[1][1].cache).toBe(opts.cache);
  });

  it('the series config asks for the values before the main map’s compression, with compression on', async () => {
    const view = await mainView(growthGitHub().fetch);
    const forced = drawMap(engine, view.collection.raw, { ...mapConfig(), compression: { ...mapConfig().compression, threshold: 0 } });
    expect(forced.compression.applied).toBe(true);
    const cfg = growthConfig(forced);
    expect([cfg.clustering.maxLines, cfg.selection.maxStations, cfg.clustering.maxCities]).toEqual([
      forced.compression.from.maxLines,
      forced.compression.from.maxStations,
      forced.compression.from.maxCities,
    ]);
    expect(cfg.compression.auto).toBe(true);
  });
});

describe('SC4 build from the picked commits (PRD AC5-1; CASES G-4)', () => {
  it('3 picks: 3 stops oldest first, each the map of that commit with its message and name, never 「역 0」', async () => {
    const { store, deps } = await opened();
    pick(store, 0, 49, 99);
    expect(await buildGrowth(store, deps)).toBeNull();
    const m = growthModel(g(store));
    expect(m.notice).toBeNull();
    expect(m.stops).toHaveLength(3);
    expect(m.index).toBe(2);
    const rows = [99, 49, 0].map((i) => ROWS[i]);
    let s = store.get();
    for (let i = 0; i < 3; i++) {
      s = setGrowthIndex(s, i);
      const at = growthModel(s.growth!);
      const stop = at.stops[at.index];
      expect(ko.growth.position(at.missing + at.index + 1, at.dots.length)).toBe(`시점 3개 중 ${i + 1}번째`);
      expect(stop.message).toBe(firstLine(rows[i].message));
      expect(stop.label).toBe(`${rows[i].date.slice(0, 10)} ${rows[i].sha.slice(0, 7)}`);
      expect(stop.graph.files.map((f) => f.id)).toEqual(sourcePaths(GROWTH_VERSIONS[rows[i].version]));
      expect(stop.layout.network.stations.length).toBeGreaterThan(0);
      const line = snapshotLine(at.stops, at.index)!;
      const text = line.kind === 'change' ? ko.growth.change(line.files, line.stations) : ko.growth.counts(line.files, line.stations);
      expect(text).not.toMatch(/역 0(?!\d)/);
      expect(stop.svg).not.toMatch(/\b0 stations/);
    }
    expect(ko.growth.auto).toBe('시점마다 자동 압축으로 역 수를 정해요.');
  });

  it('while building: progress (done/total) from 0, the card dimmed, picks and 더 보기 locked, the button busy', async () => {
    const { store, deps } = await opened();
    pick(store, 0, 49, 99);
    await buildGrowth(store, deps);
    const building = store.history.filter((s) => s.growth?.busy).map((s) => s.growth!);
    expect(building.map((b) => growthModel(b).notice)).toEqual([0, 1, 2, 3].map((done) => ({ kind: 'progress', done, total: 3 })));
    expect(building.every((b) => growthModel(b).dim && !canBuildGrowth(b))).toBe(true);
    const busy = { ...store.get(), growth: building[1] };
    expect(togglePick(busy, commitRows(building[1])[5].sha)).toBe(busy);
    expect(ko.growth.building(2, 3)).toBe('시점 노선도를 만드는 중 (2/3)');
    expect(ko.growth.buildBusy).toBe('만드는 중');
  });

  it('a rate limit keeps the snapshots made (the newest), says how many of the picked were made, and retries the same picks', async () => {
    // The first page, then trees of the two newest picks; the next API call is refused.
    const { view, store } = await opened();
    pick(store, 0, 49, 99);
    await buildGrowth(store, depsWith(growthGitHub({ history: HISTORY, limitAfter: 2 }).fetch));
    const m = growthModel(g(store));
    expect(m.stops).toHaveLength(2);
    expect(m.notice).toEqual({ kind: 'stopped', code: 'rate-limit', picked: 3, made: 2, resetAt: FAKE_RESET * 1000 });
    expect(m.dots).toEqual(['missing', 'done', 'current']);
    expect(ko.growth.stopped('rate-limit', 3, 2)).toBe('호출 한도에 막혀 고른 커밋 3개 가운데 2개까지만 만들었어요.');

    // 다시 시도: the stopped series stays on screen while the same picks are built again with the same cache.
    const before = g(store).series;
    const cache = g(store).cache;
    const cached = cache.size;
    expect(cached).toBeGreaterThan(0);
    store.history.length = 0;
    const gh = growthGitHub({ history: HISTORY });
    await buildGrowth(store, depsWith(gh.fetch));
    expect(store.history.filter((s) => s.growth?.busy).every((s) => s.growth!.series === before)).toBe(true);
    const full = growthModel(g(store));
    expect([full.stops.length, full.missing, full.notice]).toEqual([3, 0, null]);
    expect(g(store).cache).toBe(cache);
    // The two newest commits' bodies were cached: the retry downloads only what the oldest adds.
    expect(gh.calls.filter((u) => u.startsWith('https://raw.githubusercontent.com/')).length).toBeLessThan(sourcePaths(GROWTH_VERSIONS[ROWS[99].version]).length);
    expect(store.get().view).toBe(view);
  });

  it('a limit before any snapshot: nothing made, no slider stop, the card says nothing more', async () => {
    const { store } = await opened();
    pick(store, 0, 99);
    await buildGrowth(store, depsWith(growthGitHub({ history: HISTORY, limitAfter: 0 }).fetch));
    const m = growthModel(g(store));
    expect(m.stops).toEqual([]);
    expect(m.notice).toEqual({ kind: 'stopped', code: 'rate-limit', picked: 2, made: 0, resetAt: FAKE_RESET * 1000 });
    expect(m.empty).toBeNull();
    expect(ko.growth.stopped('rate-limit', 2, 0)).toBe('호출 한도에 막혀 시점 노선도를 만들지 못했어요.');
    expect(ko.growth.stopped('network', 3, 2)).toBe('GitHub에서 파일을 받지 못해 고른 커밋 3개 가운데 2개까지만 만들었어요.');
  });

  it('a failure other than a stop is shown with its error text', async () => {
    const { view, store } = await opened();
    pick(store, 0, 1);
    const err = await buildGrowth(store, {
      commits: fetchCommitPage,
      series: async () => {
        throw new CollectError('not-found-or-private');
      },
    });
    expect(err).toBeInstanceOf(CollectError);
    expect(growthModel(g(store)).notice).toEqual({ kind: 'failure', failure: { code: 'not-found-or-private', repo: GROWTH_REPO } });
    expect(store.get().view).toBe(view);
  });

  it('a commit list that fails shows its error; 다시 시도 asks the first page again', async () => {
    const view = await mainView(growthGitHub().fetch);
    const store = recordingStore(onMap(view));
    const err = await openGrowth(store, depsWith(growthGitHub({ history: HISTORY, limitAfter: 0 }).fetch));
    expect(err).toBeInstanceOf(CollectError);
    expect(growthModel(g(store)).notice).toEqual({ kind: 'list', failure: { code: 'rate-limit', repo: GROWTH_REPO, resetAt: FAKE_RESET * 1000 } });
    expect(commitRows(g(store))).toEqual([]);
    expect(await moreCommits(store, depsWith(growthGitHub({ history: HISTORY }).fetch))).toBeNull();
    expect(commitRows(g(store))).toHaveLength(100);
    expect(growthModel(g(store)).notice).toBeNull();
  });
});

describe('SC4 card states (ia.json SC4 기본, 빈 상태, 불러오는 중, 오류)', () => {
  const stop = (stations: number, files: number, label = 'x'): Snapshot =>
    ({ label, commit: label, date: '2026-01-01T00:00:00Z', message: label, graph: { files: Array(files) }, layout: { network: { stations: Array(stations) } }, svg: '<svg/>' }) as unknown as Snapshot;

  it('before any build: the card asks for 2 commits or more', async () => {
    const { store } = await opened();
    expect(growthModel(g(store)).empty).toBe('pick');
    expect(ko.growth.emptyPick).toBe('커밋 목록에서 시점으로 삼을 커밋을 2개 이상 골라 주세요.');
    expect(ko.growth.picked(0)).toBe('고른 커밋 0개');
  });

  it('nothing drawable at any picked commit: the card says so; skipped commits are named in the caption', async () => {
    const { view, store } = await opened();
    pick(store, 0, 1);
    const s = startGrowth(store.get(), view);
    const none: GrowthSeries = { snapshots: [], picked: 2, skipped: ['2026-01-27 aaaaaaa', '2026-02-27 bbbbbbb'] };
    const m = growthModel(growthReady(s, view, none).growth!);
    expect(m.empty).toBe('none');
    expect(m.skipped).toEqual(none.skipped);
    expect(ko.growth.skipped(m.skipped)).toBe('분석할 소스 파일이 없는 시점 2개(2026-01-27 aaaaaaa, 2026-02-27 bbbbbbb)는 건너뛰었어요.');
  });

  it('the info line: counts for the first stop, the change after; an unchanged station count shows counts, never 「역 0」', () => {
    const stops = [stop(14, 26), stop(20, 43), stop(20, 70), stop(18, 70)];
    expect(snapshotLine(stops, 0)).toEqual({ kind: 'counts', files: 26, stations: 14 });
    expect(snapshotLine(stops, 1)).toEqual({ kind: 'change', files: 17, stations: 6 });
    expect(snapshotLine(stops, 2)).toEqual({ kind: 'counts', files: 70, stations: 20 });
    expect(snapshotLine(stops, 3)).toEqual({ kind: 'change', files: 0, stations: -2 });
    expect(snapshotLine(stops, 4)).toBeNull();
    expect(ko.growth.change(17, 6)).toBe('파일 +17, 역 +6');
    expect(ko.growth.counts(70, 20)).toBe('파일 70개, 역 20개');
    expect(ko.growth.change(0, -2)).toBe(`파일 ${signed(0)}, 역 -2`);
  });
});

describe('SC4 open and close (ia.json flows, IA rule 「자리」)', () => {
  it('closing goes back to SC2; opening again on the same map fetches nothing and keeps picks and series', async () => {
    const { gh, store, deps } = await opened();
    pick(store, 0, 99);
    await buildGrowth(store, deps);
    store.set(setGrowthIndex(store.get(), 0));
    store.set(closeGrowth(store.get()));
    expect(growthOpen(store.get())).toBe(false);
    expect(store.get().screen).toBe('map');
    const calls = gh.calls.length;
    await openGrowth(store, deps);
    expect(gh.calls.length).toBe(calls);
    expect(growthOpen(store.get())).toBe(true);
    expect([g(store).index, g(store).picked.length, g(store).series?.snapshots.length]).toEqual([0, 2, 2]);
  });

  it('노선도 만들기 drops the growth view; an answer for the old map is ignored', async () => {
    const { store } = await opened();
    pick(store, 0, 1);
    let answer!: (s: GrowthSeries) => void;
    const pending = buildGrowth(store, { commits: fetchCommitPage, series: () => new Promise((r) => (answer = r)) });
    store.set(startBuild(store.get()));
    expect(store.get().growth).toBeNull();
    answer({ snapshots: [], picked: 2, skipped: [] });
    await pending;
    expect(store.get().growth).toBeNull();
  });

  it('a series that lands after SC4 was closed is kept for the next open', async () => {
    const { store } = await opened();
    pick(store, 0, 1);
    let answer!: (s: GrowthSeries) => void;
    const pending = buildGrowth(store, { commits: fetchCommitPage, series: () => new Promise((r) => (answer = r)) });
    store.set(closeGrowth(store.get()));
    answer({ snapshots: [], picked: 2, skipped: ['a', 'b'] });
    await pending;
    expect([g(store).open, g(store).busy, g(store).series?.skipped]).toEqual([false, false, ['a', 'b']]);
  });

  it('opening needs a map and does nothing while a map is being built; building needs 2 picks', async () => {
    let called = 0;
    const deps: GrowthDeps = {
      commits: async () => {
        called++;
        throw new Error('no');
      },
      series: async () => {
        called++;
        return { snapshots: [], picked: 0, skipped: [] };
      },
    };
    await openGrowth(recordingStore(initialState('ko')), deps);
    const view = await mainView(growthGitHub().fetch);
    await openGrowth(recordingStore({ ...onMap(view), busy: true }), deps);
    expect(called).toBe(0);
    const { store } = await opened();
    pick(store, 0);
    expect(await buildGrowth(store, deps)).toBeNull();
    expect(called).toBe(0);
  });

  it('the picks M6 gets follow the list from the bottom, whatever order they were picked in', async () => {
    const { store } = await opened();
    pick(store, 7, 2, 40);
    expect(pickedCommits(g(store)).map((c) => c.sha)).toEqual([40, 7, 2].map((i) => ROWS[i].sha));
  });
});

describe('SC4 copy (ia.json SC4, COPY §3, §4)', () => {
  it('Korean strings of the frames', () => {
    expect([ko.growth.pickerTitle, ko.growth.pickerHelp, ko.growth.more, ko.growth.build]).toEqual([
      '커밋 고르기',
      '성장 시점으로 삼을 커밋을 2개부터 12개까지 골라요.',
      '더 보기',
      '시점 노선도 만들기',
    ]);
    expect(ko.growth.commitMeta('kim', '2024-11-28')).toBe('kim, 2024-11-28');
    expect(ko.growth.commitMeta('', '2024-11-28')).toBe('2024-11-28');
  });

  it('English has the same keys and no Hangul', () => {
    expect(Object.keys(en.growth).sort()).toEqual(Object.keys(ko.growth).sort());
    expect([en.growth.picked(1), en.growth.picked(3), en.growth.stopped('rate-limit', 3, 2)]).toEqual([
      '1 commit picked',
      '3 commits picked',
      'The API rate limit was reached, so only 2 of the 3 picked commits were built.',
    ]);
  });

  it('signed counts put + on a gain, - on a loss and no sign on 0 (COPY §4)', () => {
    expect([signed(0), signed(12), signed(-3), signed(1234), signed(-0.4), signed(-1500)]).toEqual(['0', '+12', '-3', '+1,234', '0', '-1,500']);
  });
});
