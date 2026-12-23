// M6 growth (SYSTEM §2 M6, §4-7 v3): the commits the user picked (PickedCommits, 2 to 12) are the snapshots, in
// commit date order. Each is collected and analysed, drawn with automatic compression of its own (the M3 `drawMap`
// rule), and laid out from the latest snapshot back to the oldest, each starting from its newer neighbour (OPEN YT-5).
// No tags, releases or monthly commits are read. Imports M1 and M2 (only M6 and M8 may join them) and M3; never M7,
// M8 or M10 (SYSTEM §3-2).
import type { MetroConfig, RenderConfig } from '../ir/config';
import type { MetroLayout, RawGraph, ReductionReport } from '../ir/types';
import { normalizePath } from '../ir/util';
import { buildRawGraph } from '../lang/build';
import { createEngine, type Engine } from '../pipeline/engine';
import type { MetroResult } from '../pipeline/generate';
import { representationMetrics } from '../pipeline/metrics';
import { applyPreset, compressPreset, presetOf } from '../pipeline/preset';
import { SelectionError } from '../pipeline/select';
import { warmStartFrom } from '../pipeline/warm';
import {
  CollectError,
  fetchSnapshotSources,
  parseRepoInput,
  seedBlobCache,
  type BlobCache,
  type CollectedSources,
  type CollectOptions,
  type CommitItem,
  type RepoRef,
} from '../source/github';

/** Most commits a series takes (PRD R25; OPEN YT-1, D7). */
export const SNAPSHOT_CAP = 12;
/** Fewest commits a series takes: below it 「시점 노선도 만들기」 is locked (PRD R25, AC5-1). */
export const SNAPSHOT_MIN = 2;

/** One picked commit: a row of the commit list (SYSTEM §1 PickedCommits, CommitItem). */
export type PickedCommit = Pick<CommitItem, 'sha' | 'date' | 'message'>;

export interface SnapshotPoint {
  /** Snapshot name: commit date `YYYY-MM-DD` and the 7-character short sha (OPEN YT-22, COPY §4). */
  label: string;
  commit: string;
  /** Commit date as GitHub gave it (ISO time). */
  date: string;
  /** First line of the commit message: the first line of the snapshot info (ia.json SC4.3). */
  message: string;
}

export interface Snapshot extends SnapshotPoint {
  graph: RawGraph;
  layout: MetroLayout;
  /** The map drawn from `layout` with the English image copy (the engine's string), for the slider. */
  svg: string;
  /**
   * What the render stage read besides the layout (diff DF19): the head's counts and the render settings. With them
   * the screen draws the snapshot again in another screen language (`snapshotSvg`) without rebuilding the series.
   */
  report: ReductionReport;
  render: RenderConfig;
}

export interface GrowthStop {
  code: 'rate-limit' | 'network';
  /** For `rate-limit`: when the limit resets (epoch ms), null when GitHub did not say. */
  resetAt: number | null;
}

export interface GrowthSeries {
  /** Oldest first. The slider has one cell per snapshot. */
  snapshots: Snapshot[];
  /** Commits picked (repeats counted once): what the series has with nothing skipped and nothing stopped. */
  picked: number;
  /** Labels of picked commits left out because that commit had nothing to draw (no source file, or no station). */
  skipped: string[];
  /** Set when a limit or network error stopped the series; `snapshots` holds what was made before it. */
  stoppedBy?: GrowthStop;
}

// ---- the picked commits ----

/** `2024-03-02 a1b2c3d`: commit date and short sha (OPEN YT-22). */
export const snapshotLabel = (date: string, sha: string): string => `${date.slice(0, 10)} ${sha.slice(0, 7)}`;

