// M6 growth against the growth fixture's fake GitHub (SYSTEM §2 M6, §4-7 v3, PRD AC5-1, R23, R25). No real GitHub.
import { describe, expect, it } from 'vitest';
import { buildGrowthSeries, snapshotLabel, snapshotPoints, SNAPSHOT_CAP, SNAPSHOT_MIN, type PickedCommit } from '../src/growth';
import { withConfig, type MetroConfig } from '../src/ir/config';
import type { CleanGraph, ClusteredGraph, ModuleGraph, ScoredGraph } from '../src/ir/types';
import { buildRawGraph } from '../src/lang/build';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { renderSvg } from '../src/render/render';
import { selectStations } from '../src/pipeline/select';
import { followCities } from '../src/pipeline/warm';
import { fetchSnapshotSources, fetchSources, seedBlobCache, type BlobCache } from '../src/source/github';
import { growthConfig } from '../src/ui/actions';
import {
  blobSha,
  commitList,
  distinctBlobs,
  FAKE_RESET,
  GROWTH_API,
  GROWTH_RAW,
  GROWTH_REPO,
  GROWTH_VERSIONS,
  growthGitHub,
  sourcePaths,
  type FakeCommit,
} from './fixtures/growth';
import { versionGraph } from './growth-measure';

const REF = { owner: 'growth-owner', repo: 'growth-fixture' };
/** Obviously fake; never a real credential. */
const TOKEN = 'github_pat_FAKE_GROWTH_TOKEN_0000_not_real';
const config = withConfig({});
const raws = (calls: string[]) => calls.filter((u) => u.startsWith(GROWTH_RAW));
const apis = (calls: string[]) => calls.filter((u) => u.startsWith(GROWTH_API));

/** A commit list row as the screen hands it to M6: the first line of the message. */
const picked = (c: FakeCommit): PickedCommit => ({ sha: c.sha, date: c.date, message: c.message.split('\n')[0] });
const COMMITS = commitList();
/** The five release commits, oldest first. */
const RELEASES = GROWTH_VERSIONS.map((v) => picked(COMMITS.find((c) => c.sha === v.commit)!));
const labelOf = (i: number) => `${GROWTH_VERSIONS[i].date.slice(0, 10)} ${GROWTH_VERSIONS[i].commit.slice(0, 7)}`;
const stationsOf = (s: { layout: { network: { stations: unknown[] } } }) => s.layout.network.stations.length;

