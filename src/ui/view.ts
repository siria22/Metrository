// Drawing functions (SYSTEM §4-9): the whole screen is drawn again from AppState on every change.
// Layout follows the Figma frames SC1 첫 화면 73:5220 (불러오는 중 73:5404, 오류 73:5594), SC2 노선도 73:5785
// (73:6163, 73:6539) and SC5 내려받기 73:9458 (73:9609, 73:9760) at desktop width. Text comes from screenCopy only.
import { localeNames, screenCopy, type Locale, type ScreenCopy } from '../design/copy';
import { pictureFor } from '../design/pictures';
import { progressShare, resultCounts, type AppState, type DialogState, type MapView, type Progress } from './state';
import { identityCard, type CardSlot } from './card';
import { complexitySvg, pictureSvg } from './picture';
import { exampleSlot } from './examples';
import { lineFocus, lineKeyAt, touchLatch } from './highlight';
import { attachZoom } from './zoom';
import { LINES_RANGE, STATIONS_RANGE, controlsOf, ncsShown, treeRows, type ControlsState, type MapTheme, type TreeCheck, type TreeRow } from './controls';
import { excludedFiles, mapNotices, type MapNotice } from './controls';
import type { PresetId } from '../design/presets';
import type { MapAspect } from '../render/render';
import { clockOf, growthModel, growthOpen, snapshotCounts, snapshotDay, type GrowthModel, type GrowthState } from './state';
import { isLocked } from './state';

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
  downloadSvg(): void;
  downloadPng(): void;
  /** 「링크 복사」 in the dialog (S17). */
  copyLink(): void;
  /** S25: opens the SC6 token guide; `opener` is the `data-key` of the link pressed, focused again on close. */
  openGuide(opener: string): void;
  closeGuide(): void;
}

export interface ViewEnv {
  /** Share link of the map, null for a private repository. */
  link(view: MapView): string | null;
  /** SVG of the dialog preview, the same string the downloads save. */
  art(view: MapView, dialog: DialogState): string;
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
  const brand = h('button', { type: 'button', class: 'brand', 'data-key': 'brand', onclick: () => on.home() }, logo(), h('span', {}, c.brand));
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
    // Three hand-written example maps, the next every six seconds (PRD R5-R7, SYSTEM §4-12, src/ui/examples.ts).
    h('div', { class: 'first-side' }, exampleNode(c)),
  );
}

/** 「토큰은 어떻게 발급받나요?」: a text button that opens SC6 and gets focus back when it closes (R3). */
function guideLink(c: ScreenCopy, on: Handlers, key: string, disabled = false): HTMLElement {
  return h('button', { type: 'button', class: 'link-btn', disabled, 'aria-haspopup': 'dialog', 'data-key': key, onclick: () => on.openGuide(key) }, c.form.guideLink);
}

