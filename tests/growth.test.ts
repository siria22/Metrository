// M6 growth against the growth fixture's fake GitHub (SYSTEM §2 M6, §4-7, PRD AC5-1). No real GitHub.
import { describe, expect, it } from 'vitest';
import { buildGrowthSeries, compareVersions, monthsBetween, pickSnapshots, samplePoints, SNAPSHOT_CAP, tagPoints } from '../src/growth';
import { withConfig } from '../src/ir/config';
import type { CleanGraph, ClusteredGraph, ModuleGraph, ScoredGraph } from '../src/ir/types';
import { buildRawGraph } from '../src/lang/build';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { selectStations } from '../src/pipeline/select';
import { followCities } from '../src/pipeline/warm';
import { fetchSnapshotSources, fetchSources, seedBlobCache, type BlobCache } from '../src/source/github';
import {
  blobSha,
  distinctBlobs,
  FAKE_RESET,
  GROWTH_API,
  GROWTH_RAW,
  GROWTH_REPO,
  GROWTH_VERSIONS,
  growthGitHub,
  sourcePaths,
} from './fixtures/growth';

const REF = { owner: 'growth-owner', repo: 'growth-fixture' };
/** Obviously fake; never a real credential. */
const TOKEN = 'github_pat_FAKE_GROWTH_TOKEN_0000_not_real';
const config = withConfig({});
const raws = (calls: string[]) => calls.filter((u) => u.startsWith(GROWTH_RAW));
const apis = (calls: string[]) => calls.filter((u) => u.startsWith(GROWTH_API));