describe('picked commits (SYSTEM §1 PickedCommits, OPEN YT-22)', () => {
  it('orders by commit date, names each by date and short sha, keeps the message', () => {
    const points = snapshotPoints([RELEASES[3], RELEASES[0], RELEASES[4], RELEASES[1]]);
    expect(points.map((p) => p.label)).toEqual([0, 1, 3, 4].map(labelOf));
    expect(points.map((p) => p.commit)).toEqual([0, 1, 3, 4].map((i) => GROWTH_VERSIONS[i].commit));
    expect(points.map((p) => p.message)).toEqual(['Release v0.1.0', 'Release v0.2.0', 'Release v0.4.0', 'Release v1.0.0']);
    expect(snapshotLabel('2024-03-02T10:00:00Z', 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678')).toBe('2024-03-02 a1b2c3d');
  });

  it('takes 2 to 12 commits; a commit picked twice counts once; the same date keeps the order given', () => {
    expect([SNAPSHOT_MIN, SNAPSHOT_CAP]).toEqual([2, 12]);
    const many = commitList(30).map(picked);
    expect(() => snapshotPoints([RELEASES[0]])).toThrow(RangeError);
    expect(() => snapshotPoints([RELEASES[0], RELEASES[0]])).toThrow(RangeError);
    expect(() => snapshotPoints(many.slice(0, 13))).toThrow(RangeError);
    expect(snapshotPoints(many.slice(0, 12))).toHaveLength(12);
    expect(snapshotPoints([RELEASES[1], RELEASES[0], RELEASES[1]]).map((p) => p.commit)).toEqual([RELEASES[0].sha, RELEASES[1].sha]);
    const twin = { ...RELEASES[2], sha: 'b'.repeat(40), message: 'Same minute' };
    expect(snapshotPoints([twin, RELEASES[2]]).map((p) => p.message)).toEqual(['Same minute', 'Release v0.3.0']);
    expect(snapshotPoints([RELEASES[2], twin]).map((p) => p.message)).toEqual(['Release v0.3.0', 'Same minute']);
  });
});

describe('snapshot collection with the blob cache (SYSTEM §1 BlobCache, RISKS K1)', () => {
  it('downloads each distinct blob once across the five releases, and nothing on a second pass', async () => {
    const gh = growthGitHub();
    const cache: BlobCache = new Map();
    for (const v of GROWTH_VERSIONS) {
      const got = await fetchSnapshotSources(REF, v.commit, cache, { fetch: gh.fetch });
      expect(got.input.sources.map((s) => s.path)).toEqual(sourcePaths(v));
      expect(got.input.packageJsons.map((p) => p.content)).toEqual([v.files['package.json']]);
    }
    const distinct = distinctBlobs(GROWTH_VERSIONS).size;
    const bodies = GROWTH_VERSIONS.reduce((s, v) => s + sourcePaths(v).length + 1, 0);
    expect(raws(gh.calls)).toHaveLength(distinct);
    expect(distinct).toBeLessThan(bodies);
    expect(new Set(raws(gh.calls)).size).toBe(distinct);

    const before = gh.calls.length;
    for (const v of GROWTH_VERSIONS) await fetchSnapshotSources(REF, v.commit, cache, { fetch: gh.fetch });
    expect(raws(gh.calls.slice(before))).toHaveLength(0);
  });

  it('reads bodies at the snapshot commit, and the main collection seeds the cache', async () => {
    const gh = growthGitHub();
    const main = await fetchSources(GROWTH_REPO, { fetch: gh.fetch });
    const cache: BlobCache = new Map();
    seedBlobCache(cache, main);
    const latest = GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1];
    expect(cache.has(blobSha(latest.files['src/core/app.ts']))).toBe(true);
    const before = gh.calls.length;
    const got = await fetchSnapshotSources(REF, latest.commit, cache, { fetch: gh.fetch });
    expect(raws(gh.calls.slice(before))).toHaveLength(0);
    expect(got.reused).toBe(sourcePaths(latest).length + 1);

    const old = GROWTH_VERSIONS[1];
    const mark = gh.calls.length;
    await fetchSnapshotSources(REF, old.commit, cache, { fetch: gh.fetch });
    const fetched = raws(gh.calls.slice(mark));
    expect(fetched.length).toBeGreaterThan(0);
    expect(fetched.every((u) => u.startsWith(`${GROWTH_RAW}${old.commit}/`))).toBe(true);
  });

  it('with a token asks only git/blobs by sha (each sha once) and never a raw address (SYSTEM §4-1 v3)', async () => {
    const gh = growthGitHub({ token: TOKEN });
    const v = GROWTH_VERSIONS[2];
    const got = await fetchSnapshotSources(REF, v.commit, new Map(), { fetch: gh.fetch, token: TOKEN });
    expect(got.input.sources.map((s) => s.path)).toEqual(sourcePaths(v));
    expect(raws(gh.calls)).toHaveLength(0);
    const bodies = gh.calls.filter((u) => !u.includes('/git/trees/'));
    expect(bodies.every((u) => u.startsWith(`${GROWTH_API}/git/blobs/`))).toBe(true);
    expect(new Set(bodies).size).toBe(bodies.length);
    expect(bodies).toHaveLength(distinctBlobs([v]).size);
    expect(gh.calls.some((u) => u.includes(TOKEN))).toBe(false);
  });

  it('with a token, a body that hits the limit stops the series with the reset time (RISKS K6)', async () => {
    const gh = growthGitHub({ token: TOKEN, limitAfter: 6 });
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, token: TOKEN, config, picked: RELEASES });
    expect(gh.calls[6]).toContain('/git/blobs/'); // the seventh API call, the first one over the limit
    expect(series.stoppedBy).toEqual({ code: 'rate-limit', resetAt: FAKE_RESET * 1000 });
  });
});