/**
 * The slot under 노선도 만들기 (R2): the four steps with the bar while loading, else the error. A token error
 * carries the guide link (Figma 189:393, AC1-2). The rate-limit panel (R26) takes this slot in S31.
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
  if (s.failure)
    return h(
      'div',
      { class: 'notice-first', 'data-key': 'first-notice' },
      errorAlert(failureText(s, c, false)),
      s.failure.code === 'bad-token' && guideLink(c, on, 'guide-open-error'),
    );
  return h('div', { class: 'notice-first notice-empty', role: 'status', 'data-key': 'first-notice' });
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

function exampleNode(c: ScreenCopy): HTMLElement {
  const slot = exampleSlot();
  slot.label(c.example.title);
  return slot.el;
}

/** Error text: SC1 under the repository field, SC2 above the previous map with a note that it is the previous one. */
function failureText(s: AppState, c: ScreenCopy, onMap: boolean): string {
  const f = s.failure!;
  if (!onMap) return c.errors[f.code];
  const text = f.code === 'not-found-or-private' ? c.map.notFound(f.repo) : c.errors[f.code];
  return `${text} ${c.map.keptPrevious}`;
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

/** The map SVG of a view, parsed once and moved between redraws so hover state and parsing are not redone. */
const mapNodes = new WeakMap<MapView, SVGSVGElement>();
const mapTips = new WeakMap<SVGSVGElement, HTMLElement>();
function mapNode(view: MapView): SVGSVGElement {
  let svg = mapNodes.get(view);
  if (!svg) {
    svg = svgElement(view.draw.result.svg);
    mapTips.set(svg, attachHover(svg, view));
    attachZoom(svg);
    mapNodes.set(view, svg);
  }
  return svg;
}

const PICTURES: Record<CardSlot, (view: MapView, c: ScreenCopy) => string> = {
  type: (v) => pictureSvg(pictureFor('type', v.identity.archetype.primary)),
  urban: (v) => pictureSvg(pictureFor('urban', v.identity.urban)),
  scale: (v) => pictureSvg(pictureFor('scale', v.identity.scale)),
  complexity: (v, c) => complexitySvg(v.identity.ncs, c.identity.low, c.identity.high),
};

function identitySection(view: MapView, c: ScreenCopy): HTMLElement {
  return h(
    'section',
    { class: 'identity', 'aria-labelledby': 'identity-title' },
    h('h2', { id: 'identity-title' }, c.identity.title),
    ...identityCard(view.identity, c).map((item) => {
      const pic = h('div', { class: 'pic' });
      pic.append(svgElement(PICTURES[item.slot](view, c)));
      return h(
        'div',
        { class: 'id-item', 'data-slot': item.slot },
        h('div', { class: 'pic-slot' }, pic),
        h('div', { class: 'id-text' }, h('p', { class: 'id-name' }, item.name), h('p', { class: 'id-value' }, item.value), ...item.glosses.map((g) => h('p', { class: 'id-gloss' }, g))),
      );
    }),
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
  else if (s.failure && !s.tokenOpen) notice = h('div', { class: 'notice' }, errorAlert(failureText(s, c, true)));
  else notice = controlsNotice(s, c);
  const repo = `${view.owner}/${view.name}`;
  const ctl = controlsOf(s);
  const area = h('div', { class: s.busy || ctl.scope ? 'map-area dim' : 'map-area', role: 'img', 'aria-label': c.map.label(repo) });
  const svg = mapNode(view);
  area.append(svg, mapTips.get(svg)!);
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
      h('section', { class: 'map-card' }, area),
      identitySection(view, c),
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
      h('p', { class: 'muted' }, c.dialog.englishNote),
      d.png === 'error' && errorAlert(c.export.pngFailed(...pngSize(previewNode(env.art(view, d))))),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'svg', onclick: () => on.downloadSvg() }, c.export.svg),
        h('button', { type: 'button', class: 'btn btn-primary btn-png', disabled: busy, 'data-key': 'png', onclick: () => on.downloadPng() }, busy ? c.export.pngBusy : c.export.png),
      ),
    ),
    h('hr', { class: 'divider' }),
    shareBlock(link, d, c, on),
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
 * Share link field with 「링크 복사」 (IA SC5.8), or for a private repository the reason there is no link and no
 * QR (Figma 비공개 저장소 참고 105:6296, AC1-2). The copy result shows beside the button, so nothing moves.
 */
function shareBlock(link: string | null, d: DialogState, c: ScreenCopy, on: Handlers): HTMLElement {
  if (link === null) return h('div', { class: 'share', 'data-key': 'private-reason' }, infoAlert(c.download.privateReason));
  const input = h('input', {
    type: 'text',
    class: 'input',
    value: link,
    readonly: true,
    'data-key': 'share-link',
    onfocus: (e: Event) => (e.target as HTMLInputElement).select(),
  });
  const status = d.copy === 'done' ? c.download.copied : d.copy === 'failed' ? c.download.copyFailed : '';
  return h(
    'div',
    { class: 'share' },
    field('share-link', c.dialog.shareLabel, input, c.dialog.shareHelp),
    h(
      'div',
      { class: 'copy-row' },
      h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'copy-link', onclick: () => on.copyLink() }, c.download.copyLink),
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
  if (!topbarResize && typeof window !== 'undefined') {
    topbarResize = true;
    window.addEventListener('resize', () => syncTopbar(root));
  }
}

// ---- S15: SC2 map controls (73:5785, 불러오는 중 73:6163, 오류 73:6539) and SC3 advanced settings (73:6918, 빈 상태
// 73:7392, 불러오는 중 73:7794, 오류 73:8271). The right panel is 440px: 노선도 조절, then the 고급 설정 row (IA rule 「자리」).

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

/** Label and segment (Figma 라벨 세그먼트 41:168): one pressed button. */
function labeledSegment<T extends string>(label: string, key: string, options: [T, string][], pressed: T, pick: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'control' },
    h('p', { class: 'control-label', id: `${key}-label` }, label),
    h(
      'div',
      { class: 'segment segment-control', role: 'group', 'aria-labelledby': `${key}-label` },
      ...options.map(([v, text]) =>
        h('button', { type: 'button', 'aria-pressed': String(v === pressed), 'data-key': `${key}-${v}`, onclick: () => v !== pressed && pick(v) }, text),
      ),
    ),
  );
}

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
          labeledSegment(c.controls.theme, 'theme', (['paper', 'night'] as MapTheme[]).map((t) => [t, c.controls.themes[t]]), ctl.theme, (t) => on.theme(t)),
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

// ---- SC4 growth view (S16): Figma SC4 성장 보기 73:8752, 빈 상태 73:8965, 불러오는 중 73:9019, 오류 73:9236 ----

