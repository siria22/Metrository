// Loaded after src/ui/main.ts by tests/browser/s27.slow.ts only. Drives the real app page and posts what it measured
// to /__s27_result. Mode from `?s27=`: `head` (AC2-1 header row: name and buttons, stuck under the top bar at the
// page bottom, no result line; CASES C-3, D-1), `load` (AC2-2 load panel: fields, scrim, a held answer locks the panel
// and the header buttons, unlock after the map and after a failure; CASES C-4 to C-7), `tip` (AC2-3 legend tooltip by
// mouse and by touch; CASES D-3), `sheet` (AC2-4 the settings sheet under 1024px; CASES D-4, D-5) or `version`
// (diff DF33: the version label right of the brand, on the map screen and back on the first screen, on one row).
type Measured = Record<string, unknown>;
export {};

const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | null | undefined | false, what: string, ms = 30000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await wait(30);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const $ = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel);
const $$ = <E extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<E>(sel)];
const box = (el: Element | null) => {
  const r = el?.getBoundingClientRect();
  return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
};
const shown = (el: Element | null) => !!el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
const disabled = (sel: string) => {
  const el = $<HTMLButtonElement | HTMLInputElement>(sel);
  return !!el && (el.disabled || el.getAttribute('aria-disabled') === 'true');
};
const hold = () => (window as unknown as { __s25HoldOn: () => void }).__s25HoldOn();
const release = () => (window as unknown as { __s25Release: () => void }).__s25Release();
/** Asks the test for a screenshot (S27_SHOT=<folder>); a no-op otherwise. */
const shot = (name: string) => fetch(`/__s27_shot?name=${name}`, { method: 'POST' });

