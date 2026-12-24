// Drawing functions (SYSTEM §4-9): the whole screen is drawn again from AppState on every change.
// Layout follows the Figma frames SC1 첫 화면 73:5220 (불러오는 중 73:5404, 오류 73:5594), SC2 노선도 73:5785
// (73:6163, 73:6539) and SC5 내려받기 73:9458 (73:9609, 73:9760) at desktop width. Text comes from screenCopy only.
import { localeNames, screenCopy, type CityId, type Locale, type ScreenCopy } from '../design/copy';
import { pictureFor } from '../design/pictures';
import { progressShare, resultCounts, type AppState, type DialogState, type MapView, type Progress } from './state';
import { complexityRow, identityCard, typePicture, type CardItem, type CardSlot } from './card';
import { cardCityPicture, pictureSvg } from './picture';
import { cityArt } from '../design/city-art';
import { APP_VERSION } from './version';
import { tokens } from '../design/tokens';
import { renderStripCard } from '../render/strip';
import { exampleSlot } from './examples';
import { keepNodes, phraseNodes } from './keep';
import { lineFocus, lineKeyAt, touchLatch } from './highlight';
import { attachZoom, keepsZoom, MAX_ZOOM, ZOOM_STEP, type Zoom, type ZoomControl } from './zoom';
import { LINES_RANGE, STATIONS_RANGE, controlsOf, ncsShown, treeRows, type ControlsState, type MapTheme, type TreeCheck, type TreeRow } from './controls';
import { excludedFiles, mapNotices, screenSvg, snapshotSvg, type MapNotice } from './controls';
import type { PresetId } from '../design/presets';
import type { MapAspect } from '../render/render';
import { canBuildGrowth, commitRows, growthHasMore, growthModel, growthOpen, snapshotLine, type GrowthModel, type GrowthState } from './state';
import { SNAPSHOT_CAP, type Snapshot } from '../growth';
import { isLocked } from './state';
import { noticeLimit } from './state';
import type { Failure } from './state';
import { deviceShareReady, facebookShareUrl, shareText, xShareUrl } from './share';

export interface Handlers extends GrowthHandlers, ControlHandlers {
  build(): void;
  home(): void;
  locale(locale: Locale): void;
  repoInput(value: string): void;
  token(value: string): void;
  /** S27: opens or closes the load panel under the top bar (state field `tokenOpen`). */
  toggleToken(open?: boolean): void;
  openDownload(): void;
  closeDialog(): void;
  poster(on: boolean): void;
  /** 이미지 언어 picked in the dialog (diff DF11). */
  imageLocale(locale: Locale): void;
  downloadSvg(): void;
  downloadPng(): void;
  /** 「링크 복사」 in the dialog (S17). */
  copyLink(): void;
  /** S32: 「X에 공유」 or 「Facebook에 공유」 pressed; opens that share address in a new tab. */
  openShare(url: string): void;
  /** S32: 「다른 앱으로 공유」 pressed; opens the device share sheet. */
  deviceShare(): void;
  /** S25: opens the SC6 token guide; `opener` is the `data-key` of the link pressed, focused again on close. */
  openGuide(opener: string): void;
  closeGuide(): void;
  /** Diff DF31: 「토큰 넣기」 in the SC2 호출 한도 패널 above the map; opens the token field inside the panel. */
  mapLimitToken(): void;
}

export interface ViewEnv {
  /** Share link of the map, null for a private repository. */
  link(view: MapView): string | null;
  /** SVG of the dialog preview, the same string the downloads save. */
  art(view: MapView, dialog: DialogState): string;
  /** S32: the browser has a device share sheet (`navigator.share`); absent means it has none. */
  deviceShare?(): boolean;
}

type Child = Node | string | null | false | undefined;
type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;

/** Element helper: `on*` attributes are listeners, `value` and `checked` are set as properties. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else if (k === 'checked') (el as HTMLInputElement).checked = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Parses an SVG string and adopts it into the page, so listeners that use its `ownerDocument` (touchLatch) see the page. */
function svgElement(svg: string): SVGSVGElement {
  return document.adoptNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement) as unknown as SVGSVGElement;
}

const asset = (name: string) => new URL(`./assets/${name}.svg`, import.meta.url).href;

/** Layers of the main icon (Figma 아이콘/메인 25:55): file, box inset, image inset for the stroke overflow. */
const LOGO_LAYERS: [string, string, string][] = [
  ['logo-base', '0', '0'],
  ['logo-blue-line', '25% 18.75% 62.5% 15.63%', '-14.06% -2.68%'],
  ['logo-mint-line', '37.5% 18.75% 37.5% 15.63%', '-7.03% -2.68%'],
  ['logo-yellow-line', '15.63% 62.5% 21.88% 25%', '-2.81% -14.06%'],
  ['logo-lavender-line', '43.75% 18.75% 21.88% 43.75%', '-5.11% -4.69%'],
  ['logo-interchange', '33.4% 58.4% 58.4% 33.4%', '-10.71%'],
  ['logo-interchange', '58.4% 33.4% 33.4% 58.4%', '-10.71%'],
  ['logo-blue-termini', '23.54% 17.29% 73.54% 14.16%', '-10% -0.43%'],
  ['logo-mint-termini', '57.91% 17.29% 36.04% 14.16%', '-4.84% -0.43%'],
  ['logo-yellow-termini', '14.16% 61.04% 20.41% 23.54%', '-0.45% -1.9%'],
  ['logo-lavender-termini', '42.29% 17.29% 20.41% 42.29%', '-0.79% -0.72%'],
];
const LOGO_URLS = LOGO_LAYERS.map(([file]) => asset(file));
const ERROR_ICON = asset('error');
const INFO_ICON = asset('info');

function logo(): HTMLElement {
  return h(
    'span',
    { class: 'logo', 'aria-hidden': 'true' },
    ...LOGO_LAYERS.map(([, box, img], i) =>
      h('span', { class: 'logo-layer', style: `inset: ${box}` }, h('span', { class: 'logo-layer', style: `inset: ${img}` }, h('img', { src: LOGO_URLS[i], alt: '' }))),
    ),
  );
}

function errorAlert(text: string): HTMLElement {
  return h('div', { class: 'alert alert-error', role: 'alert' }, h('img', { class: 'alert-icon', src: ERROR_ICON, alt: '' }), h('p', {}, text));
}

function field(id: string, label: string, input: HTMLInputElement, help: string): HTMLElement {
  input.id = id;
  input.setAttribute('aria-describedby', `${id}-help`);
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, h('p', { class: 'help', id: `${id}-help` }, help));
}

function bar(p: Progress): HTMLElement {
  return h('div', { class: 'bar' }, h('div', { class: 'bar-fill', style: `width: ${Math.round(progressShare(p) * 1000) / 10}%` }));
}

/** The one-line step text of SC2 and of the first screen's current step. */
function stepText(c: ScreenCopy, p: Progress): string {
  if (p.step === 1) return c.status.repo;
  if (p.step === 2) return c.status.tree;
  if (p.step === 3) return c.status.files(p.done, p.total);
  return c.status.drawing;
}

/** The token field (SC1.6); typed text goes to AppState only, Enter builds. Locked while a map loads (R4). */
function tokenField(s: AppState, c: ScreenCopy, on: Handlers, id: string): HTMLElement {
  const input = h('input', {
    type: 'password',
    class: 'input',
    value: s.token,
    disabled: isLocked(s, 'token'),
    placeholder: c.form.tokenPlaceholder,
    autocomplete: 'off',
    spellcheck: 'false',
    'data-key': id,
    oninput: (e: Event) => on.token((e.target as HTMLInputElement).value),
    onkeydown: (e: Event) => {
      if ((e as KeyboardEvent).key === 'Enter') on.build();
    },
  });
  const el = field(id, c.form.tokenLabel, input, c.form.tokenHelp);
  if (isLocked(s, 'token')) el.classList.add('locked');
  return el;
}

function topBar(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const lang = h(
    'div',
    { class: 'segment', role: 'group', 'aria-label': c.top.locale },
    ...(Object.keys(localeNames) as Locale[]).map((l) =>
      h('button', { type: 'button', lang: l, 'aria-pressed': String(s.locale === l), 'data-key': `locale-${l}`, onclick: () => on.locale(l) }, localeNames[l]),
    ),
  );
  // Diff DF33: the version in small secondary text right of the name, inside the button (read with the name).
  const brand = h(
    'button',
    { type: 'button', class: 'brand', 'data-key': 'brand', onclick: () => on.home() },
    logo(),
    h('span', {}, c.brand),
    h('span', { class: 'brand-version', 'data-key': 'app-version' }, c.top.version(APP_VERSION)),
  );
  if (s.screen === 'first') return h('header', { class: 'topbar' }, brand, h('div', { class: 'spacer' }), lang);
  // S27 (PRD R9, Figma 상단 바 8:78 불러오기): one button opens the load panel in place; the v2 address field and
  // 「토큰」 button are gone (AC2-2). Under 1024px the button takes a second row of its own (ia.json SC2.1).
  const load = h(
    'div',
    { class: 'load-wrap' },
    h(
      'button',
      { type: 'button', class: 'btn btn-secondary load-open', 'aria-expanded': String(s.tokenOpen), 'aria-controls': 'load-panel', 'data-key': 'load-open', onclick: () => on.toggleToken() },
      c.top.load,
    ),
    s.tokenOpen && loadPanel(s, c, on),
  );
  return h('header', { class: 'topbar' }, brand, h('div', { class: 'spacer' }), load, lang);
}

