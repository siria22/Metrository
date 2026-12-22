// M6 growth (SYSTEM §2 M6, §4-7): picks the snapshots, collects and analyses each, and lays them out from the
// latest snapshot back to the oldest, each starting from its newer neighbour (OPEN YT-1, YT-5).
// Imports M1 and M2 (only M6 and M8 may join them) and M3; never M7, M8 or M10 (SYSTEM §3-2).
import type { MetroConfig } from '../ir/config';
import type { MetroLayout, RawGraph } from '../ir/types';
import { cmp, normalizePath } from '../ir/util';
import { buildRawGraph } from '../lang/build';
import { createEngine } from '../pipeline/engine';
import type { MetroResult } from '../pipeline/generate';
import { SelectionError } from '../pipeline/select';
import { warmStartFrom } from '../pipeline/warm';
import {
  CollectError,
  fetchCommitAt,
  fetchReleases,
  fetchRepoInfo,
  fetchSnapshotSources,
  fetchTags,
  parseRepoInput,
  seedBlobCache,
  type BlobCache,
  type CollectedSources,
  type CollectOptions,
  type HistoryOptions,
  type ReleaseInfo,
  type RepoRef,
  type TagInfo,
} from '../source/github';

/** Most snapshots a series holds `[추정]` (OPEN YT-1, D7). */
export const SNAPSHOT_CAP = 12;

/** Release tags by release date, tags by version order, or the last commit of each month. */
export type GrowthMode = 'releases' | 'tags' | 'monthly';

export interface SnapshotPoint {
  /** Tag name, or `YYYY-MM` for a monthly snapshot. */
  label: string;
  commit: string;
  date?: string;
}

export interface Snapshot extends SnapshotPoint {
  graph: RawGraph;
  layout: MetroLayout;
  /** The map drawn from `layout`, for the slider. */
  svg: string;
}

export interface GrowthStop {
  code: 'rate-limit' | 'network';
  /** For `rate-limit`: when the limit resets (epoch ms), null when GitHub did not say. */
  resetAt: number | null;
}

export interface GrowthSeries {
  /** Null only when the series stopped before the snapshots were picked. */
  mode: GrowthMode | null;
  /** Oldest first. The slider has one cell per snapshot. */
  snapshots: Snapshot[];
  /** Points there were before the cap thinned them (tags or releases, or calendar months). */
  available: number;
  /** Picked points left out because that commit had nothing to draw (no source file, or no station). */
  skipped: string[];
  /** Set when a limit or network error stopped the series; `snapshots` holds what was made before it. */
  stoppedBy?: GrowthStop;
}

// ---- picking the snapshots ----