describe('growth series of the picked commits (PRD AC5-1, SYSTEM §4-7 v3)', () => {
  it('one snapshot per picked commit, oldest first, each drawn from that commit; only trees are asked', async () => {
    const gh = growthGitHub();
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config, picked: [RELEASES[4], RELEASES[0], RELEASES[2]] });
    expect(series.stoppedBy).toBeUndefined();
    expect([series.picked, series.skipped]).toEqual([3, []]);
    expect(series.snapshots.map((s) => s.label)).toEqual([0, 2, 4].map(labelOf));
    expect(series.snapshots.map((s) => s.message)).toEqual(['Release v0.1.0', 'Release v0.3.0', 'Release v1.0.0']);
    series.snapshots.forEach((s, k) => {
      const v = GROWTH_VERSIONS[[0, 2, 4][k]];
      expect(s.commit).toBe(v.commit);
      expect(s.date).toBe(v.date);
      expect(s.graph.files.map((f) => f.id)).toEqual(sourcePaths(v));
      expect(stationsOf(s)).toBeGreaterThan(0);
      expect(s.svg.startsWith('<svg')).toBe(true);
    });
    // One tree per snapshot and nothing else: no tags, releases or commit lists (SYSTEM §4-7 v3).
    expect(apis(gh.calls)).toHaveLength(3);
    expect(apis(gh.calls).every((u) => u.includes('/git/trees/'))).toBe(true);
  });

  it('each snapshot is compressed on its own by the drawMap rule: above the threshold cut, below kept', async () => {
    const engine = createEngine();
    const graphs = GROWTH_VERSIONS.map(versionGraph);
    const ncs = graphs.map((g) => drawMap(engine, g, withConfig({ compression: { auto: false } })).compression.ncsBefore);
    // A threshold between the simplest and the most tangled release: some snapshots compress and some do not.
    const threshold = (Math.min(...ncs) + Math.max(...ncs)) / 2;
    const cfg: MetroConfig = withConfig({ compression: { auto: true, threshold } });
    const alone = graphs.map((g) => drawMap(engine, g, cfg));
    expect(new Set(alone.map((d) => d.compression.applied))).toEqual(new Set([true, false]));
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub().fetch, config: cfg, picked: RELEASES });
    expect(series.snapshots.map(stationsOf)).toEqual(alone.map((d) => d.result.network.stations.length));
    // Off, every snapshot keeps the asked values: the compressed ones would have more stations.
    const plain = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub().fetch, config: withConfig({ compression: { auto: true, threshold: 1000 } }), picked: RELEASES });
    alone.forEach((d, i) => {
      if (d.compression.applied) expect(stationsOf(series.snapshots[i])).toBeLessThan(stationsOf(plain.snapshots[i]));
    });
  });

  it('the snapshot of the main map’s commit draws exactly like the main map, compressed and with tree checks', async () => {
    const latest = GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1];
    const gh = growthGitHub();
    const main = await fetchSources(GROWTH_REPO, { fetch: gh.fetch });
    expect(main.input.sources.map((s) => s.path)).toEqual(sourcePaths(latest));
    const raw = buildRawGraph(main.input);
    const asked = withConfig({ compression: { auto: true, threshold: 0 } });
    const drawn = drawMap(createEngine(), raw, asked, { include: [], exclude: ['src/devtools'] });
    expect(drawn.compression.applied).toBe(true);
    expect(drawn.config.selection.excluded.length).toBeGreaterThan(0);
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config: growthConfig(drawn), main, picked: [RELEASES[1], RELEASES[4]] });
    // Only the head's ref line differs: the snapshot names its commit (short sha), the main map its branch (S23, PRD R12).
    const noRef = (svg: string) => svg.replace(/<text class="hd-branch"[^>]*>[^<]*<\/text>/, '');
    // The main map sits in its frame (diff DF9) and a snapshot keeps its drawing's size, so the drawing is compared.
    const last = series.snapshots[series.snapshots.length - 1];
    expect(drawn.result.frame).not.toBeNull();
    expect(noRef(last.svg)).toBe(noRef(renderSvg(drawn.result.layout, drawn.config.render, drawn.result.reduced.report)));
    // The older snapshot had no devtools folder; it draws without the exclusion instead of failing.
    expect(series.snapshots).toHaveLength(2);
  });

  it('a rate limit keeps the snapshots made so far (the newest) and says when to retry', async () => {
    // Trees of v1.0.0 and v0.4.0; the third API call is refused.
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ limitAfter: 2 }).fetch, config, picked: RELEASES });
    expect(series.snapshots.map((s) => s.label)).toEqual([3, 4].map(labelOf));
    expect(series.stoppedBy).toEqual({ code: 'rate-limit', resetAt: FAKE_RESET * 1000 });
    expect(series.picked).toBe(5);

    const none = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ limitAfter: 0 }).fetch, config, picked: RELEASES });
    expect(none).toEqual({ snapshots: [], picked: 5, skipped: [], stoppedBy: { code: 'rate-limit', resetAt: FAKE_RESET * 1000 } });
  });

  it('a retry with the same cache downloads only bodies it has not seen (SYSTEM §4-7 v3)', async () => {
    const cache: BlobCache = new Map();
    const first = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ limitAfter: 2 }).fetch, config, picked: RELEASES, cache });
    expect(first.snapshots).toHaveLength(2);
    const gh = growthGitHub();
    const again = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config, picked: RELEASES, cache });
    expect([again.snapshots.length, again.stoppedBy]).toEqual([5, undefined]);
    const seen = distinctBlobs(GROWTH_VERSIONS.slice(3));
    const unseen = [...distinctBlobs(GROWTH_VERSIONS.slice(0, 3))].filter((b) => !seen.has(b));
    expect(raws(gh.calls)).toHaveLength(unseen.length);
    expect(unseen.length).toBeLessThan(distinctBlobs(GROWTH_VERSIONS).size);
  });

  it('a snapshot with nothing to draw is skipped, counted in the progress, and the series goes on', async () => {
    // A size cap of one byte leaves no source file to download at any commit.
    const gh = growthGitHub();
    await expect(fetchSnapshotSources(REF, GROWTH_VERSIONS[0].commit, new Map(), { fetch: gh.fetch, maxFileBytes: 1 })).rejects.toMatchObject({ code: 'no-source' });
    const progress: number[][] = [];
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config, maxFileBytes: 1, picked: RELEASES, onSnapshot: (d, t) => progress.push([d, t]) });
    expect(series.stoppedBy).toBeUndefined();
    expect(series.snapshots).toEqual([]);
    expect(series.skipped).toEqual([0, 1, 2, 3, 4].map(labelOf));
    expect(progress).toEqual([1, 2, 3, 4, 5].map((d) => [d, 5]));
  });

  it('the same picks give the same series', async () => {
    const a = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub().fetch, config, picked: RELEASES });
    const b = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub().fetch, config, picked: [...RELEASES].reverse() });
    expect(b.snapshots.map((s) => s.svg)).toEqual(a.snapshots.map((s) => s.svg));
  });
});