function type(sel: string, value: string): void {
  const el = $<HTMLInputElement>(sel)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const click = (key: string) => $<HTMLElement>(`[data-key="${key}"]`)!.click();
/** The input a visible label names. */
const byLabel = (text: string) => {
  const label = $$<HTMLLabelElement>('label').find((l) => l.textContent?.trim() === text && shown(l));
  return label ? $<HTMLInputElement>(`#${label.htmlFor}`) : null;
};
const buttonNamed = (root: Element, text: string) => [...root.querySelectorAll<HTMLElement>('button, a')].filter((b) => b.textContent?.trim() === text && shown(b));

/** CASES C-3: the top bar has 다른 저장소 불러오기, no address field and no 「토큰」 button. */
function topBar(): Measured {
  const bar = $('.topbar')!;
  return {
    inputs: [...bar.querySelectorAll('input')].filter((i) => !i.closest('.load-panel')).length,
    token: buttonNamed(bar, '토큰').length,
    load: buttonNamed(bar, '다른 저장소 불러오기').length,
    height: bar.getBoundingClientRect().height,
  };
}

async function head(r: Measured): Promise<void> {
  await until(() => $('.map-area svg') && !$('.notice .progress'), 'map');
  await wait(300);
  r.top = topBar();
  const hd = $('.map-head')!;
  const grow = hd.querySelector('[data-key="growth-open"]');
  const down = hd.querySelector('[data-key="download"]');
  r.head = {
    name: hd.querySelector('.map-name')?.textContent,
    growth: grow?.textContent,
    download: down?.textContent,
    order: box(grow)!.right < box(down)!.left,
    sameRow: innerWidth < 1024 || Math.abs(box(grow)!.top - box(hd.querySelector('.map-name'))!.top) < 20,
    settingsShown: shown(hd.querySelector('[data-key="controls-open"]')),
  };
  r.resultText = (document.body.textContent?.match(/개를 분석해/g) ?? []).length;
  r.resultLine = $$('.result-line, .card-foot').length;
  await shot(`head-${innerWidth}`);
  // D-1a: at the bottom of the page the header row sits right under the top bar.
  window.scrollTo(0, document.documentElement.scrollHeight);
  await wait(300);
  r.scrolled = { y: scrollY, max: document.documentElement.scrollHeight - innerHeight, headTop: box(hd)!.top, barBottom: box($('.topbar'))!.bottom };
  await shot(`head-bottom-${innerWidth}`);
  window.scrollTo(0, 0);
  await wait(100);
  if (innerWidth >= 1024) {
    // Folding the right panel puts 노선도 설정 in the header row first (Figma 189:480).
    click('controls-close');
    await until(() => !$('.panel'), 'panel folded');
    const keys = [...$('.map-head')!.querySelectorAll<HTMLElement>('.map-actions button')].filter(shown).map((b) => b.dataset.key);
    r.folded = { keys, mapWidth: box($('.map-side'))!.width };
    click('controls-open');
    await until(() => shown($('.panel')), 'panel back');
  }
}

async function load(r: Measured): Promise<void> {
  await until(() => $('.map-area svg') && !$('.notice .progress'), 'map');
  await wait(200);
  r.top = topBar();
  click('load-open');
  const panel = await until(() => $('.load-panel'), 'load panel');
  const scrim = $('.scrim');
  const bar = box($('.topbar'))!;
  const midY = Math.round((bar.bottom + innerHeight) / 2);
  const hit = document.elementFromPoint(8, midY);
  r.panel = {
    repo: byLabel('GitHub 저장소')?.dataset.key,
    token: byLabel('GitHub 토큰 (PAT)')?.dataset.key,
    tokenType: byLabel('GitHub 토큰 (PAT)')?.type,
    link: buttonNamed(panel, '토큰은 어떻게 발급받나요?').length,
    build: buttonNamed(panel, '노선도 만들기').length,
    box: box(panel),
    buttonRight: box($('[data-key="load-open"]'))!.right,
    barBottom: bar.bottom,
    scrim: !!scrim,
    scrimHit: hit === scrim,
    barOnTop: !!document.elementFromPoint(8, Math.round(bar.top + bar.height / 2))?.closest('.topbar'),
    scrimOpacity: scrim ? Number(getComputedStyle(scrim).opacity) : null,
    expanded: $('[data-key="load-open"]')?.getAttribute('aria-expanded'),
  };
  await shot(`load-${innerWidth}`);

  // C-5: a held answer locks the panel and the header buttons, progress under the panel button.
  type('[data-key="load-repo"]', 'expressjs/express');
  hold();
  click('load-build');
  await until(() => $('.load-panel .progress'), 'panel progress');
  await wait(100);
  r.held = {
    repo: disabled('[data-key="load-repo"]'),
    token: disabled('[data-key="load-token"]'),
    build: disabled('[data-key="load-build"]'),
    growth: disabled('.map-head [data-key="growth-open"]'),
    download: disabled('.map-head [data-key="download"]'),
    label: $('[data-key="load-build"]')?.textContent,
    progressBelow: box($('.load-panel .progress'))!.top >= box($('[data-key="load-build"]'))!.bottom,
    noticeAboveMap: !!$('.notice .progress'),
    panelOpen: !!$('.load-panel'),
  };
  await shot(`load-held-${innerWidth}`);
  release();
  await until(() => $('.map-name')?.textContent === 'expressjs/express' && !$('.load-panel .progress'), 'express map');
  await wait(100);
  r.after = {
    name: $('.map-name')?.textContent,
    growth: disabled('.map-head [data-key="growth-open"]'),
    download: disabled('.map-head [data-key="download"]'),
    panelOpen: !!$('.load-panel'),
    scrim: !!$('.scrim'),
  };
  // C-7: the panel (opened again, since a new map closes it) is unlocked.
  if (!$('.load-panel')) click('load-open');
  await until(() => $('.load-panel'), 'panel again');
  r.reopened = { repo: disabled('[data-key="load-repo"]'), token: disabled('[data-key="load-token"]'), build: disabled('[data-key="load-build"]'), link: disabled('[data-key="guide-open-load"]') };

  // A failure keeps the panel open with the error under its button, and unlocks it.
  type('[data-key="load-repo"]', 'nobody/nothing-here');
  hold();
  click('load-build');
  await until(() => $('.load-panel .progress'), 'failing progress');
  r.heldFail = { repo: disabled('[data-key="load-repo"]'), build: disabled('[data-key="load-build"]'), growth: disabled('.map-head [data-key="growth-open"]') };
  release();
  await until(() => $('.load-panel .alert-error'), 'panel error');
  await wait(100);
  r.failed = {
    text: $('.load-panel .alert-error')?.textContent,
    below: box($('.load-panel .alert-error'))!.top >= box($('[data-key="load-build"]'))!.bottom,
    repo: disabled('[data-key="load-repo"]'),
    build: disabled('[data-key="load-build"]'),
    growth: disabled('.map-head [data-key="growth-open"]'),
    name: $('.map-name')?.textContent,
    noticeAboveMap: !!$('.notice .alert-error'),
  };
  await shot(`load-error-${innerWidth}`);

  // A wrong (fake) token: the error under the button carries the guide link.
  type('[data-key="load-repo"]', 'honojs/hono');
  type('[data-key="load-token"]', FAKE_TOKEN);
  click('load-build');
  await until(() => $('.load-panel .alert-error') && $('[data-key="guide-open-load-error"]'), 'token error');
  const errLink = $('[data-key="guide-open-load-error"]');
  r.tokenError = { link: shown(errLink) && errLink!.textContent === '토큰은 어떻게 발급받나요?', below: box(errLink)!.top >= box($('.load-panel .alert-error'))!.bottom - 1 };
  type('[data-key="load-token"]', '');

  // Closing: the scrim, the button again and Esc (focus back on the button).
  $('.scrim')!.click();
  await until(() => !$('.load-panel'), 'closed by scrim');
  click('load-open');
  await until(() => $('.load-panel'), 'open');
  click('load-open');
  await until(() => !$('.load-panel'), 'closed by button');
  click('load-open');
  await until(() => $('.load-panel'), 'open again');
  $<HTMLInputElement>('[data-key="load-repo"]')!.focus();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await until(() => !$('.load-panel'), 'closed by Esc');
  r.closing = { scrim: true, button: true, esc: true, focus: (document.activeElement as HTMLElement | null)?.dataset.key };
}

function pointer(target: Element, type: string, kind: string, x: number, y: number, id = 1): void {
  target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: y, bubbles: type !== 'pointerleave', cancelable: true, isPrimary: true }));
}