export interface GrowthHandlers {
  openGrowth(): void;
  closeGrowth(): void;
  retryGrowth(): void;
  growthIndex(index: number): void;
}

/** Snapshot maps, parsed once each and moved between redraws like the main map. */
const snapshotNodes = new WeakMap<object, SVGSVGElement>();
function snapshotNode(snapshot: { svg: string }): SVGSVGElement {
  let svg = snapshotNodes.get(snapshot);
  if (!svg) {
    svg = svgElement(snapshot.svg);
    attachHover(svg);
    snapshotNodes.set(snapshot, svg);
  }
  return svg;
}

/** The notice above the growth card: progress, or an error with 다시 시도 (Figma 73:9022, 73:9239). */
function growthNotice(m: GrowthModel, c: ScreenCopy, on: Handlers): HTMLElement | null {
  const n = m.notice;
  if (!n) return null;
  if (n.kind === 'progress') {
    const text = n.total > 0 ? c.growth.building(n.done, n.total) : c.growth.starting;
    const share = n.total > 0 ? Math.min(1, n.done / n.total) : 0;
    return h(
      'div',
      { class: 'growth-notice', role: 'status' },
      h('div', { class: 'progress' }, h('p', { class: 'progress-text' }, text), h('div', { class: 'bar' }, h('div', { class: 'bar-fill', style: `width: ${Math.round(share * 1000) / 10}%` }))),
    );
  }
  const text =
    n.kind === 'stopped' ? c.growth.stopped(n.code, n.made, n.rest, n.resetAt === null ? null : clockOf(n.resetAt)) : c.errors[n.failure.code];
  return h(
    'div',
    { class: 'growth-notice growth-alert-row' },
    errorAlert(text),
    h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'growth-retry', onclick: () => on.retryGrowth() }, c.growth.retry),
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
  const first = m.missing === 0 ? m.stops[0]?.label : undefined;
  const last = m.stops[m.stops.length - 1]?.label;
  return h(
    'div',
    { class: m.dim ? 'growth-slider dim' : 'growth-slider' },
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

/** Label, date and change from the snapshot before (SC4.3). */
function growthInfo(m: GrowthModel, c: ScreenCopy): HTMLElement | null {
  const stop = m.stops[m.index];
  if (!stop) return null;
  const now = snapshotCounts(stop);
  const before = m.index > 0 ? snapshotCounts(m.stops[m.index - 1]) : null;
  const day = snapshotDay(stop);
  return h(
    'div',
    { class: 'growth-info' },
    h('p', { class: 'growth-label' }, stop.label),
    day && h('p', { class: 'muted' }, day),
    h('p', { class: 'muted' }, before ? c.growth.change(now.files - before.files, now.stations - before.stations) : c.growth.counts(now.files, now.stations)),
  );
}

function growthCaption(m: GrowthModel, c: ScreenCopy): string {
  const parts: string[] = [];
  if (m.basis) parts.push(c.growth.basis(m.basis.mode, m.basis.points, m.basis.cap));
  if (m.skipped.length) parts.push(c.growth.skipped(m.skipped));
  return parts.join(' ');
}

function growthScreen(s: AppState, c: ScreenCopy, on: Handlers): HTMLElement {
  const g = s.growth as GrowthState;
  const m = growthModel(g);
  const head = h(
    'div',
    { class: 'panel-head' },
    h('h2', { id: 'growth-title' }, c.growth.title),
    h('button', { type: 'button', class: 'btn btn-text', 'data-key': 'growth-close', onclick: () => on.closeGrowth() }, c.growth.back),
  );
  let body: HTMLElement;
  if (m.empty) {
    body = h(
      'div',
      { class: 'growth-body' },
      h('h3', { class: 'growth-empty-title' }, c.growth.emptyTitle),
      h('p', { class: 'muted' }, m.empty.monthly ? c.growth.emptyMonthly : c.growth.emptyDrawable(m.empty.drawable)),
    );
  } else if (!m.stops.length && !g.busy) {
    // Stopped before any snapshot, or failed: the notice above says what happened.
    body = h('div', { class: 'growth-body growth-body-none' });
  } else {
    const stop = m.stops[m.index];
    const area = h('div', { class: m.dim ? 'map-area growth-map dim' : 'map-area growth-map', role: 'img', 'aria-label': c.growth.map(stop?.label ?? `${g.view.owner}/${g.view.name}`) });
    // While the first series is being built the newest snapshot is the main map (SYSTEM §4-7), so it stands in.
    area.append(stop ? snapshotNode(stop) : mapNode(g.view));
    const caption = growthCaption(m, c);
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
        caption && h('p', { class: 'growth-caption muted' }, caption),
      ),
    );
  }
  return h(
    'main',
    { class: 'growth-page' },
    growthNotice(m, c, on),
    h('section', { class: 'growth-card', 'aria-labelledby': 'growth-title' }, head, body),
  );
}