describe('warm start pieces (M3, SYSTEM §4-7, OPEN YT-5)', () => {
  it('on an equal score the neighbour’s stations are chosen first', () => {
    const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts'];
    const graph = { meta: { owner: 'o', name: 'r', ref: 'main', treeSha: 't' }, files: files.map((id) => ({ id, loc: 10 })), edges: [], packages: [], removed: { files: 0, edges: 0 }, isolated: [] } as CleanGraph;
    const clustered: ClusteredGraph = {
      lines: [{ id: 'L01', index: 0, name: 'x', nameExtra: 0, modules: ['.'], files, city: 'C1' }],
      cities: [{ id: 'C1', name: 'r', lines: ['L01'], files }],
      fileLine: Object.fromEntries(files.map((f) => [f, 'L01'])),
      moduleLine: { '.': 'L01' },
    };
    const scored = { scores: Object.fromEntries(files.map((f) => [f, { station: 0.5 }])) } as unknown as ScoredGraph;
    const cfg = { maxStations: 2, minStationsPerLine: 1, pinned: [], excluded: [], maxTransferPairs: 0 };
    expect(selectStations(graph, clustered, scored, cfg).selected).toEqual(['a.ts', 'b.ts']);
    expect(selectStations(graph, clustered, scored, cfg, new Set(['c.ts', 'd.ts'])).selected).toEqual(['c.ts', 'd.ts']);
    // A higher score still wins over the preference.
    const uneven = { scores: { ...scored.scores, 'a.ts': { station: 0.9 } } } as unknown as ScoredGraph;
    expect(selectStations(graph, clustered, uneven, cfg, new Set(['c.ts', 'd.ts'])).selected).toEqual(['a.ts', 'c.ts']);
  });

  it('cities follow the latest snapshot; a module it did not have follows its plan or starts a new city', () => {
    const mod = (id: string, files: string[]) => ({ id, name: id, files, loc: files.length });
    const mg = {
      modules: [mod('core', ['core/a.ts', 'core/b.ts']), mod('web', ['web/x.ts', 'web/y.ts']), mod('webext', ['webext/z.ts']), mod('old', ['old/q.ts', 'old/r.ts'])],
      edges: [],
      fileModule: {},
      strategy: 'test',
    } as ModuleGraph;
    // This snapshot's own plan put core and web together and webext and old apart.
    const plans = [
      { name: 'core', modules: ['core', 'web'], files: 4 },
      { name: 'ext', modules: ['webext'], files: 1 },
      { name: 'old', modules: ['old'], files: 2 },
    ];
    const latest = [
      { id: 'C1', name: 'web', files: ['web/x.ts', 'web/y.ts', 'web/new.ts'] },
      { id: 'C2', name: 'core', files: ['core/a.ts'] },
    ];
    expect(followCities(plans, mg, latest, 6)).toEqual([
      { name: 'web', modules: ['web'], files: 2 },
      { name: 'core', modules: ['core'], files: 2 },
      { name: 'ext', modules: ['webext'], files: 1 },
      { name: 'old', modules: ['old'], files: 2 },
    ]);
    // Over the cap the last cities join the largest one.
    expect(followCities(plans, mg, latest, 2).map((p) => p.modules)).toEqual([['old', 'web', 'webext'], ['core']]);
    expect(followCities(plans, mg, [], 6)).toBe(plans);
  });
});