async function tip(r: Measured): Promise<void> {
  const svg = await until(() => !$('.notice .progress') && $<SVGSVGElement>('.map-area svg'), 'map');
  await wait(300);
  const tipEl = $('.legend-tip')!;
  const rows = [...svg.querySelectorAll<SVGGElement>('g.lg[data-line]')];
  const label = (g: Element) => (g.textContent ?? '').trim();
  const plus = rows.filter((g) => / \+\d+$/.test(label(g)));
  const measured: Measured[] = [];
  for (const g of plus) {
    g.scrollIntoView({ block: 'center' });
    await wait(50);
    const text = label(g);
    const n = Number(text.match(/\+(\d+)$/)![1]);
    const base = text.replace(/ \+\d+$/, '').replace(/ \d+$/, '');
    const b = g.getBoundingClientRect();
    const target = g.querySelector('rect') ?? g;
    pointer(target, 'pointerover', 'mouse', b.left + 4, b.top + b.height / 2);
    await wait(300);
    const folders = [...tipEl.querySelectorAll('.legend-tip-folder')].map((p) => p.textContent ?? '');
    const t = box(tipEl);
    measured.push({
      line: g.getAttribute('data-line'),
      text,
      n,
      shown: !tipEl.hidden && shown(tipEl),
      title: tipEl.querySelector('.legend-tip-title')?.textContent,
      folders,
      count: folders.length === n + 1,
      named: folders.some((f) => `/${f}/`.includes(`/${base}/`)),
      unchanged: label(g) === text,
      focusing: svg.classList.contains('focusing'),
      inView: !!t && t.left >= 0 && t.right <= innerWidth && t.top >= 0 && t.bottom <= innerHeight,
    });
    if (measured.length === 1) await shot(`tip-${innerWidth}`);
    pointer(svg, 'pointerleave', 'mouse', 0, 0);
    await wait(50);
  }
  r.rows = rows.length;
  r.rowTexts = rows.map(label);
  r.plus = measured;
  r.afterLeave = { hidden: tipEl.hidden, focusing: svg.classList.contains('focusing') };

  // Touch (SYSTEM §4-13, OPEN YT-20): a tap latches, the finger's leave does not end it, the same tap again ends it,
  // a tap outside the map ends it; a mouse never latches.
  const g = plus[0] ?? rows[0];
  if (g) {
    g.scrollIntoView({ block: 'center' });
    await wait(50);
    const b = g.getBoundingClientRect();
    const x = b.left + 4;
    const y = b.top + b.height / 2;
    const target = g.querySelector('rect') ?? g;
    const tap = () => {
      pointer(target, 'pointerover', 'touch', x, y);
      pointer(target, 'pointerdown', 'touch', x, y);
      pointer(target, 'pointerup', 'touch', x, y);
      pointer(svg, 'pointerleave', 'touch', x, y);
    };
    tap();
    await wait(100);
    const on1 = !tipEl.hidden && shown(tipEl) && svg.classList.contains('focusing');
    tap();
    await wait(100);
    const off1 = tipEl.hidden && !svg.classList.contains('focusing');
    tap();
    await wait(100);
    const on2 = !tipEl.hidden;
    pointer(document.body, 'pointerdown', 'touch', 2, 2);
    await wait(100);
    const offOutside = tipEl.hidden && !svg.classList.contains('focusing');
    r.touch = { line: g.getAttribute('data-line'), on1, off1, on2, offOutside, tipHidden: tipEl.hidden, focusing: svg.classList.contains('focusing') };
  }
}

