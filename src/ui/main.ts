import './style.css';
import { themeCss } from '../design/tokens';
import { downloadPng, downloadSvg } from '../export';
import { createEngine } from '../pipeline/engine';
import { renderArt } from '../render/poster';
import { createLastCommitReader } from '../source/github';
import { build, checkTree, choosePreset, copyLink, openDownload, savePng, setCounts, setLook, toggleScope, type Store } from './actions';
import { fetchMoreRepository, fetchRepository } from './collect';
import { controlsOf, toggleFolder, withControls } from './controls';
import {
  artInput,
  artOptions,
  closeDialog,
  fileBase,
  goFirst,
  initialState,
  localeOf,
  setImageLocale,
  setLocale,
  setPoster,
  setRepoInput,
  setToken,
  shareLink,
  sharedRepo,
  toggleToken,
  type AppState,
  type DialogState,
  type MapView,
} from './state';
import { render, type ControlHandlers, type Handlers, type ViewEnv } from './view';
import { buildGrowthSeries } from '../growth';
import { buildGrowth, moreCommits, openGrowth } from './actions';
import { fetchCommitPage } from '../source/github';
import { closeGrowth, growthOpen, setGrowthIndex, togglePick } from './state';
import { openLimitToken } from './state';
import { openMapLimitToken } from './state';
import { closeGuide, openGuide } from './state';
import type { GrowthHandlers } from './view';
import { screenCopy } from '../design/copy';
import { pngFile } from '../export';
import { prepareShareFile, shareFileWanted, sharePayload, shareToDevice } from './share';

// Colours, radii and spacing reach the stylesheet as custom properties made from the token file (AC7-2): the light
// set by default, the dark set when the browser or system is in dark mode (R31).
const tokenStyle = document.createElement('style');
tokenStyle.textContent = themeCss();
document.head.append(tokenStyle);

/** Published address from the build (S6); without it the share link uses this page's address. */
const SITE_URL = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SITE_URL;

const root = document.getElementById('app')!;
const engine = createEngine();
const readLastCommit = createLastCommitReader();

let state: AppState = initialState(localeOf(navigator.language), location.search);

const store: Store = {
  get: () => state,
  set: (next) => {
    if (next === state) return;
    state = next;
    draw();
    syncShareFile();
  },
};

/** One SVG for the preview and both downloads, made again only when the map or a setting changes. */
let artCache: { key: string; view: MapView; svg: string } | null = null;
function art(view: MapView, dialog: DialogState): string {
  const opts = artOptions(dialog, env.link(view));
  const key = JSON.stringify(opts);
  if (artCache?.view !== view || artCache.key !== key) artCache = { key, view, svg: renderArt(artInput(view), opts) };
  return artCache.svg;
}

const env: ViewEnv = {
  link: (view) => shareLink(view, location, SITE_URL),
  art,
  // S32: read at each draw, so the button follows the browser (Firefox desktop has no share sheet).
  deviceShare: () => typeof navigator.share === 'function',
};

/**
 * S32 (OPEN YT-21): once the dialog shows a public poster with its date, M7 makes the share PNG ahead of any click and
 * keeps it in the dialog state, and again whenever that image changes. Only when the browser has a share sheet.
 */
function syncShareFile(): void {
  const { view, dialog } = state;
  if (!view || !dialog || !env.deviceShare?.()) return;
  const svg = shareFileWanted(state, env.link(view), () => art(view, dialog));
  if (svg === null) return;
  void prepareShareFile(store, view, svg, (s) => pngFile(s, { poster: true }, `${fileBase(view)}.png`)).then((e) => e && console.warn(e));
}

/** After the next paint; a background tab paints nothing, so a short timer stands in for the frame there. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    const fallback = setTimeout(resolve, 100);
    requestAnimationFrame(() => setTimeout(() => (clearTimeout(fallback), resolve()), 0));
  });

function report(error: unknown): void {
  // Collection errors are expected and shown on screen; only an unexpected one goes to the console.
  if (error && state.failure?.code === 'unknown') console.error(error);
}

/** S15: the right panel. Every change redraws from memory; only the scope toggles fetch (IA rule 「조절」). */
const controlOn: ControlHandlers = {
  preset: (id) => void report(choosePreset(store, engine, id)),
  counts: (patch) => void report(setCounts(store, engine, patch)),
  theme: (theme) => void report(setLook(store, engine, { theme })),
  aspect: (aspect) => void report(setLook(store, engine, { aspect })),
  // S27: under 1024px 노선도 설정 and 닫기 open and close the bottom sheet; the right panel keeps its own state (PRD R11).
  togglePanel: (open) => store.set(withControls(state, matchMedia('(max-width: 1023px)').matches ? { sheetOpen: open } : { panelOpen: open })),
  toggleAdvanced: () => store.set(withControls(state, { advancedOpen: !controlsOf(state).advancedOpen })),
  scope: (patch) => void toggleScope(store, { engine, collectMore: fetchMoreRepository }, patch).then(report),
  treeCheck: (path, kind) => void report(checkTree(store, engine, path, kind)),
  treeFolder: (path) => store.set(withControls(state, toggleFolder(controlsOf(state), path))),
  treeQuery: (query) => store.set(withControls(state, { treeQuery: query })),
};