const VERSION = /(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function compareIdentifiers(a: string, b: string): number {
  const x = a.split('.');
  const y = b.split('.');
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const nx = /^\d+$/.test(x[i]);
    const ny = /^\d+$/.test(y[i]);
    const d = nx && ny ? Number(x[i]) - Number(y[i]) : nx ? -1 : ny ? 1 : cmp(x[i], y[i]);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

/**
 * Orders tag names as versions (semver where they are semver): the version at the end of the name compares
 * number by number, a pre-release (`-beta.1`) comes before its release, and names without a version come last.
 * Ties fall back to the name, so the order is total.
 */
export function compareVersions(a: string, b: string): number {
  const ma = VERSION.exec(a);
  const mb = VERSION.exec(b);
  if (!ma || !mb) return (ma ? -1 : mb ? 1 : 0) || cmp(a, b);
  const core = compareIdentifiers(ma[1], mb[1]);
  if (core !== 0) return core;
  if (ma[2] === undefined || mb[2] === undefined) return (ma[2] === undefined ? 1 : 0) - (mb[2] === undefined ? 1 : 0) || cmp(a, b);
  return compareIdentifiers(ma[2], mb[2]) || cmp(a, b);
}

/** At most `cap` items spread evenly, first and last always in (SYSTEM §4-7). */
export function samplePoints<T>(items: readonly T[], cap = SNAPSHOT_CAP): T[] {
  if (items.length <= cap) return [...items];
  if (cap <= 1) return items.length ? [items[items.length - 1]] : [];
  return Array.from({ length: cap }, (_, i) => items[Math.round((i * (items.length - 1)) / (cap - 1))]);
}

/**
 * Snapshot points from releases and tags, oldest first. Releases (not drafts) whose tag is in the tag list
 * order by release date; the tag list gives their commit. Without such a release, tags order as versions.
 * Null when there is no tag.
 */
export function tagPoints(releases: readonly ReleaseInfo[], tags: readonly TagInfo[]): { mode: GrowthMode; points: SnapshotPoint[] } | null {
  const commitOf = new Map(tags.map((t) => [t.name, t.commit]));
  const dated = releases.filter((r) => !r.draft && r.date && commitOf.has(r.tag));
  if (dated.length) {
    const points = [...dated]
      .sort((a, b) => cmp(a.date!, b.date!) || compareVersions(a.tag, b.tag))
      .map((r) => ({ label: r.tag, commit: commitOf.get(r.tag)!, date: r.date! }));
    return { mode: 'releases', points };
  }
  if (tags.length === 0) return null;
  return { mode: 'tags', points: [...tags].sort((a, b) => compareVersions(a.name, b.name)).map((t) => ({ label: t.name, commit: t.commit })) };
}

/** Calendar months from `from` to `to` (ISO times), as `YYYY-MM`, oldest first. */
export function monthsBetween(from: string, to: string): string[] {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const out: string[] = [];
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  while (y < end.getUTCFullYear() || (y === end.getUTCFullYear() && m <= end.getUTCMonth())) {
    out.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m++;
    if (m === 12) {
      m = 0;
      y++;
    }
  }
  return out;
}

/** First instant of the month after `YYYY-MM`, as an ISO time (the exclusive end of that month). */
function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1)).toISOString().replace('.000Z', 'Z');
}

export interface PickedPoints {
  mode: GrowthMode;
  points: SnapshotPoint[];
  available: number;
}

/**
 * Picks the snapshots: releases and tags first (two calls), else the last commit of each month (one call for the
 * repository, one per picked month). More points than the cap are thinned evenly, first and last kept.
 */
export async function pickSnapshots(ref: RepoRef, opts: HistoryOptions & { cap?: number; branch?: string } = {}): Promise<PickedPoints> {
  const cap = opts.cap ?? SNAPSHOT_CAP;
  const releases = await fetchReleases(ref, opts);
  const tags = await fetchTags(ref, opts);
  const fromTags = tagPoints(releases, tags);
  if (fromTags) return { mode: fromTags.mode, points: samplePoints(fromTags.points, cap), available: fromTags.points.length };

  const info = await fetchRepoInfo(ref, opts);
  const branch = opts.branch ?? ref.ref ?? info.defaultBranch;
  const newest = await fetchCommitAt(ref, branch, undefined, opts);
  if (!newest) return { mode: 'monthly', points: [], available: 0 };
  const months = monthsBetween(info.createdAt && info.createdAt < newest.date ? info.createdAt : newest.date, newest.date);
  const picked = samplePoints(months, cap);
  const points: SnapshotPoint[] = [];
  const seen = new Set<string>();
  for (const month of picked) {
    const c = month === months[months.length - 1] ? newest : await fetchCommitAt(ref, branch, monthEnd(month), opts);
    // A month without a commit resolves to an earlier one; each commit is one snapshot.
    if (!c || seen.has(c.sha)) continue;
    seen.add(c.sha);
    points.push({ label: c.date.slice(0, 7), commit: c.sha, date: c.date });
  }
  return { mode: 'monthly', points, available: months.length };
}

// ---- laying the snapshots out ----

/** Pinned and excluded files of the main map that a snapshot does not have are dropped for that snapshot. */
function configFor(config: MetroConfig, graph: RawGraph): MetroConfig {
  const have = new Set(graph.files.map((f) => normalizePath(f.id)));
  const keep = (list: string[]) => list.filter((p) => have.has(normalizePath(p.trim())));
  return { ...config, selection: { ...config.selection, pinned: keep(config.selection.pinned), excluded: keep(config.selection.excluded) } };
}

