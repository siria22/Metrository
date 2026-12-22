// Screen state (SYSTEM §2 M8, §4-9). `AppState` is the one truth of the screen: events call the actions in
// actions.ts, the actions replace the state with the pure transitions below, and view.ts draws the DOM from it.
// The token lives only in `AppState.token`: never in the address, storage, cookies, exported files or logs (R4).
// Later steps (S15 controls, S16 growth, S17 dialog, S18 language and guide) add their fields here.
import type { Locale } from '../design/copy';
import type { RepositoryIdentity } from '../identity';
import { UNCLASSIFIED_DISTANCE } from '../identity/prototypes';
import { withConfig, type MetroConfig } from '../ir/config';
import type { LastCommit } from '../ir/types';
import { EmptyMapError, type MapDraw } from '../pipeline/draw';
import { complexityReport } from '../pipeline/metrics';
import type { ArtInput, ArtOptions } from '../render/poster';
import { CollectError, parseRepoInput, type CollectErrorCode, type CollectProgress } from '../source/github';
import type { Collection } from './collect';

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
  code: CollectErrorCode | 'unknown';
  repo: string;
}

/** A map on screen: the repository, its collection and the drawn map. */
export interface MapView {
  owner: string;
  name: string;
  isPrivate: boolean;
  collection: Collection;
  draw: MapDraw;
  /** Network complexity score 0-100 (SYSTEM §1 IdentityResult.ncs). */
  ncs: number;
}

export type PngState = 'idle' | 'busy' | 'error';

/** The download dialog. `lastCommit` is undefined while the date is being asked for. */
export interface DialogState {
  poster: boolean;
  lastCommit: LastCommit | undefined;
  png: PngState;
}

export interface AppState {
  locale: Locale;
  screen: Screen;
  /** Text of the repository field, shared by SC1 and the SC2 top bar. */
  repoInput: string;
  /** Private-repository token, memory only (R4, AC1-2). */
  token: string;
  /** The token field under the SC2 top bar is open. */
  tokenOpen: boolean;
  busy: boolean;
  progress: Progress | null;
  failure: Failure | null;
  /** The last map drawn; a failed build keeps it (AC1-1). */
  view: MapView | null;
  dialog: DialogState | null;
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
export const setRepoInput = (s: AppState, repoInput: string): AppState => ({ ...s, repoInput });
export const setToken = (s: AppState, token: string): AppState => ({ ...s, token });
export const toggleToken = (s: AppState, open = !s.tokenOpen): AppState => ({ ...s, tokenOpen: open });

/** Brand click: back to SC1; the map stays in memory for the next build to replace. */
export const goFirst = (s: AppState): AppState => ({ ...s, screen: 'first', dialog: null, tokenOpen: false });

export function startBuild(s: AppState): AppState {
  return { ...s, busy: true, failure: null, progress: { step: 1, done: 0, total: 0 }, dialog: null };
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
  return { ...s, dialog: { poster: true, lastCommit: undefined, png: 'idle' } };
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
    ncs: complexityReport(draw.result).representation.ncs,
  };
}

/** Why a build failed, from what it threw. A zero-station map is `no-source` until S15 tells the causes apart. */
export function failureOf(error: unknown, input: string): Failure {
  const ref = parseRepoInput(input);
  const repo = ref ? `${ref.owner}/${ref.repo}` : input.trim();
  if (error instanceof CollectError) return { code: error.code, repo };
  if (error instanceof EmptyMapError) return { code: error.code === 'no-source' ? 'no-source' : 'unknown', repo };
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
  return { layout: r.layout, report: r.reduced.report, identity: r.identity, ncs: view.ncs };
}

/** Download settings: poster on, paper theme (OPEN D22), auto aspect, the share link and the last commit date. */
export function artOptions(dialog: DialogState, link: string | null): ArtOptions {
  return { theme: 'paper', aspect: 'auto', poster: dialog.poster, shareLink: link, lastCommit: dialog.lastCommit ?? null };
}

/** Share of the build done, 0-1, for the progress bar: files take most of it. */
export function progressShare(p: Progress): number {
  if (p.step === 1) return 0.05;
  if (p.step === 2) return 0.1;
  if (p.step === 3) return 0.1 + 0.8 * (p.total > 0 ? Math.min(1, p.done / p.total) : 0);
  return 0.95;
}

/** Similarity is under this, in percent: a weak match (SYSTEM §4-5, OPEN YT-4). */
export const WEAK_MATCH = 30;

export interface TypeMatch {
  nearest: string;
  /** 0-100. */
  similarity: number;
  weak: boolean;
  /** The second nearest type, shown with a weak match. */
  next: string | null;
}

/**
 * Nearest type and similarity, max(0, 100 × (1 − d / (2 × 48.3))) (SYSTEM §4-5). S13 moves this into M4
 * as IdentityResult.similarity; the screen then reads it from there.
 */
export function typeMatch(identity: Pick<RepositoryIdentity, 'archetype'>): TypeMatch {
  const [first, second] = identity.archetype.distances;
  const similarity = Math.max(0, 100 * (1 - first.distance / (2 * UNCLASSIFIED_DISTANCE)));
  return { nearest: first.archetype, similarity, weak: similarity < WEAK_MATCH, next: second?.archetype ?? null };
}

/** Counts of the result line under the map. */
export function resultCounts(view: MapView): { files: number; stations: number; lines: number } {
  const r = view.draw.result.reduced.report;
  return { files: r.files, stations: r.stations, lines: r.lines };
}
