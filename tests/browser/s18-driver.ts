// Loaded after src/ui/main.ts by tests/browser/s18.slow.ts only. Drives the real app page and posts what it measured
// to /__s18_result. Mode from `?s18=`: `first` (SC1 widths, then build vitejs/vite) or `map` (SC2 from
// `?repo=`: widths, download dialog, screen language, two-finger zoom).
type Measured = Record<string, unknown>;
export {};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | null | undefined | false, ms = 30000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await wait(50);
  }
  throw new Error(`timed out after ${ms} ms`);
}
const $ = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel);

/** Elements of the app sticking out of the viewport. Inside an SVG only the SVG counts; inside the map area only the area. */
function outside(): string[] {
  const w = document.documentElement.clientWidth;
  const out: string[] = [];
  for (const el of document.querySelectorAll('#app *')) {
    if (el.parentElement?.closest('svg')) continue;
    // The map area clips its SVG (overflow: hidden), so a zoomed map inside it is not page overflow.
    if (el.parentElement?.closest('.map-area')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.left < -0.5 || r.right > w + 0.5) out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').replace(/\s+/g, '.')} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
  }
  return out;
}

/** Each named element: present and fully inside the viewport width. */
function inside(selectors: string[]): Record<string, boolean> {
  const w = document.documentElement.clientWidth;
  return Object.fromEntries(
    selectors.map((sel) => {
      const el = $(sel);
      const r = el?.getBoundingClientRect();
      return [sel, !!r && r.width > 0 && r.left >= -0.5 && r.right <= w + 0.5];
    }),
  );
}

const page = () => ({
  innerWidth: innerWidth,
  clientWidth: document.documentElement.clientWidth,
  scrollWidth: document.documentElement.scrollWidth,
  dark: matchMedia('(prefers-color-scheme: dark)').matches,
  bodyBg: getComputedStyle(document.body).backgroundColor,
  cardRadius: getComputedStyle(document.documentElement).getPropertyValue('--radius-card').trim(),
});

/** Screen text with attributes people read, minus SVG content (repository paths) and the language button names. */
function screenText(): string {
  const clone = $('#app')!.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('svg').forEach((s) => s.remove());
  const attrs = [...clone.querySelectorAll('[aria-label], [alt], [placeholder], [title]')].flatMap((el) =>
    ['aria-label', 'alt', 'placeholder', 'title'].map((a) => el.getAttribute(a) ?? ''),
  );
  clone.querySelectorAll('[data-key^="locale-"]').forEach((b) => b.remove());
  return [clone.textContent ?? '', ...attrs].join('\n');
}
const hangul = (s: string) => (s.match(/[\u3131-\u318E\uAC00-\uD7A3]/g) ?? []).length;

function touch(target: Element, type: string, id: number, x: number, y: number): void {
  target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 1 }));
}
/** Scale over the fitted map from the displayed viewBox (DF2: zoom moves the viewBox, not a CSS transform). */
const scaleOf = (svg: SVGSVGElement) => {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  const w = Number(svg.getAttribute('width'));
  const h = Number(svg.getAttribute('height'));
  return Math.min(r.width / vb.width, r.height / vb.height) / Math.min(r.width / w, r.height / h);
};

/** What the screen language may and may not change in a map: its frame, its station marks and its head text. */
const mapOf = (svg: SVGSVGElement) => ({
  viewBox: svg.getAttribute('viewBox'),
  stations: [...svg.querySelectorAll('circle.st, circle.st-x')].map((c) => `${c.getAttribute('cx')},${c.getAttribute('cy')}`),
  legend: svg.querySelector('.hd-legend text')?.textContent ?? null,
  stats: svg.querySelector('.hd-stats')?.textContent ?? null,
});

async function first(r: Measured): Promise<void> {
  // The example maps are an inline SVG since v3 S26; their rotation is measured in tests/browser/s26.slow.ts.
  const fig = await until(() => $<HTMLElement>('figure.example'));
  await until(() => fig.querySelector('svg'));
  r.page = page();
  r.outside = outside();
  r.inside = inside(['.headline', '.intro', '[data-key="repo"]', '[data-key="build"]', '[data-key="token"]', 'figure.example', '[data-key="locale-en"]']);
  r.placeholder = $<HTMLInputElement>('[data-key="repo"]')!.placeholder;
  r.exampleLabel = fig.getAttribute('aria-label');
  // AC7-4 second line: the example address in the field, then 노선도 만들기.
  const input = $<HTMLInputElement>('[data-key="repo"]')!;
  input.value = 'vitejs/vite';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  $<HTMLButtonElement>('[data-key="build"]')!.click();
  const svg = await until(() => $('.map-area svg'));
  r.built = { stations: svg.querySelectorAll('circle.st, circle.st-x').length, name: $('.map-name')?.textContent };
}