/**
 * The load panel (Figma 불러오기 패널 151:2884, 불러오는 중 189:420, 오류 189:434): repository field, token field,
 * guide link and 노선도 만들기, with progress or the error under the button as on SC1 (R2). It stays open while the
 * map loads and when it fails; a new map closes it (mapReady). While loading the fields are locked (R4).
 */
function loadPanel(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const locked = isLocked(s, 'repo');
  const repo = h('input', {
    type: 'text',
    class: 'input',
    value: s.repoInput,
    placeholder: c.form.repoPlaceholder,
    autocomplete: 'off',
    spellcheck: 'false',
    disabled: locked,
    'data-key': 'load-repo',
    oninput: (e: Event) => on.repoInput((e.target as HTMLInputElement).value),
  });
  const repoField = field('load-repo', c.form.repoLabel, repo, c.form.repoHelp);
  if (locked) repoField.classList.add('locked');
  let notice: Child = null;
  if (s.busy && s.progress)
    notice = h('div', { class: 'progress', role: 'status', 'data-key': 'load-notice' }, h('p', { class: 'progress-text' }, stepText(c, s.progress)), bar(s.progress));
  else if (s.failure?.code === 'rate-limit')
    // Diff DF31: the 호출 한도 패널; 「토큰 넣기」 moves focus to this panel's token field, and its Enter builds again.
    notice = h('div', { class: 'load-notice', 'data-key': 'load-notice' }, limitPanel(s, c, on, s.failure.resetAt ?? null, { field: 'load-token' }));
  else if (s.failure)
    notice = h('div', { class: 'load-notice', 'data-key': 'load-notice' }, errorAlert(failureText(s, c, false)), s.failure.code === 'bad-token' && guideLink(c, on, 'guide-open-load-error'));
  return h(
    'form',
    { class: 'load-panel', id: 'load-panel', 'aria-label': c.top.load, novalidate: true, onsubmit: (e: Event) => (e.preventDefault(), on.build()) },
    repoField,
    tokenField(s, c, on, 'load-token'),
    guideLink(c, on, 'guide-open-load', locked),
    h('button', { type: 'submit', class: 'btn btn-primary btn-build', disabled: isLocked(s, 'build'), 'data-key': 'load-build' }, s.busy ? c.form.generating : c.form.generate),
    notice,
  );
}

/** The scrim under the top bar while the load panel is open (Figma 201:5026); a press on it closes the panel. */
function loadScrim(on: Handlers): HTMLElement {
  return h('div', { class: 'scrim', 'aria-hidden': 'true', 'data-key': 'load-scrim', onclick: () => on.toggleToken(false) });
}

/**
 * SC1 (Figma 189:3, 불러오는 중 189:335, 오류 189:360, 토큰 오류 참고 189:379, 폭 360 참고 189:697): title, three intro
 * paragraphs, repository field, supported-language line, the token field always shown, the guide link, then
 * 노선도 만들기 last. Progress and errors appear under the button, so the button never moves (R2). While a map
 * loads the fields, the link and the button are locked and dimmed (R4).
 */
function firstScreen(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const locked = isLocked(s, 'repo');
  const repo = h('input', {
    type: 'text',
    class: 'input',
    value: s.repoInput,
    placeholder: c.form.repoPlaceholder,
    autocomplete: 'off',
    spellcheck: 'false',
    disabled: locked,
    'data-key': 'repo',
    oninput: (e: Event) => on.repoInput((e.target as HTMLInputElement).value),
  });
  const repoField = field('repo', c.form.repoLabel, repo, c.form.repoHelp);
  repo.setAttribute('aria-describedby', 'repo-help repo-langs');
  if (locked) repoField.classList.add('locked');

  return h(
    'main',
    { class: 'first' },
    h(
      'div',
      { class: 'first-col' },
      h('h1', { class: 'headline' }, c.headline),
      h('div', { class: 'intro' }, ...c.intro.map((p) => h('p', {}, p))),
      h(
        'form',
        { class: 'first-form', novalidate: true, onsubmit: (e: Event) => (e.preventDefault(), on.build()) },
        repoField,
        h('p', { class: 'help supported', id: 'repo-langs' }, c.form.supported),
        tokenField(s, c, on, 'token'),
        guideLink(c, on, 'guide-open', locked),
        h('button', { type: 'submit', class: 'btn btn-primary btn-build', disabled: isLocked(s, 'build'), 'data-key': 'build' }, s.busy ? c.form.generating : c.form.generate),
        firstNotice(s, c, on),
      ),
    ),
    // Three hand-written example maps, the next every six seconds (PRD R5-R7, SYSTEM §4-12, src/ui/examples.ts), under
    // a map image head and over four small cards in the screen language (diff DF17).
    h('div', { class: 'first-side' }, exampleNode(c, s.locale)),
  );
}

/** 「토큰은 어떻게 발급받나요?」: a text button that opens SC6 and gets focus back when it closes (R3). */
function guideLink(c: ScreenCopy, on: Handlers, key: string, disabled = false): HTMLElement {
  return h('button', { type: 'button', class: 'link-btn', disabled, 'aria-haspopup': 'dialog', 'data-key': key, onclick: () => on.openGuide(key) }, c.form.guideLink);
}

/**
 * The slot under 노선도 만들기 (R2): the four steps with the bar while loading, else the error. A token error
 * carries the guide link (Figma 189:393, AC1-2). A rate limit opens the 호출 한도 패널 here (S31, R26, Figma 189:374).
 */
function firstNotice(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  if (s.busy && s.progress) {
    const p = s.progress;
    const labels = [c.steps.repo, c.steps.tree, p.step === 3 ? c.status.files(p.done, p.total) : c.steps.files, c.steps.draw];
    return h(
      'div',
      { class: 'notice-first', role: 'status', 'data-key': 'first-notice' },
      h(
        'ol',
        { class: 'steps' },
        ...labels.map((label, i) => h('li', { class: i + 1 === p.step ? 'current' : '', 'aria-current': i + 1 === p.step ? 'step' : null }, h('span', { class: 'step-num' }, String(i + 1)), label)),
      ),
      bar(p),
    );
  }
  if (s.failure?.code === 'rate-limit') return h('div', { class: 'notice-first', 'data-key': 'first-notice' }, limitPanel(s, c, on, s.failure.resetAt ?? null, { field: 'token' }));
  if (s.failure)
    return h(
      'div',
      { class: 'notice-first', 'data-key': 'first-notice' },
      errorAlert(failureText(s, c, false)),
      s.failure.code === 'bad-token' && guideLink(c, on, 'guide-open-error'),
    );
  return h('div', { class: 'notice-first notice-empty', role: 'status', 'data-key': 'first-notice' });
}

/** Where 「토큰 넣기」 of the 호출 한도 패널 goes: a token field on screen, or a field inside the panel (diff DF31). */
type LimitTokenSlot = { field: string } | { open: boolean; show: () => void; retry: () => void };

/**
 * S31: the 호출 한도 패널 (Figma 152:855, SC1 189:374, SC4 189:606): the alert, then a box with the 60 and 5,000 lines,
 * the refill time (or the line without one) and two links (PRD R26, AC6-1). 「토큰 넣기」 moves focus to a token field
 * already on screen (`field`: SC1's always shown one, S25, or the SC2 load panel's, diff DF31); otherwise (SC4 and
 * the SC2 notice above the map) it opens a token field inside the panel (Figma 189:650) whose Enter tries the blocked
 * action again. The other link opens SC6.
 */