const timeOf = (date: string): number => {
  const t = Date.parse(date);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

/**
 * The snapshots of the picked commits, oldest first by commit date (SYSTEM §1 PickedCommits). A commit picked twice
 * counts once; commits with the same date keep the order given, so pass them oldest first. Throws RangeError for
 * fewer than 2 or more than 12 commits: the screen never asks for those.
 */
export function snapshotPoints(picked: readonly PickedCommit[]): SnapshotPoint[] {
  const seen = new Set<string>();
  const unique = picked.filter((c) => !seen.has(c.sha) && (seen.add(c.sha), true));
  if (unique.length < SNAPSHOT_MIN || unique.length > SNAPSHOT_CAP) {
    throw new RangeError(`a growth series takes ${SNAPSHOT_MIN} to ${SNAPSHOT_CAP} commits, got ${unique.length}`);
  }
  return unique
    .map((c, i) => ({ c, i }))
    .sort((a, b) => timeOf(a.c.date) - timeOf(b.c.date) || a.i - b.i)
    .map(({ c }) => ({ label: snapshotLabel(c.date, c.sha), commit: c.sha, date: c.date, message: c.message }));
}

// ---- laying the snapshots out ----

/** Pinned and excluded files of the main map that a snapshot does not have are dropped for that snapshot. */
function configFor(config: MetroConfig, graph: RawGraph): MetroConfig {
  const have = new Set(graph.files.map((f) => normalizePath(f.id)));
  const keep = (list: string[]) => list.filter((p) => have.has(normalizePath(p.trim())));
  return { ...config, selection: { ...config.selection, pinned: keep(config.selection.pinned), excluded: keep(config.selection.excluded) } };
}

const withoutChecks = (cfg: MetroConfig): MetroConfig => ({ ...cfg, selection: { ...cfg.selection, pinned: [], excluded: [] } });

/** Stations of the network `cfg` plans for `graph`, or null when its tree checks do not fit the station cap. */
function plannedStations(engine: Engine, graph: RawGraph, cfg: MetroConfig): { stations: number; ncs: number } | null {
  try {
    const net = engine.plan(graph, cfg).network;
    return { stations: net.stations.length, ncs: net.stations.length ? representationMetrics(net).ncs : 0 };
  } catch (e) {
    if (e instanceof SelectionError) return null;
    throw e;
  }
}

/**
 * The `drawMap` compression rule for one snapshot (SYSTEM §4-4, §4-7 v3): the snapshot is planned with the asked
 * values, and when its NCS is above the threshold all three values are cut to the ratio. A cut that leaves no station,
 * or tree checks that no longer fit, keeps the asked values. Tree checks that do not fit at all are dropped first.
 */
function compressedFor(engine: Engine, graph: RawGraph, config: MetroConfig): MetroConfig {
  let asked = applyPreset(config, presetOf(config));
  let plan = plannedStations(engine, graph, asked);
  if (!plan) {
    asked = withoutChecks(asked);
    plan = plannedStations(engine, graph, asked);
  }
  if (!plan || plan.stations === 0 || plan.ncs <= config.compression.threshold) return asked;
  const cut = applyPreset(asked, compressPreset(presetOf(asked), config.compression.ratio));
  const after = plannedStations(engine, graph, cut);
  return after && after.stations > 0 ? cut : asked;
}

/**
 * Lays snapshots out newest first: the latest drawn on its own, each earlier one warm-started from its newer
 * neighbour, with the latest snapshot's cities (SYSTEM §4-7). Call it with the graphs from newest to oldest; it
 * returns null for a graph with nothing to draw. With `warm` off every snapshot is drawn on its own (the
 * measurement's 「따로」 side). With `compress` on each snapshot is compressed by the `drawMap` rule on its own
 * (v3); off, every snapshot keeps the values of `config` (v2 and the AC5-2 measurement).
 */
export function createSeriesLayout(config: MetroConfig, warm = true, compress = false): (graph: RawGraph) => MetroResult | null {
  // Snapshots keep their own image size: no map image frame (diff DF9 is the main map's).
  const engine = createEngine({ frames: false });
  let latest: MetroResult | null = null;
  let neighbour: MetroResult | null = null;
  return (graph) => {
    if (graph.files.length === 0) return null;
    const start = warm && latest && neighbour ? warmStartFrom(neighbour, latest) : undefined;
    let cfg = configFor(config, graph);
    if (compress) cfg = compressedFor(engine, graph, cfg);
    let res: MetroResult;
    try {
      res = engine.run(graph, cfg, start);
    } catch (e) {
      // A tree check that does not fit this snapshot is dropped rather than losing the snapshot.
      if (!(e instanceof SelectionError)) throw e;
      cfg = withoutChecks(cfg);
      res = engine.run(graph, cfg, start);
    }
    if (res.network.stations.length === 0) return null;
    latest ??= res;
    neighbour = res;
    return res;
  };
}

/** Lays out snapshots given oldest first, returns them oldest first (no collection). */
export function layoutSeries(items: readonly (SnapshotPoint & { graph: RawGraph })[], config: MetroConfig, warm = true): Snapshot[] {
  const step = createSeriesLayout(config, warm);
  const out: Snapshot[] = [];
  for (const item of [...items].reverse()) {
    const res = step(item.graph);
    if (res) out.push({ ...item, layout: res.layout, svg: res.svg, report: res.reduced.report, render: config.render });
  }
  return out.reverse();
}

// ---- the whole series ----

export interface GrowthOptions extends CollectOptions {
  /** The commits picked in SC4 (2 to 12). Commits with the same date keep this order, so pass them oldest first. */
  picked: readonly PickedCommit[];
  /**
   * The config the main map asked for: preset values before automatic compression, tree checks. Each snapshot is
   * compressed from it on its own, so the latest snapshot of the main map's commit draws like the main map.
   */
  config: MetroConfig;
  /** The main collection: its bodies seed the blob cache. */
  main?: CollectedSources;
  /**
   * Bodies by blob sha. The screen keeps one per map and passes it again on 다시 시도, so a retry downloads only the
   * bodies it has not seen (SYSTEM §4-7 v3). Without it the series starts an empty one.
   */
  cache?: BlobCache;
  /** Called after each snapshot is laid out or skipped (newest first): how many are done of how many picked. */
  onSnapshot?: (done: number, total: number) => void;
}

function stopOf(e: unknown): GrowthStop | null {
  if (e instanceof CollectError && (e.code === 'rate-limit' || e.code === 'network')) return { code: e.code, resetAt: e.resetAt };
  return null;
}

/**
 * Builds the growth series of the picked commits: one tree call per snapshot, and bodies only for blob shas the cache
 * does not hold. A limit or network error stops the series and keeps the snapshots made so far (the newest ones),
 * with `stoppedBy`.
 */
export async function buildGrowthSeries(input: string | RepoRef, opts: GrowthOptions): Promise<GrowthSeries> {
  const ref = typeof input === 'string' ? parseRepoInput(input) : input;
  if (!ref) throw new CollectError('bad-input', String(input));
  const points = snapshotPoints(opts.picked);
  const cache: BlobCache = opts.cache ?? new Map();
  if (opts.main) seedBlobCache(cache, opts.main);

  const step = createSeriesLayout(opts.config, true, true);
  const made: Snapshot[] = [];
  const skipped: string[] = [];
  let stoppedBy: GrowthStop | undefined;
  const newestFirst = [...points].reverse();
  for (const point of newestFirst) {
    let graph: RawGraph;
    try {
      graph = buildRawGraph((await fetchSnapshotSources(ref, point.commit, cache, opts)).input);
    } catch (e) {
      const stop = stopOf(e);
      if (stop) {
        stoppedBy = stop;
        break;
      }
      if (!(e instanceof CollectError && (e.code === 'no-source' || e.code === 'empty'))) throw e;
      skipped.push(point.label);
      opts.onSnapshot?.(made.length + skipped.length, newestFirst.length);
      continue;
    }
    const res = step(graph);
    if (res) made.push({ ...point, graph, layout: res.layout, svg: res.svg, report: res.reduced.report, render: opts.config.render });
    else skipped.push(point.label);
    opts.onSnapshot?.(made.length + skipped.length, newestFirst.length);
  }
  const series: GrowthSeries = { snapshots: made.reverse(), picked: points.length, skipped: skipped.reverse() };
  if (stoppedBy) series.stoppedBy = stoppedBy;
  return series;
}
