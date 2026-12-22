// Screen state (SYSTEM §2 M8, §4-9). `AppState` is the one truth of the screen: events call the actions in
// actions.ts, the actions replace the state with the pure transitions below, and view.ts draws the DOM from it.
// The token lives only in `AppState.token`: never in the address, storage, cookies, exported files or logs (R4).
// Later steps (S15 controls, S16 growth, S17 dialog, S18 language and guide) add their fields here.
import type { Locale } from '../design/copy';
import { identityResult, type IdentityResult } from '../identity';
import { withConfig, type MetroConfig } from '../ir/config';
import type { LastCommit } from '../ir/types';
import { EmptyMapError, type MapDraw } from '../pipeline/draw';
import type { ArtInput, ArtOptions } from '../render/poster';
import { CollectError, parseRepoInput, type CollectErrorCode, type CollectProgress } from '../source/github';
import type { Collection } from './collect';
import type { ControlsState } from './controls';
import { SNAPSHOT_CAP, type GrowthMode, type GrowthSeries, type Snapshot } from '../growth';

/** SC1 first screen or SC2 map screen. The download dialog (SC5) opens over SC2. */
export type Screen = 'first' | 'map';

/** The four build steps of SC1: repository info, file list, source files, drawing. */
export type Step = 1 | 2 | 3 | 4;

export interface Progress {
  step: Step;
  /** Source files fetched so far and in all; both 0 before step 3. */
  done: number;
  total: number;
}

/** Why a build failed. `repo` is what the user asked for, as `owner/repo` when it parses. */
export interface Failure {
  code: CollectErrorCode | 'all-excluded' | 'unknown';
  repo: string;
}

/** A map on screen: the repository, its collection and the drawn map. */
export interface MapView {
  owner: string;
  name: string;
  isPrivate: boolean;
  collection: Collection;
  draw: MapDraw;
  /** What the Identity card shows: type, nearest type and similarity, city, scale, complexity (SYSTEM §1 IdentityResult). */
  identity: IdentityResult;
}

export type PngState = 'idle' | 'busy' | 'error';

/** The download dialog. `lastCommit` is undefined while the date is being asked for. */
export interface DialogState {
  poster: boolean;
  lastCommit: LastCommit | undefined;
  png: PngState;
  /** Map theme and map-only aspect of the image, taken from the map controls when the dialog opens (S17). */
  theme: ArtOptions['theme'];
  aspect: ArtOptions['aspect'];
  /** Result of the last 「링크 복사」 press (S17). */
  copy: CopyState;
}

export interface AppState extends GrowthSlice {
  locale: Locale;
  screen: Screen;
  /** Text of the repository field, shared by SC1 and the SC2 top bar. */
  repoInput: string;
  /** Private-repository token, memory only (R4, AC1-2). */
  token: string;
  /** S27: the load panel under the top bar's 「다른 저장소 불러오기」 is open (PRD R9). The v2 name stays to keep the diff small. */
  tokenOpen: boolean;
  busy: boolean;
  progress: Progress | null;
  failure: Failure | null;
  /** The last map drawn; a failed build keeps it (AC1-1). */
  view: MapView | null;
  dialog: DialogState | null;
  /** S15: SC2 map controls and SC3 advanced settings; absent means the initial ones (`controlsOf`). */
  controls?: ControlsState;
  /** S25: the SC6 token guide over any screen; absent or null when closed. */
  guide?: GuideState | null;
}