async function map(r: Measured): Promise<void> {
  let svg = await until(() => $<SVGSVGElement>('.map-area svg'));
  await wait(300);
  r.page = page();
  r.outside = outside();
  // v3 S27: the top bar holds 다른 저장소 불러오기; the map's buttons sit in the header row (PRD R8, R9).
  // 노선도 설정 is in the row under 1024px; from 1024px it shows only while the right panel is folded.
  const head = innerWidth < 1024 ? ['[data-key="controls-open"]'] : [];
  r.inside = inside(['.map-area', '.identity', '[data-key="download"]', '[data-key="growth-open"]', ...head, '[data-key="load-open"]', '[data-key="locale-en"]']);
  r.mapBg = svg.querySelector('rect')?.getAttribute('fill');

  // v3 S27: the load panel (repository and token fields) replaces the v2 token sheet.
  $<HTMLButtonElement>('[data-key="load-open"]')!.click();
  await until(() => $('.load-panel'));
  r.tokenOutside = outside();
  $<HTMLButtonElement>('[data-key="load-open"]')!.click();
  await until(() => !$('.load-panel'));

  $<HTMLButtonElement>('[data-key="download"]')!.click();
  await until(() => $('.dialog .preview svg'));
  await wait(300);
  r.dialogOutside = outside();
  r.dialogInside = inside(['.dialog', '.preview', '[data-key="svg"]', '[data-key="png"]', '[data-key="dialog-close"]']);
  r.dialogScrollWidth = document.documentElement.scrollWidth;
  $<HTMLButtonElement>('[data-key="dialog-close"]')!.click();
  await until(() => !$('.dialog'));

  // AC7-3: switch to English. The map keeps its layout and its head follows the screen language (diff DF13), so the
  // SVG string changes: the head text, not the stations or the frame.
  const koMap = mapOf(svg);
  const koHangul = hangul(screenText());
  $<HTMLButtonElement>('[data-key="locale-en"]')!.click();
  await wait(100);
  const enMap = mapOf($<SVGSVGElement>('.map-area svg')!);
  r.locale = { lang: document.documentElement.lang, koHangul, enHangul: hangul(screenText()) };
  r.mapLocale = { ko: { ...koMap, stations: koMap.stations.length }, en: { ...enMap, stations: enMap.stations.length }, sameStations: koMap.stations.length > 0 && koMap.stations.join(' ') === enMap.stations.join(' ') };
  $<HTMLButtonElement>('[data-key="locale-ko"]')!.click();
  await wait(100);
  // DF13 draws the map again in each language, so the node measured above may have left the page: zoom the one shown.
  svg = await until(() => $<SVGSVGElement>('.map-area svg'));

  // OPEN D6: two fingers 80px apart spread to 240px, then one finger drags; the page does not widen.
  const box = svg.getBoundingClientRect();
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  touch(svg, 'pointerdown', 1, cx - 40, cy);
  touch(svg, 'pointerdown', 2, cx + 40, cy);
  touch(svg, 'pointermove', 2, cx + 120, cy);
  touch(svg, 'pointermove', 1, cx - 120, cy);
  const pinched = scaleOf(svg);
  touch(svg, 'pointerup', 2, cx + 120, cy);
  const t1 = svg.getAttribute('viewBox');
  touch(svg, 'pointermove', 1, cx - 80, cy + 30);
  const dragged = svg.getAttribute('viewBox');
  touch(svg, 'pointerup', 1, cx - 80, cy + 30);
  r.zoom = { pinched, afterPinch: t1, afterDrag: dragged, moved: t1 !== dragged, zoomedClass: svg.classList.contains('zoomed'), touchAction: getComputedStyle(svg).touchAction, scrollWidth: document.documentElement.scrollWidth };
  // A mouse drag never changes the scale (DF2: on a zoomed map it pans; tests/browser/zoom.slow.ts measures that).
  const s0 = scaleOf(svg);
  svg.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'mouse', clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
  svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'mouse', clientX: cx + 50, clientY: cy, bubbles: true, cancelable: true }));
  svg.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'mouse', clientX: cx + 50, clientY: cy, bubbles: true, cancelable: true }));
  r.mouseIgnored = Math.abs(scaleOf(svg) - s0) < 0.001;

  // SC4 growth view (S16) at the same width: whatever state the fake history gives, nothing sticks out.
  $<HTMLButtonElement>('[data-key="growth-open"]')!.click();
  await until(() => $('.growth-page'));
  await wait(1500);
  r.growthOutside = outside();
  r.growthScrollWidth = document.documentElement.scrollWidth;
  r.growthClientWidth = document.documentElement.clientWidth;
  r.growthInside = inside(['.growth-page', '[data-key="growth-close"]']);
  $<HTMLButtonElement>('[data-key="growth-close"]')!.click();

  // SC2 controls panel and SC3 advanced settings (S15): open by default; unfold 고급 설정 and measure again.
  await until(() => $('.map-area svg'));
  // v3 S27: under 1024px the settings are a bottom sheet the header's 노선도 설정 opens (PRD R11).
  if (!($('.panel')?.getBoundingClientRect().width ?? 0)) $<HTMLButtonElement>('[data-key="controls-open"]')!.click();
  await until(() => ($('.panel')?.getBoundingClientRect().width ?? 0) > 0);
  r.panelInside = inside(['.panel', '[data-key="controls-close"]', '[data-key="advanced"]']);
  $<HTMLButtonElement>('[data-key="advanced"]')!.click();
  await until(() => $('.advanced'));
  await wait(500);
  r.advancedOutside = outside();
  r.advancedScrollWidth = document.documentElement.scrollWidth;
  r.advancedClientWidth = document.documentElement.clientWidth;
  r.advancedInside = inside(['.advanced', '[data-key="tree-search"]', '.tree-row']);
}

async function main(): Promise<void> {
  const mode = new URLSearchParams(location.search).get('s18');
  const r: Measured = { mode };
  try {
    if (mode === 'first') await first(r);
    else await map(r);
  } catch (e) {
    r.failure = String(e);
  }
  await wait(200);
  r.errors = (window as unknown as { __s18Errors: string[] }).__s18Errors;
  await fetch('/__s18_result', { method: 'POST', body: JSON.stringify(r) });
}

void main();