const on: Handlers = {
  ...controlOn,
  ...growthOn(),
  build: () => void build(store, { collect: fetchRepository, engine, frame: nextFrame }).then(report),
  home: () => store.set(goFirst(state)),
  locale: (l) => store.set(setLocale(state, l)),
  // Typing changes the state without redrawing, so the field keeps its caret.
  repoInput: (v) => (state = setRepoInput(state, v)),
  token: (v) => (state = setToken(state, v)),
  toggleToken: (open) => store.set(toggleToken(state, open)),
  openDownload: () => void openDownload(store, readLastCommit),
  closeDialog: () => store.set(closeDialog(state)),
  poster: (p) => store.set(setPoster(state, p)),
  imageLocale: (l) => store.set(setImageLocale(state, l)),
  downloadSvg: () => {
    const { view, dialog } = state;
    if (view && dialog) downloadSvg(art(view, dialog), fileBase(view));
  },
  downloadPng: () => {
    const { view, dialog } = state;
    if (!view || !dialog) return;
    const svg = art(view, dialog);
    void savePng(store, () => downloadPng(svg, { poster: dialog.poster }, fileBase(view))).then((e) => e && console.warn(e));
  },
  // The Clipboard API is missing outside secure contexts; that counts as a failed copy and the dialog says so.
  copyLink: () => {
    const { view } = state;
    if (!view) return;
    void copyLink(store, env.link(view), (text) => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard')))).then(() => {
      // S32 (SYSTEM §4-11): a failed copy selects the link field, so the address can be copied by hand.
      if (state.dialog?.copy !== 'failed') return;
      const field = root.querySelector<HTMLInputElement>('[data-key="share-link"]');
      field?.focus({ preventScroll: true });
      field?.select();
    });
  },
  // S32: X and Facebook open their share address in a new tab; the page itself stays.
  openShare: (url) => void window.open(url, '_blank', 'noopener,noreferrer'),
  // S32: the sheet is called inside the click with the PNG made ahead (SYSTEM §4-11, RISKS K5).
  deviceShare: () => {
    const { view, dialog } = state;
    if (!view || !dialog) return;
    const c = screenCopy[state.locale];
    const payload = sharePayload(view, dialog, env.link(view), art(view, dialog), c);
    if (payload) void shareToDevice(navigator, payload, c.brand);
  },
  // S25: SC6 token guide; the view moves focus into it and back to the opening link.
  openGuide: (opener) => store.set(openGuide(state, opener)),
  closeGuide: () => store.set(closeGuide(state)),
  // Diff DF31: the token field inside the SC2 호출 한도 패널; focus goes into it, as on SC4.
  mapLimitToken: () => {
    store.set(openMapLimitToken(state));
    focusKey('limit-token');
  },
};

function draw(): void {
  render(root, state, on, env);
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // SC6 sits over everything else, so Escape closes it first (S25).
  if (state.guide) store.set(closeGuide(state));
  else if (state.dialog) store.set(closeDialog(state));
  else if (state.tokenOpen) {
    // S27: closing the load panel puts focus back on the top bar button that opened it.
    store.set(toggleToken(state, false));
    focusKey('load-open');
  } else if (controlsOf(state).sheetOpen) store.set(withControls(state, { sheetOpen: false }));
});

draw();

// A shared link (`?repo=owner/repo`) fills the field and starts building at once (R30, IA rule 「공유 링크로 열 때」).
if (sharedRepo(location.search)) on.build();

// ---- SC4 growth view (S16) ----

/** Moves keyboard focus after SC4 opens or closes: to 노선도로 돌아가기, or back to 성장 보기. */
function focusKey(key: string): void {
  root.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true });
}

function growthOn(): GrowthHandlers {
  const deps = { commits: fetchCommitPage, series: buildGrowthSeries };
  // Collection errors are shown on screen; only an unexpected one goes to the console.
  const report = (done: Promise<unknown>) => void done.then((e) => e && (state.growth?.failure ?? state.growth?.listFailure)?.code === 'unknown' && console.error(e));
  return {
    openGrowth: () => {
      const done = openGrowth(store, deps);
      focusKey('growth-close');
      report(done);
    },
    buildGrowth: () => report(buildGrowth(store, deps)),
    moreCommits: () => report(moreCommits(store, deps)),
    pickCommit: (sha) => store.set(togglePick(state, sha)),
    closeGrowth: () => {
      store.set(closeGrowth(state));
      focusKey('growth-open');
    },
    growthIndex: (index) => store.set(setGrowthIndex(state, index)),
    // S31: the token field inside the SC4 호출 한도 패널; focus goes into it.
    growthToken: () => {
      store.set(openLimitToken(state));
      focusKey('limit-token');
    },
  };
}

// Capture phase, so it sees the token sheet before the Escape handler above closes it: one Escape closes one thing.
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && growthOpen(state) && !state.dialog && !state.tokenOpen && !state.guide) on.closeGrowth();
  },
  true,
);