/** First screen language: the browser's, Korean for any `ko*` and English otherwise (SYSTEM §4-9, OPEN YT-7). */
export function localeOf(language: string | undefined): Locale {
  return language?.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

/** The `?repo=` value of a shared link, or null (R30). */
export function sharedRepo(search: string): string | null {
  const repo = new URLSearchParams(search).get('repo')?.trim();
  return repo ? repo : null;
}

export function initialState(locale: Locale, search = ''): AppState {
  return {
    locale,
    screen: 'first',
    repoInput: sharedRepo(search) ?? '',
    token: '',
    tokenOpen: false,
    busy: false,
    progress: null,
    failure: null,
    view: null,
    dialog: null,
  };
}

/** Config of a new map: the default preset (detailed) with automatic compression on (SYSTEM §4-4). */
export function mapConfig(): MetroConfig {
  return withConfig({ compression: { auto: true } });
}

// ---- transitions ----

export const setLocale = (s: AppState, locale: Locale): AppState => ({ ...s, locale });
/** The repository and token fields are locked while a map is loading (R4): typing then changes nothing. */
export const setRepoInput = (s: AppState, repoInput: string): AppState => (isLocked(s) ? s : { ...s, repoInput });
export const setToken = (s: AppState, token: string): AppState => (isLocked(s) ? s : { ...s, token });
export const toggleToken = (s: AppState, open = !s.tokenOpen): AppState => ({ ...s, tokenOpen: open });

/** Brand click: back to SC1; the map stays in memory for the next build to replace. */
export const goFirst = (s: AppState): AppState => ({ ...s, screen: 'first', dialog: null, tokenOpen: false });

export function startBuild(s: AppState): AppState {
  return { ...s, busy: true, failure: null, progress: { step: 1, done: 0, total: 0 }, dialog: null, growth: null };
}

/** Collection progress, or `draw` once the files are in and the map is being drawn. */
export function progressed(s: AppState, p: CollectProgress | { phase: 'draw' }): AppState {
  if (!s.busy) return s;
  const progress: Progress =
    p.phase === 'repo'
      ? { step: 1, done: 0, total: 0 }
      : p.phase === 'tree'
        ? { step: 2, done: 0, total: 0 }
        : p.phase === 'files'
          ? { step: 3, done: p.done, total: p.total }
          : { step: 4, done: s.progress?.done ?? 0, total: s.progress?.total ?? 0 };
  return { ...s, progress };
}

/** A failed build: SC1 shows the error under the repository field, SC2 above the previous map (IA rule 「오류」). */
export function buildFailed(s: AppState, failure: Failure): AppState {
  return { ...s, busy: false, progress: null, failure };
}

/** A new map: SC2 with it, and no error left over (IA rule 「공유 링크로 열 때」). */
export function mapReady(s: AppState, view: MapView): AppState {
  return { ...s, busy: false, progress: null, failure: null, view, screen: 'map', tokenOpen: false };
}

export function openDialog(s: AppState): AppState {
  if (!s.view) return s;
  return { ...s, dialog: { poster: true, lastCommit: undefined, png: 'idle', ...chosenArt(s), copy: 'idle' } };
}

export const closeDialog = (s: AppState): AppState => ({ ...s, dialog: null });

function withDialog(s: AppState, patch: Partial<DialogState>): AppState {
  return s.dialog ? { ...s, dialog: { ...s.dialog, ...patch } } : s;
}

export const setPoster = (s: AppState, poster: boolean): AppState => withDialog(s, { poster, png: 'idle' });

/** The last-commit answer arrives later; it only lands if the dialog is still open on the same map. */
export function setLastCommit(s: AppState, view: MapView, lastCommit: LastCommit): AppState {
  return s.view === view ? withDialog(s, { lastCommit }) : s;
}

export const setPng = (s: AppState, png: PngState): AppState => withDialog(s, { png });

// ---- derived values ----

/** The view of a collected repository and its drawn map. */
export function viewOf(collection: Collection, draw: MapDraw): MapView {
  return {
    owner: collection.raw.meta.owner,
    name: collection.raw.meta.name,
    isPrivate: collection.repo.isPrivate,
    collection,
    draw,
    identity: identityResult(draw.result),
  };
}

/** Why a build failed, from what it threw. A zero-station map names its cause: no source file, or every file excluded. */
export function failureOf(error: unknown, input: string): Failure {
  const ref = parseRepoInput(input);
  const repo = ref ? `${ref.owner}/${ref.repo}` : input.trim();
  if (error instanceof CollectError) return { code: error.code, repo };
  if (error instanceof EmptyMapError) return { code: error.code, repo };
  return { code: 'unknown', repo };
}

/**
 * The `?repo=` share link of a public repository; null for a private one (SYSTEM §1 ShareLink, R30, AC1-2).
 * `site` is the published address (`VITE_SITE_URL`); without it the link uses the page's own address.
 * Only the repository goes into the link, never the token.
 */
export function shareLink(view: MapView, page: { origin: string; pathname: string }, site?: string): string | null {
  if (view.isPrivate) return null;
  const base = site?.trim() ? site.trim().replace(/[?#].*$/, '') : page.origin + page.pathname;
  return `${base}?repo=${view.owner}/${view.name}`;
}

/** Download file name base `<owner>-<repo>` (SYSTEM §4-8). */
export function fileBase(view: MapView): string {
  return `${view.owner}-${view.name}`.replace(/[^\w.-]+/g, '-');
}

/** What the renderer needs for the dialog preview and the downloads. */
export function artInput(view: MapView): ArtInput {
  const r = view.draw.result;
  return { layout: r.layout, report: r.reduced.report, identity: view.identity, ncs: view.identity.ncs };
}

/** Download settings: poster on, paper theme (OPEN D22), auto aspect, the share link and the last commit date. */
export function artOptions(dialog: DialogState, link: string | null): ArtOptions {
  return { theme: dialog.theme, aspect: dialog.aspect, poster: dialog.poster, shareLink: link, lastCommit: dialog.lastCommit ?? null };
}

/** Share of the build done, 0-1, for the progress bar: files take most of it. */
export function progressShare(p: Progress): number {
  if (p.step === 1) return 0.05;
  if (p.step === 2) return 0.1;
  if (p.step === 3) return 0.1 + 0.8 * (p.total > 0 ? Math.min(1, p.done / p.total) : 0);
  return 0.95;
}

/** Counts of the result line under the map. */
export function resultCounts(view: MapView): { files: number; stations: number; lines: number } {
  const r = view.draw.result.reduced.report;
  return { files: r.files, stations: r.stations, lines: r.lines };
}

// ---- SC4 growth view (S16, SYSTEM §4-7, §4-9, ia.json SC4) ----

/** Snapshots laid out so far (made or skipped) of the snapshots picked. */
export interface GrowthProgress {
  done: number;
  total: number;
}

/** The growth view of one map. It stays in memory when closed, so opening it again on the same map fetches nothing. */
export interface GrowthState {
  /** The map the series belongs to; a new build drops the growth state. */
  view: MapView;
  /** SC4 is on screen (it replaces the SC2 body and folds the right panel, IA rule 「자리」). */
  open: boolean;
  busy: boolean;
  progress: GrowthProgress | null;
  /** The last series built; a retry keeps showing it until the new one lands. */
  series: GrowthSeries | null;
  /** Selected slider stop, an index into `series.snapshots`. */
  index: number;
  /** Snapshots picked, as last reported while building; 0 when nothing was reported. */
  total: number;
  /** A failure other than a limit or network stop (those come back in `series.stoppedBy`). */
  failure: Failure | null;
}

export interface GrowthSlice {
  /** SC4 growth view (S16); absent or null until 성장 보기 is pressed. */
  growth?: GrowthState | null;
}

/** SC4 is on screen: the map screen with an open growth view of the map shown. */
export function growthOpen(s: AppState): boolean {
  return s.screen === 'map' && !!s.view && !!s.growth?.open && s.growth.view === s.view;
}

/** Opening needs a build unless this map already has a finished series or one is being built. */
export function growthNeedsBuild(s: AppState): boolean {
  const g = s.growth;
  if (!g || g.view !== s.view) return true;
  if (g.busy) return false;
  return !g.series || !!g.series.stoppedBy || !!g.failure;
}

/** 성장 보기 or 다시 시도: SC4 opens and the build starts; a previous series of the same map stays until the new one lands. */
export function startGrowth(s: AppState, view: MapView): AppState {
  const prev = s.growth?.view === view ? s.growth : null;
  return {
    ...s,
    dialog: null,
    growth: { view, open: true, busy: true, progress: null, series: prev?.series ?? null, index: prev?.index ?? 0, total: 0, failure: null },
  };
}

export const reopenGrowth = (s: AppState): AppState => (s.growth ? { ...s, dialog: null, growth: { ...s.growth, open: true } } : s);

/** 노선도로 돌아가기: back to where SC4 was opened (SC2, or SC3 with the advanced settings still open). */
export const closeGrowth = (s: AppState): AppState => (s.growth?.open ? { ...s, growth: { ...s.growth, open: false } } : s);

/** Answers of a build land only while that build is still the growth state of the same map. */
function whileBuilding(s: AppState, view: MapView, patch: Partial<GrowthState>): AppState {
  return s.growth?.view === view && s.growth.busy ? { ...s, growth: { ...s.growth, ...patch } } : s;
}

export const growthProgressed = (s: AppState, view: MapView, done: number, total: number): AppState =>
  whileBuilding(s, view, { progress: { done, total }, total });

/** A finished (or stopped) series: the slider starts on the newest snapshot, the one that looks like the main map. */
export const growthReady = (s: AppState, view: MapView, series: GrowthSeries): AppState =>
  whileBuilding(s, view, { busy: false, progress: null, series, index: Math.max(0, series.snapshots.length - 1), failure: null });

export const growthFailed = (s: AppState, view: MapView, failure: Failure): AppState =>
  whileBuilding(s, view, { busy: false, progress: null, failure });

/** Moves the slider; the index stays on a stop. */
export function setGrowthIndex(s: AppState, index: number): AppState {
  const g = s.growth;
  const n = g?.series?.snapshots.length ?? 0;
  if (!g || n === 0) return s;
  const next = Math.min(n - 1, Math.max(0, Math.round(index)));
  return next === g.index ? s : { ...s, growth: { ...g, index: next } };
}

/** One dot of the slider bar (Figma 73:8768): before, on and after the selected stop, or a snapshot not made. */
export type GrowthDot = 'done' | 'current' | 'rest' | 'missing';

export type GrowthNotice =
  | { kind: 'progress'; done: number; total: number }
  | { kind: 'stopped'; code: 'rate-limit' | 'network'; made: number; rest: number; resetAt: number | null }
  | { kind: 'failure'; failure: Failure };

/** What SC4 shows, derived from the state; view.ts draws it with screen copy. */
export interface GrowthModel {
  /** One slider stop per snapshot made, oldest first (PRD AC5-1, SYSTEM §4-7 「슬라이더 칸 수는 snapshots 길이와 같다」). */
  stops: Snapshot[];
  /** Selected stop, or -1 when there is none. */
  index: number;
  /** Placeholders in front of the stops: snapshots a stop left unmade, or not made yet while building (always the oldest, S14 builds newest first). */
  missing: number;
  dots: GrowthDot[];
  notice: GrowthNotice | null;
  /** The empty state (ia.json SC4 빈 상태): at most one snapshot to show and nothing stopped. */
  empty: { monthly: boolean; drawable: number } | null;
  /** How the snapshots were picked, for the caption (SC4.7). `points` is the snapshots picked (at most the cap), not the tags there were (OPEN YT-14). */
  basis: { mode: GrowthMode; points: number; cap: number } | null;
  /** Picked snapshots left out because they had nothing to draw (S14 `skipped`, OPEN FB18). */
  skipped: string[];
  /** Building: the card is dimmed (Figma 73:9019). */
  dim: boolean;
}

/** Picked snapshots of a series: reported while building, else the cap over the points there were. */
function pickedOf(g: GrowthState, series: GrowthSeries): number {
  if (g.total > 0) return g.total;
  return series.mode === null ? 0 : Math.min(SNAPSHOT_CAP, series.available);
}

export function growthModel(g: GrowthState): GrowthModel {
  const series = g.series;
  const stops = series?.snapshots ?? [];
  const index = stops.length ? Math.min(Math.max(0, g.index), stops.length - 1) : -1;
  let missing = 0;
  let notice: GrowthNotice | null = null;
  if (g.busy) {
    notice = { kind: 'progress', done: g.progress?.done ?? 0, total: g.progress?.total ?? 0 };
    // Nothing to show yet: the bar shows how many are picked, the newest (the main map) first.
    if (!stops.length && g.progress) missing = Math.max(0, g.progress.total - g.progress.done);
  } else if (g.failure) notice = { kind: 'failure', failure: g.failure };
  else if (series?.stoppedBy) {
    missing = Math.max(0, pickedOf(g, series) - stops.length - series.skipped.length);
    notice = { kind: 'stopped', code: series.stoppedBy.code, made: stops.length, rest: missing, resetAt: series.stoppedBy.resetAt };
  }
  let dots: GrowthDot[];
  if (stops.length) dots = [...Array<GrowthDot>(missing).fill('missing'), ...stops.map((_, i): GrowthDot => (i < index ? 'done' : i === index ? 'current' : 'rest'))];
  else if (g.busy && g.progress && g.progress.total > 0) {
    const made = Math.max(1, g.progress.done);
    dots = [...Array<GrowthDot>(Math.max(0, g.progress.total - made)).fill('missing'), ...Array<GrowthDot>(made - 1).fill('done'), 'current'];
  } else dots = Array<GrowthDot>(missing).fill('missing');
  const settled = !g.busy && !g.failure && !!series && !series.stoppedBy;
  const empty = settled && stops.length <= 1 ? { monthly: series!.mode === 'monthly' && series!.skipped.length === 0, drawable: stops.length } : null;
  return {
    stops,
    index,
    missing,
    dots,
    notice,
    empty,
    basis: series?.mode ? { mode: series.mode, points: pickedOf(g, series), cap: SNAPSHOT_CAP } : null,
    skipped: series?.skipped ?? [],
    dim: g.busy,
  };
}

/** Files and stations of a snapshot, for the line above its map (SC4.3). */
export function snapshotCounts(s: Snapshot): { files: number; stations: number } {
  return { files: s.graph.files.length, stations: s.layout.network.stations.length };
}

/** `YYYY-MM-DD` of a snapshot date, null when the snapshot has none (tags without releases). */
export const snapshotDay = (s: Snapshot): string | null => (s.date ? s.date.slice(0, 10) : null);

/** Local `HH:MM` of an epoch-ms time, for when the GitHub limit resets. */
export function clockOf(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ---- download dialog: share link, copy, map theme and aspect (S17) ----

export type CopyState = 'idle' | 'done' | 'failed';

/** Map theme and map-only aspect of the downloaded image (SYSTEM §1 ArtOptions). */
export type ArtChoice = Pick<ArtOptions, 'theme' | 'aspect'>;

/** Paper whatever the screen colour mode, so the same repository gives the same image to everyone (OPEN D22). */
export const DEFAULT_ART: ArtChoice = Object.freeze({ theme: 'paper', aspect: 'auto' });

/**
 * Theme and aspect the dialog starts from: the map controls' values (IA rule 「내려받기 창」: map-only uses the
 * chosen aspect). Theme and aspect come from the map controls (S15, IA SC2.12, SC2.13); before any, the defaults.
 */
export function chosenArt(s: AppState): ArtChoice {
  return s.controls ? { theme: s.controls.theme, aspect: s.controls.aspect } : { ...DEFAULT_ART };
}

export const setCopy = (s: AppState, copy: CopyState): AppState => withDialog(s, { copy });

// ---- S25: loading lock (PRD R4, SYSTEM §4-9 v3) and the SC6 token guide (PRD R3) ----

/**
 * What a load locks, on SC1 and SC2 alike: the repository field, the token field, 노선도 만들기, 성장 보기 and
 * 내려받기 (PRD R4). The view disables and dims each of them while `isLocked` holds; S27 binds the last two on SC2.
 */
export const LOCKED_WHILE_LOADING = ['repo', 'token', 'build', 'growth', 'download'] as const;
export type LockedPart = (typeof LOCKED_WHILE_LOADING)[number];

/** A map is loading: the parts above stay locked until it lands or fails (`mapReady`, `buildFailed` clear `busy`). */
export function isLocked(s: AppState, _part?: LockedPart): boolean {
  return s.busy;
}

/** The SC6 overlay and the `data-key` of the link that opened it, where keyboard focus goes back on close. */
export interface GuideState {
  opener: string;
}

export const openGuide = (s: AppState, opener: string): AppState => ({ ...s, guide: { opener } });
export const closeGuide = (s: AppState): AppState => (s.guide ? { ...s, guide: null } : s);