async function sheet(r: Measured): Promise<void> {
  await until(() => $('.map-area svg') && !$('.notice .progress'), 'map');
  await wait(300);
  r.top = topBar();
  const slider = $$('p, label, span').filter((el) => el.textContent?.trim() === '표시할 노선 수' && shown(el));
  const hd = $('.map-head')!;
  r.before = {
    visibleSlider: slider.length,
    settings: buttonNamed(hd, '노선도 설정').length,
    buttons: [...hd.querySelectorAll<HTMLElement>('.map-actions button')].filter(shown).map((b) => b.textContent),
    nameAlone: box(hd.querySelector('.map-name'))!.bottom <= box(hd.querySelector('.map-actions'))!.top,
  };
  await shot(`sheet-closed-${innerWidth}`);
  click('controls-open');
  await wait(500);
  const panel = $('.panel')!;
  const p = box(panel)!;
  const map = box($('.map-area'))!;
  const labels = ['프리셋', '표시할 노선 수', '표시할 역 수', '테마', '비율'].filter((l) => [...panel.querySelectorAll('p, label, span')].some((el) => el.textContent?.trim() === l && shown(el)));
  r.open = {
    shown: shown(panel),
    bottom: p.bottom,
    top: p.top,
    labels,
    mapTop: map.top,
    mapBottom: map.bottom,
    mapAbove: map.top <= p.top - 1 && map.bottom > 0 && map.top < innerHeight,
    handle: shown(panel.querySelector('.sheet-handle')),
  };
  await shot(`sheet-open-${innerWidth}`);
  click('controls-close');
  await wait(200);
  r.closed = { shown: shown($('.panel')) };
}

/** Diff DF33: the brand's version label and the top bar's first row on the screen shown now. */
function versionRow(): Measured {
  const bar = $('.topbar')!;
  const brand = $('[data-key="brand"]')!;
  const name = brand.querySelector('span:not(.brand-version)');
  const ver = $('[data-key="app-version"]');
  const lang = bar.querySelector('.segment');
  // The secondary text colour as the browser resolves it, from a probe that uses the same token.
  const probe = document.createElement('span');
  probe.style.color = 'var(--color-text-secondary)';
  bar.append(probe);
  const secondary = getComputedStyle(probe).color;
  probe.remove();
  const mid = (el: Element | null) => {
    const b = box(el)!;
    return (b.top + b.bottom) / 2;
  };
  const verStyle = ver ? getComputedStyle(ver) : null;
  return {
    text: ver?.textContent,
    inBrand: !!ver && brand.contains(ver),
    rightOfName: !!ver && !!name && box(ver)!.left >= box(name)!.right,
    sameLine: !!ver && !!name && Math.abs(mid(ver) - mid(name)) < 4,
    verLines: ver ? ver.getClientRects().length : 0,
    smaller: !!verStyle && !!name && parseFloat(verStyle.fontSize) < parseFloat(getComputedStyle(name).fontSize),
    colour: verStyle?.color === secondary,
    brandAndLangRow: !!lang && Math.abs(mid(brand) - mid(lang)) < 4,
    barHeight: box(bar)!.height,
    insideBar: [...bar.children].every((c) => box(c)!.right <= innerWidth + 0.5 && box(c)!.left >= -0.5),
    scroll: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  };
}

async function version(r: Measured): Promise<void> {
  await until(() => $('.map-area svg') && !$('.notice .progress'), 'map');
  await wait(200);
  r.map = versionRow();
  click('brand');
  await until(() => $('[data-key="build"]'), 'first screen');
  await wait(200);
  r.first = versionRow();
}

async function main(): Promise<void> {
  const mode = new URLSearchParams(location.search).get('s27');
  const r: Measured = { mode };
  try {
    if (mode === 'head') await head(r);
    else if (mode === 'load') await load(r);
    else if (mode === 'tip') await tip(r);
    else if (mode === 'version') await version(r);
    else await sheet(r);
  } catch (e) {
    r.failure = String(e);
  }
  await wait(200);
  r.errors = (window as unknown as { __s18Errors: string[] }).__s18Errors;
  await fetch('/__s27_result', { method: 'POST', body: JSON.stringify(r) });
}

void main();