function limitPanel(s: AppState, c: ScreenCopy, on: Handlers, resetAt: number | null, slot: LimitTokenSlot): HTMLElement {
  const r = c.rateLimit;
  const inPanel = 'retry' in slot ? slot : null;
  const open = !!inPanel?.open;
  const addToken = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-text',
      'data-key': 'limit-token-open',
      'aria-expanded': inPanel ? String(open) : null,
      'aria-controls': inPanel ? 'limit-token' : null,
      onclick: (e: Event) => {
        if (inPanel) return inPanel.show();
        (e.currentTarget as HTMLElement).ownerDocument.querySelector<HTMLInputElement>(`[data-key="${'field' in slot ? slot.field : ''}"]`)?.focus();
      },
    },
    r.addToken,
  );
  const guide = h('button', { type: 'button', class: 'btn btn-text', 'aria-haspopup': 'dialog', 'data-key': 'guide-open-limit', onclick: () => on.openGuide('guide-open-limit') }, c.form.guideLink);
  let tokenBox: HTMLElement | null = null;
  if (open && inPanel) {
    const retry = inPanel.retry;
    const input = h('input', {
      type: 'password',
      class: 'input',
      value: s.token,
      placeholder: c.form.tokenPlaceholder,
      autocomplete: 'off',
      spellcheck: 'false',
      'data-key': 'limit-token',
      oninput: (e: Event) => on.token((e.target as HTMLInputElement).value),
      onkeydown: (e: Event) => {
        if ((e as KeyboardEvent).key === 'Enter') retry();
      },
    });
    tokenBox = field('limit-token', r.tokenLabel, input, r.tokenHelp);
  }
  return h(
    'div',
    { class: 'limit-panel' },
    errorAlert(r.alert),
    h(
      'section',
      { class: 'limit-body', 'aria-labelledby': 'limit-title' },
      h('h2', { class: 'limit-title', id: 'limit-title' }, r.title),
      h('p', { class: 'limit-line' }, r.anonymous),
      h('p', { class: 'limit-line' }, r.token),
      h('p', { class: 'limit-line', 'data-key': 'limit-refill' }, r.refill(resetAt)),
      h('div', { class: 'limit-links' }, addToken, guide),
      tokenBox,
    ),
  );
}

/**
 * SC6 token guide (Figma 189:400): a 600px window in the middle of the screen over a backdrop, the steps in the
 * screen language with GitHub's menu names in English, and links to GitHub. Esc, 닫기 or the backdrop closes it
 * and focus goes back to the link that opened it (render). The links open GitHub in a new tab.
 */