describe('snapshot points (SYSTEM §4-7, OPEN YT-1)', () => {
  it('orders tag names as versions, pre-releases before their release, names without a version last', () => {
    const names = ['nightly', 'v1.10.0', 'v1.2.0', 'v1.2.0-beta.10', 'v1.2.0-beta.2', 'v0.9', 'create-app@2.0.0', 'v2.0.0-rc.1'];
    expect([...names].sort(compareVersions)).toEqual(['v0.9', 'v1.2.0-beta.2', 'v1.2.0-beta.10', 'v1.2.0', 'v1.10.0', 'v2.0.0-rc.1', 'create-app@2.0.0', 'nightly']);
  });

  it('thins to the cap evenly with the first and last kept', () => {
    const items = Array.from({ length: 15 }, (_, i) => i);
    const picked = samplePoints(items, 12);
    expect(picked).toHaveLength(12);
    expect(picked[0]).toBe(0);
    expect(picked[11]).toBe(14);
    for (let i = 1; i < picked.length; i++) expect(picked[i]).toBeGreaterThan(picked[i - 1]);
    expect(samplePoints(items.slice(0, 5), 12)).toEqual([0, 1, 2, 3, 4]);
    expect(SNAPSHOT_CAP).toBe(12);
  });

  it('takes releases by date with the commit from the tag list, else tags by version, else nothing', () => {
    const tags = [
      { name: 'v2.0.0', commit: 'c2' },
      { name: 'v1.0.0', commit: 'c1' },
      { name: 'v1.5.0', commit: 'c15' },
    ];
    const releases = [
      { tag: 'v2.0.0', date: '2026-03-01T00:00:00Z', draft: false },
      { tag: 'v1.5.0', date: '2026-01-01T00:00:00Z', draft: false },
      { tag: 'v3.0.0', date: '2026-04-01T00:00:00Z', draft: true },
      { tag: 'v9.0.0', date: '2026-05-01T00:00:00Z', draft: false },
    ];
    expect(tagPoints(releases, tags)).toEqual({
      mode: 'releases',
      points: [
        { label: 'v1.5.0', commit: 'c15', date: '2026-01-01T00:00:00Z' },
        { label: 'v2.0.0', commit: 'c2', date: '2026-03-01T00:00:00Z' },
      ],
    });
    expect(tagPoints([], tags)).toEqual({
      mode: 'tags',
      points: [
        { label: 'v1.0.0', commit: 'c1' },
        { label: 'v1.5.0', commit: 'c15' },
        { label: 'v2.0.0', commit: 'c2' },
      ],
    });
    expect(tagPoints(releases, [])).toBeNull();
  });

  it('lists calendar months', () => {
    expect(monthsBetween('2025-11-20T00:00:00Z', '2026-02-01T00:00:00Z')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('picks monthly snapshots from the last commit of each month when there is no tag', async () => {
    const gh = growthGitHub({ releases: false, tags: false });
    const picked = await pickSnapshots(REF, { fetch: gh.fetch });
    expect(picked.mode).toBe('monthly');
    expect(picked.points.map((p) => p.label)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);
    expect(picked.points.map((p) => p.commit)).toEqual(GROWTH_VERSIONS.map((v) => v.commit));
    // releases, tags, repository, newest commit, then one commit per earlier month.
    expect(apis(gh.calls)).toHaveLength(4 + 4);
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
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, token: TOKEN, config });
    expect(gh.calls[6]).toContain('/git/blobs/'); // the seventh API call, the first one over the limit
    expect(series.stoppedBy).toEqual({ code: 'rate-limit', resetAt: FAKE_RESET * 1000 });
  });
});

describe('growth series (PRD AC5-1, SYSTEM §4-7)', () => {
  it('one snapshot per release, oldest first, each drawn from that release’s files', async () => {
    const gh = growthGitHub();
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config });
    expect(series.mode).toBe('releases');
    expect(series.stoppedBy).toBeUndefined();
    expect(series.skipped).toEqual([]);
    expect(series.available).toBe(GROWTH_VERSIONS.length);
    expect(series.snapshots.map((s) => s.label)).toEqual(GROWTH_VERSIONS.map((v) => v.tag));
    expect(series.snapshots.map((s) => s.date)).toEqual(GROWTH_VERSIONS.map((v) => v.published));
    series.snapshots.forEach((s, i) => {
      expect(s.commit).toBe(GROWTH_VERSIONS[i].commit);
      expect(s.graph.files.map((f) => f.id)).toEqual(sourcePaths(GROWTH_VERSIONS[i]));
      expect(Object.keys(s.layout.positions).length).toBeGreaterThan(0);
      expect(s.svg.startsWith('<svg')).toBe(true);
    });
    // releases + tags + one tree per snapshot.
    expect(apis(gh.calls)).toHaveLength(2 + GROWTH_VERSIONS.length);
  });

  it('the latest snapshot draws exactly like the main map of that release, compressed or not', async () => {
    const latest = GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1];
    const gh = growthGitHub();
    const main = await fetchSources(GROWTH_REPO, { fetch: gh.fetch });
    expect(main.input.sources.map((s) => s.path)).toEqual(sourcePaths(latest));
    const raw = buildRawGraph(main.input);
    // Forced compression and a tree check, so the drawn config differs from the asked one.
    const asked = withConfig({ compression: { auto: true, threshold: 0 } });
    const drawn = drawMap(createEngine(), raw, asked, { include: [], exclude: ['src/devtools'] });
    expect(drawn.compression.applied).toBe(true);
    expect(drawn.config.selection.excluded.length).toBeGreaterThan(0);
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config: drawn.config, main });
    // Only the head's ref line differs: the snapshot names its commit (short sha), the main map its branch (S23, PRD R12).
    const noRef = (svg: string) => svg.replace(/<text class="hd-branch"[^>]*>[^<]*<\/text>/, '');
    expect(noRef(series.snapshots[series.snapshots.length - 1].svg)).toBe(noRef(drawn.result.svg));
    // The older snapshots had no devtools folder; they draw without the exclusion instead of failing.
    expect(series.snapshots).toHaveLength(GROWTH_VERSIONS.length);
  });

  it('more releases than the cap: the slider holds the cap, first and last release in', async () => {
    const gh = growthGitHub({ extraReleases: 10 });
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config });
    expect(series.available).toBe(15);
    expect(series.snapshots).toHaveLength(SNAPSHOT_CAP);
    expect(series.snapshots[0].label).toBe('v0.1.0');
    expect(series.snapshots[SNAPSHOT_CAP - 1].label).toBe('v1.0.10');
    expect(new Set(series.snapshots.map((s) => s.label)).size).toBe(SNAPSHOT_CAP);
  });

  it('without releases orders tags as versions; without tags falls back to months', async () => {
    const byTags = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ releases: false }).fetch, config });
    expect(byTags.mode).toBe('tags');
    expect(byTags.snapshots.map((s) => s.label)).toEqual(GROWTH_VERSIONS.map((v) => v.tag));
    const monthly = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ releases: false, tags: false }).fetch, config });
    expect(monthly.mode).toBe('monthly');
    expect(monthly.snapshots.map((s) => s.graph.files.length)).toEqual(GROWTH_VERSIONS.map((v) => sourcePaths(v).length));
  });

  it('a rate limit keeps the snapshots made so far (the newest) and says when to retry', async () => {
    // releases, tags, then trees of v1.0.0 and v0.4.0; the next API call is refused.
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ limitAfter: 4 }).fetch, config });
    expect(series.snapshots.map((s) => s.label)).toEqual(['v0.4.0', 'v1.0.0']);
    expect(series.stoppedBy).toEqual({ code: 'rate-limit', resetAt: FAKE_RESET * 1000 });

    const none = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub({ limitAfter: 0 }).fetch, config });
    expect(none).toEqual({ mode: null, snapshots: [], available: 0, skipped: [], stoppedBy: { code: 'rate-limit', resetAt: FAKE_RESET * 1000 } });
  });

  it('a snapshot with nothing to draw is skipped and the series goes on', async () => {
    // A size cap of one byte leaves no source file to download at any commit.
    const gh = growthGitHub();
    await expect(fetchSnapshotSources(REF, GROWTH_VERSIONS[0].commit, new Map(), { fetch: gh.fetch, maxFileBytes: 1 })).rejects.toMatchObject({ code: 'no-source' });
    const series = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config, maxFileBytes: 1 });
    expect(series.stoppedBy).toBeUndefined();
    expect(series.snapshots).toEqual([]);
    expect(series.skipped).toEqual(GROWTH_VERSIONS.map((v) => v.tag));
  });

  it('the same history gives the same series', async () => {
    const a = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub().fetch, config });
    const b = await buildGrowthSeries(GROWTH_REPO, { fetch: growthGitHub().fetch, config });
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