/**
 * Lays snapshots out newest first: the latest exactly like the main map drawn with `config`, each earlier one
 * warm-started from its newer neighbour, with the latest snapshot's cities (SYSTEM §4-7). Call it with the graphs
 * from newest to oldest; it returns null for a graph with nothing to draw. With `warm` off every snapshot is
 * drawn on its own (the measurement's 「따로」 side).
 */
export function createSeriesLayout(config: MetroConfig, warm = true): (graph: RawGraph) => MetroResult | null {
  const engine = createEngine();
  let latest: MetroResult | null = null;
  let neighbour: MetroResult | null = null;
  return (graph) => {
    if (graph.files.length === 0) return null;
    const start = warm && latest && neighbour ? warmStartFrom(neighbour, latest) : undefined;
    let cfg = configFor(config, graph);
    let res: MetroResult;
    try {
      res = engine.run(graph, cfg, start);
    } catch (e) {
      // A tree check that does not fit this snapshot is dropped rather than losing the snapshot.
      if (!(e instanceof SelectionError)) throw e;
      cfg = { ...cfg, selection: { ...cfg.selection, pinned: [], excluded: [] } };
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
    if (res) out.push({ ...item, layout: res.layout, svg: res.svg });
  }
  return out.reverse();
}

// ---- the whole series ----

export interface GrowthOptions extends CollectOptions {
  /**
   * The config the main map was drawn with (presets, compression already applied, tree checks). Snapshots are
   * drawn with it and are not compressed again, so the latest snapshot draws like the main map.
   */
  config: MetroConfig;
  cap?: number;
  /** The main collection: its bodies seed the blob cache and its branch is the one the monthly snapshots follow. */
  main?: CollectedSources;
  /** Called after each snapshot is laid out (newest first): how many are done of how many picked. */
  onSnapshot?: (done: number, total: number) => void;
}

function stopOf(e: unknown): GrowthStop | null {
  if (e instanceof CollectError && (e.code === 'rate-limit' || e.code === 'network')) return { code: e.code, resetAt: e.resetAt };
  return null;
}

/**
 * Builds the growth series for one repository. Bodies are fetched only for blob shas not seen before. A limit or
 * network error stops the series and keeps the snapshots made so far (the newest ones), with `stoppedBy`.
 */
export async function buildGrowthSeries(input: string | RepoRef, opts: GrowthOptions): Promise<GrowthSeries> {
  const ref = typeof input === 'string' ? parseRepoInput(input) : input;
  if (!ref) throw new CollectError('bad-input', String(input));
  const cache: BlobCache = new Map();
  if (opts.main) seedBlobCache(cache, opts.main);

  let picked: PickedPoints;
  try {
    picked = await pickSnapshots(ref, { fetch: opts.fetch, token: opts.token, cap: opts.cap, branch: opts.main?.tree.branch });
  } catch (e) {
    const stop = stopOf(e);
    if (stop) return { mode: null, snapshots: [], available: 0, skipped: [], stoppedBy: stop };
    throw e;
  }

  const config: MetroConfig = { ...opts.config, compression: { ...opts.config.compression, auto: false } };
  const step = createSeriesLayout(config);
  const made: Snapshot[] = [];
  const skipped: string[] = [];
  let stoppedBy: GrowthStop | undefined;
  const newestFirst = [...picked.points].reverse();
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
      if (e instanceof CollectError && (e.code === 'no-source' || e.code === 'empty')) {
        skipped.push(point.label);
        continue;
      }
      throw e;
    }
    const res = step(graph);
    if (res) made.push({ ...point, graph, layout: res.layout, svg: res.svg });
    else skipped.push(point.label);
    opts.onSnapshot?.(made.length + skipped.length, newestFirst.length);
  }
  const series: GrowthSeries = { mode: picked.mode, snapshots: made.reverse(), available: picked.available, skipped: skipped.reverse() };
  if (stoppedBy) series.stoppedBy = stoppedBy;
  return series;
}