function guideOverlay(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const g = c.tokenGuide;
  const out = (href: string, text: string, key: string) => h('a', { class: 'guide-link', href, target: '_blank', rel: 'noopener noreferrer', 'data-key': key }, text);
  return h(
    'div',
    {
      class: 'guide-overlay',
      'data-opener': s.guide!.opener,
      onclick: (e: Event) => {
        if (e.target === e.currentTarget) on.closeGuide();
      },
    },
    h(
      'div',
      { class: 'guide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'guide-title' },
      h('div', { class: 'panel-head' }, h('h2', { id: 'guide-title' }, g.title), h('button', { type: 'button', class: 'btn btn-text', 'data-key': 'guide-close', onclick: () => on.closeGuide() }, c.close)),
      h(
        'div',
        { class: 'guide-body' },
        h('p', {}, g.intro),
        h('ol', { class: 'guide-steps' }, ...g.steps.map((t) => h('li', {}, t))),
        h('div', { class: 'guide-notes' }, ...g.notes.map((t) => h('p', {}, t))),
        h('div', { class: 'guide-links' }, out(g.createUrl, g.create, 'guide-create'), out(g.docsUrl, g.docs, 'guide-docs')),
      ),
    ),
  );
}

function exampleNode(c: ScreenCopy, locale: Locale): HTMLElement {
  const slot = exampleSlot();
  slot.label(c.example.title);
  slot.language(locale);
  return slot.el;
}

/** Error text: SC1 under the repository field, SC2 above the previous map with a note that it is the previous one. */
function failureText(s: AppState, c: ScreenCopy, onMap: boolean): string {
  const f = s.failure!;
  if (!onMap) return errorText(c, f.code);
  const text = f.code === 'not-found-or-private' ? c.map.notFound(f.repo) : errorText(c, f.code);
  return `${text} ${c.map.keptPrevious}`;
}

/** One error line by code. A rate limit opens the 호출 한도 패널 everywhere (diff DF31); its alert stands in here. */
function errorText(c: ScreenCopy, code: Failure['code']): string {
  return code === 'rate-limit' ? c.rateLimit.alert : c.errors[code];
}

/** Legend rows are picked under their own key, so only they open the folder tooltip. */
const LEGEND_KEY = 'lg:';

/** Folders of a line for the legend tooltip (PRD R10): the line's module paths, a split hub file under its folder. */
export function lineFolders(view: MapView, line: string): string[] {
  const l = view.draw.result.clustered.lines.find((x) => x.id === line);
  return l ? l.modules.map((m) => (m === '.' ? '/' : m.replace(/\/~/, '/').replace(/^~/, ''))) : [];
}

/** The tooltip on screen now, placed again when the page scrolls (it is fixed, so the map card never clips it). */
let shownTip: (() => void) | null = null;
let tipScroll = false;

/**
 * Hovering a line, a station or a legend row brings its line(s) forward and fades the rest (v1 behaviour); a legend
 * row also opens the tooltip with every folder of its line (S27, PRD R10, Figma 범례 툴팁 참고 189:475). Pointer
 * handling is highlight.ts's touchLatch, as on the SC1 example maps: a mouse hovers, a touch tap latches until the
 * same thing is tapped again or the finger taps outside (SYSTEM §4-13, OPEN YT-20, AC2-3). Growth snapshots pass no
 * view: they highlight the same way and open no tooltip.
 */
function attachHover(svg: SVGSVGElement, view?: MapView): HTMLElement {
  for (const path of svg.querySelectorAll<SVGPathElement>('path.ln')) {
    const hit = path.cloneNode(true) as SVGPathElement;
    hit.setAttribute('class', 'hit');
    hit.setAttribute('stroke', 'transparent');
    hit.setAttribute('stroke-width', '18');
    path.after(hit);
  }
  const focus = lineFocus(svg);
  const tip = h('div', { class: 'legend-tip', role: 'tooltip', hidden: true, 'data-key': 'legend-tip' });
  const pick = (target: EventTarget | null) => {
    const row = target instanceof Element ? target.closest('g.lg[data-line]') : null;
    return row ? `${LEGEND_KEY}${row.getAttribute('data-line')}` : lineKeyAt(target);
  };
  const place = (row: Element) => {
    const r = row.getBoundingClientRect();
    tip.style.left = '0px';
    tip.style.top = '0px';
    const t = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - t.width - 8));
    const below = r.bottom + 4;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(below + t.height > window.innerHeight ? r.top - t.height - 4 : below)}px`;
  };
  touchLatch(svg, pick, (key) => {
    const legend = key?.startsWith(LEGEND_KEY) ? key.slice(LEGEND_KEY.length) : null;
    focus.set(legend ? [legend] : key?.split(' ') ?? []);
    const row = legend ? svg.querySelector(`g.lg[data-line="${legend}"]`) : null;
    if (!row || !legend || !view) {
      tip.hidden = true;
      shownTip = null;
      return;
    }
    const c = screenCopy[tipLocale];
    const folders = lineFolders(view, legend);
    const name = view.draw.result.network.lines.find((l) => l.id === legend)?.name ?? legend;
    tip.replaceChildren(h('p', { class: 'legend-tip-title' }, c.map.folders(name, folders.length)), ...folders.map((f) => h('p', { class: 'legend-tip-folder' }, f)));
    tip.hidden = false;
    place(row);
    shownTip = () => (row.isConnected ? place(row) : (tip.hidden = true));
    if (!tipScroll) {
      tipScroll = true;
      window.addEventListener('scroll', () => shownTip?.(), { passive: true, capture: true });
    }
  });
  return tip;
}

/** Screen language of the tooltip title, set on every render. */
let tipLocale: Locale = 'ko';

/**
 * The map SVG of a view in the screen language (diff DF13, `screenSvg`), parsed once and moved between redraws so
 * hover state and parsing are not redone. A language switch parses the other language's string once.
 */
const mapNodes = new WeakMap<MapView, { locale: Locale; svg: SVGSVGElement }>();
const mapTips = new WeakMap<SVGSVGElement, HTMLElement>();
const mapZooms = new WeakMap<SVGSVGElement, ZoomControl>();
/** The map drawn last, whose zoom a theme change (DF2) or a language switch (DF13) carries over. */
let shownMap: { view: MapView; svg: SVGSVGElement } | null = null;
function mapNode(view: MapView, locale: Locale): SVGSVGElement {
  const had = mapNodes.get(view);
  let svg = had?.locale === locale ? had.svg : undefined;
  if (!svg) {
    svg = svgElement(screenSvg(view, locale));
    mapTips.set(svg, attachHover(svg, view));
    const prev = shownMap;
    const before = prev ? mapZooms.get(prev.svg) : undefined;
    const map = (v: MapView, frame: string | null) => ({ view: v, layout: v.draw.result.layout, frame: frame ?? '' });
    const kept = before && keepsZoom(map(prev!.view, before.frame), map(view, svg.getAttribute('viewBox'))) ? before.get() : undefined;
    mapZooms.set(svg, attachZoom(svg, kept));
    mapNodes.set(view, { locale, svg });
  }
  shownMap = { view, svg };
  return svg;
}

/**
 * DF2: 확대 (+), 축소 (−) and 맞춤 over the map's bottom-right corner, outside the `role="img"` box so they stay
 * buttons. They hold no state: the map's ZoomControl does, so a redraw keeps the zoom. A new map starts fitted; a
 * theme change keeps the zoom, since it keeps the layout and the frame (mapNode). At the ends a button stays
 * focusable and says so with `aria-disabled`, so keyboard focus is not dropped.
 */
function zoomBar(zoom: ZoomControl, c: ScreenCopy): HTMLElement {
  const zoomIn = h('button', { type: 'button', class: 'btn btn-secondary btn-icon', 'aria-label': c.map.zoomIn, 'data-key': 'zoom-in', onclick: () => zoom.zoomBy(ZOOM_STEP) }, icon('plus'));
  const zoomOut = h('button', { type: 'button', class: 'btn btn-secondary btn-icon', 'aria-label': c.map.zoomOut, 'data-key': 'zoom-out', onclick: () => zoom.zoomBy(1 / ZOOM_STEP) }, icon('minus'));
  const fit = h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'zoom-fit', onclick: () => zoom.fit() }, c.map.fit);
  const sync = (z: Zoom) => {
    for (const [el, end] of [[zoomIn, z.s >= MAX_ZOOM - 0.001], [zoomOut, z.s <= 1], [fit, z.s <= 1]] as const) {
      if (end) el.setAttribute('aria-disabled', 'true');
      else el.removeAttribute('aria-disabled');
    }
  };
  sync(zoom.get());
  zoom.onChange = (z) => {
    sync(z);
    shownTip?.();
  };
  return h('div', { class: 'map-zoom', role: 'group', 'aria-label': c.map.zoom, 'data-key': 'map-zoom' }, zoomIn, zoomOut, fit);
}

/**
 * Pictures of the four grid cards (DF22): the complexity card shows the nearest city's drawing, as the poster cell
 * does, in the picture style of the other three (diff DF36), whatever the map theme.
 */
const PICTURES: Record<Exclude<CardSlot, 'comparison'>, (view: MapView) => string> = {
  type: (v) => pictureSvg(pictureFor('type', typePicture(v.identity))),
  urban: (v) => pictureSvg(pictureFor('urban', v.identity.urban)),
  scale: (v) => pictureSvg(pictureFor('scale', v.identity.scale)),
  complexity: (v) => cardCityPicture(v.identity.complexity.nearest),
};

/** A drawing of the complexity row, hidden from screen readers: the name under it says what it is. */
function rowPicture(svg: string): SVGSVGElement {
  const el = svgElement(svg);
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/** This repository's thumbnail per view and map theme, drawn once (DF4). */
const thumbs = new WeakMap<MapView, Partial<Record<MapTheme, string>>>();
/**
 * This repository's drawn map at the size of a city drawing (DF4): the layout the screen shows, in the same map
 * theme, drawn without words by the strip-card renderer, so no second engine run.
 */
function mapThumb(view: MapView, theme: MapTheme): string {
  let byTheme = thumbs.get(view);
  if (!byTheme) thumbs.set(view, (byTheme = {}));
  return (byTheme[theme] ??= renderStripCard(view.draw.result.layout, {
    theme: tokens.palette.map[theme],
    lines: theme === 'night' ? tokens.palette.nightLines : tokens.palette.lines,
  }));
}

/**
 * Comparison card under the grid (ledger diff DF22 over DF4 and S29; PRD R16, R19, R20): the heading against the
 * nearest city, then five pictures in G order: the comparison cities simpler than this repository, its own map with ▲
 * under it, the more complex cities, each city named under its drawing (`complexityRow`). Last, the source of the
 * comparison table (RISKS K3, decision ledger RC7). No bar, and no name or G line: those are the complexity card's.
 */
function complexityItem(item: CardItem, view: MapView, theme: MapTheme, c: ScreenCopy): HTMLElement {
  const row = complexityRow(view.identity.complexity.g);
  const city = (id: CityId) => h('div', { class: 'city-pic', 'data-city': id }, rowPicture(cityArt(id, theme)), h('p', { class: 'city-name' }, c.identity.cities[id]));
  const here = h(
    'div',
    { class: 'city-pic city-here' },
    rowPicture(mapThumb(view, theme)),
    h('p', { class: 'city-here-mark', role: 'img', 'aria-label': c.identity.here }, c.identity.hereMark),
  );
  return h(
    'div',
    { class: 'id-item id-complexity', 'data-slot': item.slot },
    h('p', { class: 'id-value' }, item.value),
    h('div', { class: 'city-row' }, ...row.simpler.map(city), here, ...row.more.map(city)),
    h('p', { class: 'city-source' }, c.identity.metroSource),
  );
}

/**
 * The identity card (DF22): type, city, scale and complexity in a grid (2×2 from 1024px, one column under it), each a
 * picture and its texts, then the comparison card at full width. A gloss line never breaks inside a type name (diff
 * DF27, `keepNodes`); the value is the name alone, so where it is wider than the column it still breaks inside. The
 * complexity value breaks between its units, never between a count and its noun (diff DF40, `phraseNodes`).
 */
function identitySection(view: MapView, c: ScreenCopy, theme: MapTheme): HTMLElement {
  const repo = `${view.owner}/${view.name}`;
  const items = identityCard(view.identity, c, repo);
  const card = (item: CardItem, slot: Exclude<CardSlot, 'comparison'>) => {
    const pic = h('div', { class: slot === 'complexity' ? 'pic pic-city' : 'pic' });
    pic.append(svgElement(PICTURES[slot](view)));
    const value = slot === 'complexity' ? phraseNodes(item.value) : [item.value];
    return h(
      'div',
      { class: 'id-item', 'data-slot': slot },
      h('div', { class: 'pic-slot' }, pic),
      h('div', { class: 'id-text' }, h('p', { class: 'id-name' }, item.name), h('p', { class: 'id-value' }, ...value), ...item.glosses.map((g) => h('p', { class: 'id-gloss' }, ...keepNodes(g)))),
    );
  };
  return h(
    'section',
    { class: 'identity', 'aria-labelledby': 'identity-title' },
    h('h2', { id: 'identity-title' }, c.identity.title),
    h('div', { class: 'id-grid' }, ...items.flatMap((item) => (item.slot === 'comparison' ? [] : [card(item, item.slot)]))),
    ...items.filter((item) => item.slot === 'comparison').map((item) => complexityItem(item, view, theme, c)),
  );
}

function mapScreen(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  if (growthOpen(s)) return growthScreen(s, c, on);
  const view = s.view!;
  let notice: HTMLElement;
  // S27: with the load panel open its progress and error sit under its button (R2), so the column above the map
  // keeps the control notices; a build started elsewhere (a shared link) still reports here.
  if (s.busy && s.progress && !s.tokenOpen)
    notice = h('div', { class: 'notice', role: 'status' }, h('div', { class: 'progress' }, h('p', { class: 'progress-text' }, stepText(c, s.progress)), bar(s.progress)));
  else if (s.failure?.code === 'rate-limit' && !s.tokenOpen) {
    // Diff DF31: the 호출 한도 패널, with a token field inside it whose Enter retries the scope toggle or the build.
    const scope = s.limitScope;
    const retry = () => (scope ? on.scope(scope) : on.build());
    notice = h('div', { class: 'notice' }, h('div', { class: 'map-limit', 'data-slot': 'rate-limit-panel' }, limitPanel(s, c, on, s.failure.resetAt ?? null, { open: !!s.limitToken, show: () => on.mapLimitToken(), retry })));
  } else if (s.failure && !s.tokenOpen) notice = h('div', { class: 'notice' }, errorAlert(failureText(s, c, true)));
  else notice = controlsNotice(s, c);
  const repo = `${view.owner}/${view.name}`;
  const ctl = controlsOf(s);
  const area = h('div', { class: s.busy || ctl.scope ? 'map-area dim' : 'map-area', role: 'img', 'aria-label': c.map.label(repo) });
  const svg = mapNode(view, s.locale);
  // DF20: under 1024px the box takes the map's proportions at the full width (style.css `--map-ratio`).
  area.style.setProperty('--map-ratio', String(Number(svg.getAttribute('height')) / Number(svg.getAttribute('width')) || 0.75));
  area.append(svg, mapTips.get(svg)!);
  const zoom = mapZooms.get(svg)!;
  zoom.refresh();
  return h(
    'main',
    { class: 'result' },
    h(
      'div',
      { class: 'map-side' },
      notice,
      // S27 header row (PRD R8, Figma 머리 줄 152:888): repository name, then 노선도 설정 (panel folded, or under
      // 1024px where it opens the sheet), 성장 보기 and 내려받기, locked while a map loads (R4). It is a child of
      // the map column, not of the card, so it stays under the top bar past the card's end; the result line is gone.
      h(
        'div',
        { class: 'map-head', 'data-key': 'map-head' },
        h('h2', { class: 'map-name', title: repo }, repo),
        h(
          'div',
          { class: 'map-actions' },
          h(
            'button',
            { type: 'button', class: ctl.panelOpen ? 'btn btn-secondary settings-open panel-shown' : 'btn btn-secondary settings-open', 'data-key': 'controls-open', onclick: () => on.togglePanel(true) },
            c.controls.title,
          ),
          h('button', { type: 'button', class: 'btn btn-secondary', disabled: isLocked(s, 'growth'), 'data-key': 'growth-open', onclick: () => on.openGrowth() }, c.growth.open),
          h('button', { type: 'button', class: 'btn btn-primary', disabled: isLocked(s, 'download'), 'data-key': 'download', onclick: () => on.openDownload() }, c.map.download),
        ),
      ),
      h('section', { class: 'map-card' }, h('div', { class: 'map-frame' }, area, zoomBar(zoom, c))),
      identitySection(view, c, ctl.theme),
    ),
    controlsPanel(s, c, on),
  );
}

let previewCache: { svg: string; el: SVGSVGElement } | null = null;
function previewNode(svg: string): SVGSVGElement {
  if (previewCache?.svg !== svg) previewCache = { svg, el: svgElement(svg) };
  return previewCache.el;
}

function dialog(s: AppState, c: ScreenCopy, on: Handlers, env: ViewEnv): HTMLElement {
  const view = s.view!;
  const d = s.dialog!;
  const link = env.link(view);
  const preview = h('div', { class: d.poster ? 'preview' : 'preview preview-map', role: 'img', 'aria-label': c.dialog.preview });
  preview.append(previewNode(env.art(view, d)));
  const busy = d.png === 'busy';
  const toggle = h('input', {
    type: 'checkbox',
    role: 'switch',
    class: 'switch',
    checked: d.poster,
    'aria-describedby': 'poster-help',
    'data-key': 'poster',
    onchange: (e: Event) => on.poster((e.target as HTMLInputElement).checked),
  });
  const settings = h(
    'div',
    { class: 'settings' },
    h(
      'div',
      { class: 'download-group' },
      h(
        'label',
        { class: 'toggle-row' },
        h('span', { class: 'toggle-text' }, h('span', { class: 'toggle-name' }, c.dialog.poster), h('span', { class: 'toggle-help', id: 'poster-help' }, link ? c.dialog.posterHelp : c.download.posterHelpPrivate)),
        toggle,
      ),
      sizeLine(d, c, previewNode(env.art(view, d))),
      // diff DF11: the image language, the screen language until one is picked (state `setImageLocale`).
      labeledSegment(c.dialog.imageLanguage, 'image-lang', (Object.keys(localeNames) as Locale[]).map((l) => [l, localeNames[l]]), d.lang, (l) => on.imageLocale(l)),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'svg', onclick: () => on.downloadSvg() }, c.export.svg),
        h('button', { type: 'button', class: 'btn btn-primary btn-png', disabled: busy, 'data-key': 'png', onclick: () => on.downloadPng() }, busy ? c.export.pngBusy : c.export.png),
      ),
      // S32 (Figma SC5 오류 189:257, IA rule 「피드백」): the error sits under the button row, so the pressed button stays put.
      d.png === 'error' && errorAlert(c.export.pngFailed(...pngSize(previewNode(env.art(view, d))))),
    ),
    h('hr', { class: 'divider' }),
    shareBlock(view, link, d, c, on, env),
  );
  const box = h(
    'div',
    { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dialog-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'dialog-title' }, c.dialog.title), h('button', { type: 'button', class: 'btn btn-text', 'data-key': 'dialog-close', onclick: () => on.closeDialog() }, c.close)),
    h('div', { class: 'dialog-body' }, preview, settings),
  );
  return h(
    'div',
    {
      class: 'overlay',
      onclick: (e: Event) => {
        if (e.target === e.currentTarget) on.closeDialog();
      },
    },
    box,
  );
}

// ---- download dialog: size line, share link and copy, private repository (S17) ----

/** The poster size, or for the map alone the chosen aspect and the PNG size (Figma 포스터 끔 참고 105:6579). */
function sizeLine(d: DialogState, c: ScreenCopy, svg: SVGSVGElement): HTMLElement {
  if (d.poster) return h('p', { class: 'muted', 'data-key': 'size' }, c.dialog.posterSize);
  return h('p', { class: 'muted', 'data-key': 'size' }, c.download.mapSize(d.aspect, ...pngSize(svg)));
}

function infoAlert(text: string): HTMLElement {
  return h('div', { class: 'alert alert-info', role: 'note' }, h('img', { class: 'alert-icon', src: INFO_ICON, alt: '' }), h('p', {}, text));
}

/**
 * Share link field and the share buttons (Figma SC5 189:213 「공유」 189:228; IA SC5.7, SC5.8; SYSTEM §4-11): 「링크 복사」,
 * 「X에 공유」, 「Facebook에 공유」 and, when the browser has a share sheet, 「다른 앱으로 공유」, wrapping in one row 8px
 * under the field. The copy result shows after the buttons. A private repository gets only the reason there is no
 * link, no share button and no QR (Figma 비공개 저장소 참고 189:294, AC7-3).
 */
function shareBlock(view: MapView, link: string | null, d: DialogState, c: ScreenCopy, on: Handlers, env: ViewEnv): HTMLElement {
  if (link === null || view.isPrivate) return h('div', { class: 'share', 'data-key': 'private-reason' }, infoAlert(c.download.privateReason));
  const input = h('input', {
    type: 'text',
    class: 'input',
    value: link,
    readonly: true,
    'data-key': 'share-link',
    onfocus: (e: Event) => (e.target as HTMLInputElement).select(),
  });
  const status = d.copy === 'done' ? c.download.copied : d.copy === 'failed' ? c.download.copyFailed : '';
  // X and Facebook are real links (their address is readable and opens with a middle click); a plain click goes
  // through the handler, which opens a new tab.
  const shareAnchor = (key: string, href: string, label: string) =>
    h(
      'a',
      {
        class: 'btn btn-secondary',
        href,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-key': key,
        onclick: (e: Event) => {
          e.preventDefault();
          on.openShare(href);
        },
      },
      label,
    );
  const text = shareText(view, c);
  const art = env.art(view, d);
  const ready = deviceShareReady(d, art);
  return h(
    'div',
    { class: 'share' },
    field('share-link', c.dialog.shareLabel, input, c.dialog.shareHelp),
    h(
      'div',
      { class: 'share-buttons' },
      h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'copy-link', onclick: () => on.copyLink() }, c.download.copyLink),
      shareAnchor('share-x', xShareUrl(link, text), c.download.shareX),
      shareAnchor('share-facebook', facebookShareUrl(link), c.download.shareFacebook),
      // Locked until the poster PNG is made, so the click can hand the sheet a file at once (OPEN YT-21).
      env.deviceShare?.() &&
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'share-device', disabled: !ready, 'aria-busy': ready ? null : 'true', onclick: () => on.deviceShare() }, c.download.shareDevice),
      h('p', { class: d.copy === 'failed' ? 'copy-status copy-failed' : 'copy-status', role: 'status' }, status),
    ),
  );
}

/** PNG pixel size of an SVG: twice its width and height (M7). */
function pngSize(svg: SVGSVGElement): [number, number] {
  return [Number(svg.getAttribute('width')) * 2, Number(svg.getAttribute('height')) * 2];
}

/** Draws the whole screen into `root`, keeping keyboard focus on the element with the same `data-key`. */
export function render(root: HTMLElement, s: AppState, on: Handlers, env: ViewEnv): void {
  const c = screenCopy[s.locale];
  const active = document.activeElement as HTMLElement | null;
  const key = active?.dataset.key;
  const caret = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null;
  const hadDialog = root.querySelector('.dialog') !== null;
  // S25: the SC6 overlay drawn last time, and the link that opened it, where focus goes back when it closes.
  const guideOpener = root.querySelector<HTMLElement>('.guide-overlay')?.dataset.opener ?? null;
  // Lists that scroll inside the page (SC4 commit list, S30) keep their place across the redraw.
  const scrolled = [...root.querySelectorAll<HTMLElement>('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollTop] as const);

  document.documentElement.lang = s.locale;
  tipLocale = s.locale;
  const parts: Child[] = [topBar(s, c, on)];
  if (s.screen === 'map' && s.tokenOpen) parts.push(loadScrim(on));
  parts.push(s.screen === 'map' && s.view ? mapScreen(s, c, on) : firstScreen(s, c, on));
  if (s.dialog && s.view) parts.push(dialog(s, c, on, env));
  // S25: while SC6 is open everything under it is inert, so keyboard focus stays in the overlay.
  if (s.guide) {
    for (const p of parts) if (p instanceof HTMLElement) p.inert = true;
    parts.push(guideOverlay(s, c, on));
  }
  root.replaceChildren(...(parts.filter(Boolean) as Node[]));
  for (const [name, top] of scrolled) {
    const el = root.querySelector<HTMLElement>(`[data-scroll="${name}"]`);
    if (el) el.scrollTop = top;
  }
  syncTopbar(root);

  const guideTarget = s.guide && !guideOpener ? 'guide-close' : !s.guide && guideOpener ? guideOpener : null;
  const target = guideTarget ?? (s.dialog && !hadDialog ? 'dialog-close' : !s.dialog && hadDialog ? 'download' : key);
  const el = target ? root.querySelector<HTMLElement>(`[data-key="${target}"]`) : null;
  if (el && !(el as HTMLButtonElement).disabled) {
    el.focus({ preventScroll: true });
    // Only text-like inputs have a caret; a range or checkbox reports null and refuses setSelectionRange.
    if (caret && caret[0] !== null && el instanceof HTMLInputElement && el.type !== 'checkbox' && target === key) el.setSelectionRange(caret[0], caret[1]);
  }
}

/**
 * S27: the top bar's height as `--topbar-h`, where the sticky header row stops and the scrim starts (the bar takes
 * two rows under 1024px). Measured after each draw and on resize.
 */
let topbarResize = false;
function syncTopbar(root: HTMLElement): void {
  const bar = root.querySelector<HTMLElement>('.topbar');
  if (bar) document.documentElement.style.setProperty('--topbar-h', `${bar.getBoundingClientRect().height}px`);
  // DF20: where the SC2 map box starts in the page, which its height leaves out of the window height (style.css).
  const box = root.querySelector<HTMLElement>('.map-card .map-area');
  if (box) document.documentElement.style.setProperty('--map-top', `${box.getBoundingClientRect().top + window.scrollY}px`);
  if (!topbarResize && typeof window !== 'undefined') {
    topbarResize = true;
    window.addEventListener('resize', () => syncTopbar(root));
  }
}

// ---- S15: SC2 map controls (73:5785, 불러오는 중 73:6163, 오류 73:6539) and SC3 advanced settings (73:6918, 빈 상태
// 73:7392, 불러오는 중 73:7794, 오류 73:8271). The right panel is 440px: 노선도 설정, then the 고급 설정 row (IA rule 「자리」).

export interface ControlHandlers {
  preset(id: PresetId): void;
  counts(patch: { maxLines?: number; maxStations?: number }): void;
  theme(theme: MapTheme): void;
  aspect(aspect: MapAspect): void;
  togglePanel(open: boolean): void;
  toggleAdvanced(): void;
  scope(patch: { includeTests?: boolean; defaultExcludes?: boolean }): void;
  treeCheck(path: string, kind: TreeCheck): void;
  treeFolder(path: string): void;
  treeQuery(query: string): void;
}

/** Icon drawn from a Figma asset as a mask, so it takes the text colour token of its place. */
function icon(name: string, cls = ''): HTMLElement {
  return h('span', { class: `icon ${cls}`.trim(), style: `--icon: url("${asset(name)}")`, 'aria-hidden': 'true' });
}

/**
 * The notice column above the map (Figma SC3 알림 칸 189:38): control errors that are not about one tree check, a
 * scope fetch's progress, the compression notice and the files not fetched, stacked (S28, `mapNotices`).
 */
function controlsNotice(s: AppState, c: ScreenCopy): HTMLElement {
  const items = mapNotices(s).map((n) => noticeNode(n, c));
  return items.length ? h('div', { class: 'notice' }, ...items) : h('div', { class: 'notice notice-empty', role: 'status' });
}

function noticeNode(n: MapNotice, c: ScreenCopy): HTMLElement {
  if (n.kind === 'error') return errorAlert(controlErrorText(n.error, c));
  if (n.kind === 'progress')
    return h('div', { class: 'progress', role: 'status' }, h('p', { class: 'progress-text' }, c.advanced.fetching(n.done, n.total)), bar({ step: 3, done: n.done, total: n.total }));
  if (n.kind === 'unfetched') return infoAlert(c.map.unfetched(n.files));
  const note = n.note;
  return infoAlert(c.controls.compressed(ncsShown(note), note.from.maxLines, note.to.maxLines, note.from.maxStations, note.to.maxStations));
}

function controlErrorText(e: NonNullable<ControlsState['error']>, c: ScreenCopy): string {
  if (e.kind === 'need') return c.controls.need(e.need);
  if (e.kind === 'over') return c.advanced.refused(e.path, e.extra, e.remaining);
  if (e.kind === 'unfetched') return c.advanced.scopeUnfetched(e.toggle);
  return c.errors['all-excluded'];
}

/**
 * Label and segment (Figma 라벨 세그먼트 41:168): one pressed button. With `icons` a choice shows its icon alone and
 * its text becomes the button's tooltip and accessible name (diff DF41, the theme's sun and moon); every choice keeps
 * the same box, so the buttons are equally wide.
 */
function labeledSegment<T extends string>(label: string, key: string, options: [T, string][], pressed: T, pick: (v: T) => void, icons?: Partial<Record<T, string>>): HTMLElement {
  return h(
    'div',
    { class: 'control' },
    h('p', { class: 'control-label', id: `${key}-label` }, label),
    h(
      'div',
      { class: 'segment segment-control', role: 'group', 'aria-labelledby': `${key}-label` },
      ...options.map(([v, text]) => {
        const glyph = icons?.[v];
        const named = glyph ? { class: 'segment-icon', 'aria-label': text, title: text } : {};
        return h('button', { type: 'button', ...named, 'aria-pressed': String(v === pressed), 'data-key': `${key}-${v}`, onclick: () => v !== pressed && pick(v) }, glyph ? icon(glyph) : text);
      }),
    ),
  );
}

/** DF41: the theme buttons' icons, in `src/ui/assets`. */
const THEME_ICONS: Record<MapTheme, string> = { paper: 'sun', night: 'moon' };

/** Name, value and bar (Figma 슬라이더 41:158). Dragging shows the value; letting go redraws once. */
function slider(label: string, key: string, value: number, range: { min: number; max: number }, commit: (v: number) => void): HTMLElement {
  const shown = h('span', { class: 'slider-value' }, String(value));
  const fill = (v: number) => `--fill: ${Math.round(((Math.min(Math.max(v, range.min), range.max) - range.min) / (range.max - range.min)) * 1000) / 10}%`;
  const input = h('input', {
    type: 'range',
    class: 'slider',
    min: range.min,
    max: range.max,
    step: 1,
    value,
    style: fill(value),
    id: key,
    'data-key': key,
    oninput: (e: Event) => {
      const el = e.target as HTMLInputElement;
      shown.textContent = el.value;
      el.setAttribute('style', fill(Number(el.value)));
    },
    onchange: (e: Event) => commit(Number((e.target as HTMLInputElement).value)),
  });
  return h('div', { class: 'control control-slider' }, h('label', { class: 'slider-head', for: key }, h('span', {}, label), shown), input);
}

function toggleRow(name: string, help: string, key: string, checked: boolean, disabled: boolean, change: (on: boolean) => void): HTMLElement {
  return h(
    'label',
    { class: 'toggle-row' },
    h('span', { class: 'toggle-text' }, h('span', { class: 'toggle-name' }, name), h('span', { class: 'toggle-help', id: `${key}-help` }, help)),
    h('input', {
      type: 'checkbox',
      role: 'switch',
      class: 'switch',
      checked,
      disabled,
      'aria-describedby': `${key}-help`,
      'data-key': key,
      onchange: (e: Event) => change((e.target as HTMLInputElement).checked),
    }),
  );
}

function check(label: string, key: string, checked: boolean, change: () => void): HTMLElement {
  return h('input', { type: 'checkbox', class: 'check', checked, 'aria-label': label, 'data-key': key, onchange: () => change() });
}

function treeRow(r: TreeRow, c: ScreenCopy, on: Handlers): HTMLElement {
  const name = r.folder
    ? h(
        'button',
        { type: 'button', class: 'tree-name tree-folder', 'aria-expanded': String(r.open), 'data-key': `tree-open-${r.path}`, onclick: () => on.treeFolder(r.path) },
        icon(r.open ? 'folder-open' : 'folder-closed'),
        h('span', {}, r.name),
      )
    : h('span', { class: 'tree-name' }, icon('file'), h('span', {}, r.name));
  return h(
    'li',
    { class: 'tree-row', style: `padding-left: ${4 + r.depth * 18}px`, 'data-path': r.path },
    name,
    r.stations !== null && h('span', { class: 'tree-count' }, c.advanced.stations(r.stations)),
    h('span', { class: 'tree-cell' }, check(c.advanced.includePath(r.path), `tree-in-${r.path}`, r.include, () => on.treeCheck(r.path, 'include'))),
    h('span', { class: 'tree-cell' }, check(c.advanced.excludePath(r.path), `tree-ex-${r.path}`, r.exclude, () => on.treeCheck(r.path, 'exclude'))),
  );
}

function advancedSection(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const view = s.view!;
  const ctl = controlsOf(s);
  const busy = ctl.scope !== null;
  // While a scope toggle fetches, its progress sits in the notice column above the map (Figma 189:99); the count stays.
  const count = h('p', { class: 'muted', role: 'status' }, c.advanced.analyzed(resultCounts(view).files));
  const rows = treeRows(view, ctl);
  const search = h('input', {
    type: 'search',
    class: 'search-input',
    value: ctl.treeQuery,
    placeholder: c.advanced.search,
    'aria-label': c.advanced.search,
    autocomplete: 'off',
    spellcheck: 'false',
    'data-key': 'tree-search',
    oninput: (e: Event) => on.treeQuery((e.target as HTMLInputElement).value),
  });
  const treeError = ctl.error && ctl.error.kind !== 'need' && ctl.error.kind !== 'unfetched' ? errorAlert(controlErrorText(ctl.error, c)) : null;
  return h(
    'div',
    { class: 'advanced', id: 'advanced-body' },
    h('p', { class: 'control-label' }, c.advanced.scope),
    toggleRow(c.advanced.tests, c.advanced.testsHelp, 'scope-tests', ctl.includeTests, busy, (v) => on.scope({ includeTests: v })),
    toggleRow(c.advanced.defaults, c.advanced.defaultsHelp, 'scope-defaults', ctl.defaultExcludes, busy, (v) => on.scope({ defaultExcludes: v })),
    h('div', { class: 'scope-count' }, count),
    h('hr', { class: 'rule' }),
    h('p', { class: 'control-label' }, c.advanced.tree),
    h('label', { class: 'search' }, icon('search'), search),
    h('p', { class: 'muted', 'data-key': 'excluded-files' }, c.advanced.excluded(excludedFiles(view))),
    treeError,
    h('div', { class: 'tree-head', 'aria-hidden': 'true' }, h('span', { class: 'tree-head-name' }, c.advanced.name), h('span', { class: 'tree-cell' }, c.advanced.include), h('span', { class: 'tree-cell' }, c.advanced.exclude)),
    rows.length
      ? h('ul', { class: busy ? 'tree busy' : 'tree', inert: busy }, ...rows.map((r) => treeRow(r, c, on)))
      : h('p', { class: 'tree-empty' }, c.advanced.noMatch(ctl.treeQuery.trim())),
  );
}

function controlsPanel(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement | null {
  const ctl = controlsOf(s);
  if (!ctl.panelOpen && !ctl.sheetOpen) return null;
  const k = ctl.counts;
  // S27: the same panel is the right panel from 1024px (`panel-open`) and the bottom sheet under it (`sheet-open`,
  // PRD R11, Figma 노선도 설정 시트 360 참고 189:488); the stylesheet shows the one the width calls for.
  const cls = ['panel', s.busy && 'busy', ctl.panelOpen && 'panel-open', ctl.sheetOpen && 'sheet-open'].filter(Boolean).join(' ');
  return h(
    'aside',
    { class: cls, 'aria-labelledby': 'controls-title', inert: s.busy },
    h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    h('div', { class: 'panel-head' }, h('h2', { id: 'controls-title' }, c.controls.title), h('button', { type: 'button', class: 'btn btn-text', 'data-key': 'controls-close', onclick: () => on.togglePanel(false) }, c.close)),
    h(
      'div',
      { class: 'panel-body' },
      h(
        'div',
        { class: 'controls' },
        labeledSegment(c.preset.label, 'preset', (Object.keys(c.preset.names) as PresetId[]).map((id) => [id, c.preset.names[id]]), ctl.preset, (id) => on.preset(id)),
        slider(c.controls.lines, 'lines', k.maxLines, LINES_RANGE, (v) => on.counts({ maxLines: v })),
        slider(c.controls.stations, 'stations', k.maxStations, STATIONS_RANGE, (v) => on.counts({ maxStations: v })),
        h(
          'div',
          { class: 'control-row' },
          labeledSegment(c.controls.theme, 'theme', (['paper', 'night'] as MapTheme[]).map((t) => [t, c.controls.themes[t]]), ctl.theme, (t) => on.theme(t), THEME_ICONS),
          labeledSegment(c.controls.aspect, 'aspect', (['auto', 'landscape', 'square'] as MapAspect[]).map((a) => [a, c.download.aspects[a]]), ctl.aspect, (a) => on.aspect(a)),
        ),
      ),
      h(
        'button',
        { type: 'button', class: 'expand-row', 'aria-expanded': String(ctl.advancedOpen), 'aria-controls': 'advanced-body', 'data-key': 'advanced', onclick: () => on.toggleAdvanced() },
        icon('arrow', ctl.advancedOpen ? 'icon-open' : ''),
        h('span', {}, c.advanced.title),
      ),
      ctl.advancedOpen && advancedSection(s, c, on),
    ),
  );
}

// ---- SC4 growth view (S16, S30): Figma SC4 성장 보기 189:169, 빈 상태 189:513, 불러오는 중 189:558, 오류 189:603 ----

export interface GrowthHandlers {
  openGrowth(): void;
  closeGrowth(): void;
  /** 시점 노선도 만들기, and 다시 시도 after a stop or failure: the same picked commits. */
  buildGrowth(): void;
  growthIndex(index: number): void;
  /** A commit row pressed in the picker. */
  pickCommit(sha: string): void;
  /** 「더 보기」, and 다시 시도 after the commit list failed. */
  moreCommits(): void;
  /** S31: 「토큰 넣기」 in the SC4 호출 한도 패널 opens its token field and moves focus there. */
  growthToken(): void;
}

/**
 * Snapshot maps in the screen language (diff DF19, `snapshotSvg`), parsed once each per language and moved between
 * redraws like the main map. A language switch draws the snapshot again from its layout; the series stays.
 */
const snapshotNodes = new WeakMap<Snapshot, Partial<Record<Locale, SVGSVGElement>>>();
function snapshotNode(snapshot: Snapshot, locale: Locale): SVGSVGElement {
  let byLocale = snapshotNodes.get(snapshot);
  if (!byLocale) snapshotNodes.set(snapshot, (byLocale = {}));
  let svg = byLocale[locale];
  if (!svg) {
    svg = byLocale[locale] = svgElement(snapshotSvg(snapshot, locale));
    attachHover(svg);
  }
  return svg;
}

const retryButton = (key: string, label: string, onclick: () => void) => h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': key, onclick }, label);

/**
 * The notice slot above the growth card (Figma 알림 칸 189:561, 189:606): progress, a stop with what was made, or an
 * error, each with 다시 시도. A rate limit (a stop, a failed build or a failed commit list) shows the 호출 한도 패널 in
 * `.growth-limit` (S31, R26); 다시 시도 stays and takes the same picks and blob cache (SYSTEM §4-7 v3).
 */
function growthNotice(s: AppState, m: GrowthModel, c: ScreenCopy, on: Handlers): HTMLElement | null {
  const n = m.notice;
  if (!n) return null;
  const limit = noticeLimit(n);
  if (limit !== undefined) {
    const list = n.kind === 'list';
    const retry = () => (list ? on.moreCommits() : on.buildGrowth());
    return h(
      'div',
      { class: 'growth-notice growth-stop' },
      h('div', { class: 'growth-limit', 'data-slot': 'rate-limit-panel' }, limitPanel(s, c, on, limit, { open: !!s.growth?.limitToken, show: () => on.growthToken(), retry })),
      n.kind === 'stopped' && h('p', { class: 'muted' }, c.growth.stopped(n.code, n.picked, n.made)),
      retryButton(list ? 'growth-list-retry' : 'growth-retry', c.growth.retry, retry),
    );
  }
  if (n.kind === 'progress') {
    const share = n.total > 0 ? Math.min(1, n.done / n.total) : 0;
    return h(
      'div',
      { class: 'growth-notice', role: 'status' },
      h(
        'div',
        { class: 'progress' },
        h('p', { class: 'progress-text' }, c.growth.building(n.done, n.total)),
        h('div', { class: 'bar' }, h('div', { class: 'bar-fill', style: `width: ${Math.round(share * 1000) / 10}%` })),
      ),
    );
  }
  if (n.kind === 'stopped') {
    return h(
      'div',
      { class: 'growth-notice growth-stop' },
      h('div', { class: 'growth-limit', 'data-slot': 'rate-limit-panel' }, errorAlert(errorText(c, n.code))),
      h('p', { class: 'muted' }, c.growth.stopped(n.code, n.picked, n.made)),
      retryButton('growth-retry', c.growth.retry, () => on.buildGrowth()),
    );
  }
  const list = n.kind === 'list';
  return h(
    'div',
    { class: 'growth-notice growth-alert-row' },
    errorAlert(errorText(c, n.failure.code)),
    retryButton(list ? 'growth-list-retry' : 'growth-retry', c.growth.retry, () => (list ? on.moreCommits() : on.buildGrowth())),
  );
}

/** The slider (SC4.5): a dot per snapshot over the rail, a range input on top for pointer and keys. */
function growthSlider(m: GrowthModel, c: ScreenCopy, on: Handlers): HTMLElement {
  const total = m.dots.length;
  const track = h(
    'div',
    { class: 'growth-track' },
    h('div', { class: 'growth-rail' }),
    h('div', { class: 'growth-dots', 'aria-hidden': 'true' }, ...m.dots.map((d) => h('span', { class: 'growth-dot', 'data-state': d }))),
  );
  if (m.stops.length) {
    const stop = m.stops[m.index];
    track.append(
      h('input', {
        type: 'range',
        class: 'growth-range',
        min: 0,
        max: Math.max(0, total - 1),
        step: 1,
        value: m.missing + m.index,
        'aria-label': c.growth.slider,
        'aria-valuetext': `${stop.label}, ${c.growth.position(m.missing + m.index + 1, total)}`,
        'data-key': 'growth-slider',
        oninput: (e: Event) => {
          const el = e.target as HTMLInputElement;
          const index = Number(el.value) - m.missing;
          // A placeholder is not a stop: the thumb goes back to the oldest stop made.
          if (index < 0) el.value = String(m.missing);
          on.growthIndex(Math.max(0, index));
        },
      }),
    );
  }
  // The ends name the first and last commit dates (Figma 끝 이름 189:581).
  const first = m.missing === 0 ? m.stops[0]?.date.slice(0, 10) : undefined;
  const last = m.stops[m.stops.length - 1]?.date.slice(0, 10);
  return h(
    'div',
    { class: 'growth-slider' },
    h(
      'div',
      { class: 'growth-slider-head' },
      h('p', { class: 'growth-slider-label' }, c.growth.slider),
      m.stops.length ? h('p', { class: 'muted' }, c.growth.position(m.missing + m.index + 1, total)) : null,
    ),
    track,
    h('div', { class: 'growth-ends' }, h('p', {}, first ?? ''), h('p', {}, last ?? '')),
  );
}

/** Commit message, snapshot name and the change from the snapshot before (SC4.3, Figma 시점 정보 189:567). */
function growthInfo(m: GrowthModel, c: ScreenCopy): HTMLElement | null {
  const stop = m.stops[m.index];
  const line = snapshotLine(m.stops, m.index);
  if (!stop || !line) return null;
  return h(
    'div',
    { class: 'growth-info' },
    h('p', { class: 'growth-label', title: stop.message }, stop.message),
    h('p', { class: 'muted' }, stop.label),
    h('p', { class: 'muted' }, line.kind === 'change' ? c.growth.change(line.files, line.stations) : c.growth.counts(line.files, line.stations)),
  );
}

/** The growth card (Figma 성장 카드 189:564): the empty text, or the map of the selected snapshot with its slider. */
function growthCard(g: GrowthState, m: GrowthModel, c: ScreenCopy, on: Handlers, locale: Locale): HTMLElement {
  const head = h(
    'div',
    { class: 'panel-head' },
    h('h2', { id: 'growth-title' }, c.growth.title),
    h('button', { type: 'button', class: 'btn btn-text', 'data-key': 'growth-close', onclick: () => on.closeGrowth() }, c.growth.back),
  );
  let body: HTMLElement;
  if (m.empty) {
    body = h('div', { class: 'growth-body' }, h('p', { class: 'muted' }, m.empty === 'pick' ? c.growth.emptyPick : c.growth.emptyDrawable(0)));
  } else if (!m.stops.length && !g.busy) {
    // Stopped before any snapshot, or failed: the notice above says what happened.
    body = h('div', { class: 'growth-body growth-body-none' });
  } else {
    const stop = m.stops[m.index];
    const area = h('div', { class: 'map-area growth-map', role: 'img', 'aria-label': stop ? c.growth.map(stop.label) : c.growth.title });
    // The first build has no snapshot to show yet: the box keeps its place until the series lands.
    if (stop) area.append(snapshotNode(stop, locale));
    const caption = [c.growth.auto, m.skipped.length ? c.growth.skipped(m.skipped) : ''].filter(Boolean).join(' ');
    body = h(
      'div',
      { class: 'growth-body' },
      growthInfo(m, c),
      area,
      growthSlider(m, c, on),
      h(
        'div',
        { class: 'growth-foot' },
        h(
          'div',
          { class: 'btn-group' },
          h('button', { type: 'button', class: 'btn btn-secondary', disabled: m.index <= 0, 'data-key': 'growth-prev', onclick: () => on.growthIndex(m.index - 1) }, c.growth.prev),
          h(
            'button',
            { type: 'button', class: 'btn btn-secondary', disabled: m.index < 0 || m.index >= m.stops.length - 1, 'data-key': 'growth-next', onclick: () => on.growthIndex(m.index + 1) },
            c.growth.next,
          ),
        ),
        h('p', { class: 'growth-caption muted' }, caption),
      ),
    );
  }
  return h('section', { class: m.dim ? 'growth-card dim' : 'growth-card', 'aria-labelledby': 'growth-title' }, head, body);
}

/**
 * The commit picker (Figma 커밋 고르기 189:589, 커밋 줄 188:5070): it never closes. Rows are the stacked commit pages;
 * at 12 picked the other rows lock, and below 2 「시점 노선도 만들기」 is locked (PRD R24, R25, AC5-1).
 */
function commitPicker(g: GrowthState, m: GrowthModel, c: ScreenCopy, on: Handlers): HTMLElement {
  const rows = commitRows(g);
  const chosen = new Set(g.picked);
  const full = g.picked.length >= SNAPSHOT_CAP;
  const list = h(
    'ul',
    { class: m.dim ? 'growth-commits dim' : 'growth-commits', 'data-scroll': 'growth-commits' },
    ...rows.map((row) => {
      const picked = chosen.has(row.sha);
      return h(
        'li',
        {},
        h(
          'label',
          { class: 'growth-commit' },
          h('input', {
            type: 'checkbox',
            class: 'check',
            checked: picked,
            disabled: g.busy || (full && !picked),
            'data-key': `growth-pick-${row.sha}`,
            onchange: () => on.pickCommit(row.sha),
          }),
          h(
            'span',
            { class: 'growth-commit-text' },
            h('span', { class: 'growth-commit-message', title: row.message }, row.message),
            h('span', { class: 'growth-commit-meta' }, c.growth.commitMeta(row.author, row.date.slice(0, 10))),
          ),
        ),
      );
    }),
  );
  return h(
    'aside',
    { class: 'growth-picker', 'aria-labelledby': 'growth-picker-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'growth-picker-title' }, c.growth.pickerTitle)),
    h(
      'div',
      { class: 'growth-picker-body' },
      h('p', { class: 'help' }, c.growth.pickerHelp),
      h('p', { class: 'growth-picked', 'aria-live': 'polite' }, c.growth.picked(g.picked.length)),
      rows.length ? list : null,
      g.listBusy && h('p', { class: 'muted', role: 'status' }, c.growth.listLoading),
      growthHasMore(g) &&
        h('button', { type: 'button', class: 'btn btn-text growth-more', disabled: g.listBusy || g.busy, 'data-key': 'growth-more', onclick: () => on.moreCommits() }, c.growth.more),
      h(
        'button',
        { type: 'button', class: 'btn btn-primary growth-build', disabled: !canBuildGrowth(g), 'data-key': 'growth-build', onclick: () => on.buildGrowth() },
        g.busy ? c.growth.buildBusy : c.growth.build,
      ),
    ),
  );
}

function growthScreen(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const g = s.growth as GrowthState;
  const m = growthModel(g);
  return h(
    'main',
    { class: 'growth-page' },
    h('div', { class: 'growth-main' }, growthNotice(s, m, c, on), growthCard(g, m, c, on, s.locale)),
    commitPicker(g, m, c, on),
  );
}
