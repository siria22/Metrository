// Loaded after src/ui/main.ts by tests/browser/s18.slow.ts only. Drives the real app page and posts what it measured
// to /__s18_result. Mode from `?s18=`: `first` (SC1, example rotation, then build vitejs/vite) or `map` (SC2 from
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
const scaleOf = (svg: SVGSVGElement) => Number(svg.style.transform.match(/scale\(([\d.]+)\)/)?.[1] ?? 1);

async function first(r: Measured): Promise<void> {
  const fig = await until(() => $<HTMLElement>('figure.example'));
  const img = fig.querySelector('img')!;
  await until(() => img.complete && img.naturalWidth > 0);
  r.page = page();
  r.outside = outside();
  r.inside = inside(['.headline', '.intro', '[data-key="repo"]', '[data-key="build"]', '[data-key="token"]', 'figure.example', '[data-key="locale-en"]']);
  r.placeholder = $<HTMLInputElement>('[data-key="repo"]')!.placeholder;
  r.exampleLabel = fig.getAttribute('aria-label');
  r.examples = [{ at: 0, repo: fig.dataset.repo, alt: img.alt, loaded: img.naturalWidth > 0 }];
  const t0 = performance.now();
  for (const at of [5600, 10600]) {
    await wait(at - (performance.now() - t0));
    (r.examples as unknown[]).push({ at, repo: fig.dataset.repo, alt: img.alt, loaded: img.complete && img.naturalWidth > 0 });
  }
  // AC7-4 second line: the example address in the field, then 노선도 만들기.
  const input = $<HTMLInputElement>('[data-key="repo"]')!;
  input.value = 'vitejs/vite';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  $<HTMLButtonElement>('[data-key="build"]')!.click();
  const svg = await until(() => $('.map-area svg'));
  r.built = { stations: svg.querySelectorAll('circle.st, circle.st-x').length, result: $('.result-line')?.textContent };
}

async function map(r: Measured): Promise<void> {
  const svg = await until(() => $<SVGSVGElement>('.map-area svg'));
  await wait(300);
  r.page = page();
  r.outside = outside();
  r.inside = inside(['.map-area', '.identity', '[data-key="download"]', '[data-key="top-repo"]', '[data-key="top-token"]', '[data-key="top-build"]', '[data-key="locale-en"]']);
  r.mapBg = svg.querySelector('rect')?.getAttribute('fill');

  $<HTMLButtonElement>('[data-key="top-token"]')!.click();
  await until(() => $('.token-sheet'));
  r.tokenOutside = outside();
  $<HTMLButtonElement>('[data-key="token-close"]')!.click();

  $<HTMLButtonElement>('[data-key="download"]')!.click();
  await until(() => $('.dialog .preview svg'));
  await wait(300);
  r.dialogOutside = outside();
  r.dialogInside = inside(['.dialog', '.preview', '[data-key="svg"]', '[data-key="png"]', '[data-key="dialog-close"]']);
  r.dialogScrollWidth = document.documentElement.scrollWidth;
  $<HTMLButtonElement>('[data-key="dialog-close"]')!.click();
  await until(() => !$('.dialog'));

  // AC7-3: switch to English; the map SVG stays the same string.
  const before = svg.outerHTML;
  const koHangul = hangul(screenText());
  $<HTMLButtonElement>('[data-key="locale-en"]')!.click();
  await wait(100);
  r.locale = { lang: document.documentElement.lang, koHangul, enHangul: hangul(screenText()), sameSvg: $('.map-area svg')!.outerHTML === before, sameNode: $<SVGSVGElement>('.map-area svg') === svg };
  $<HTMLButtonElement>('[data-key="locale-ko"]')!.click();
  await wait(100);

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
  const t1 = svg.style.transform;
  touch(svg, 'pointermove', 1, cx - 80, cy + 30);
  const dragged = svg.style.transform;
  touch(svg, 'pointerup', 1, cx - 80, cy + 30);
  r.zoom = { pinched, afterPinch: t1, afterDrag: dragged, moved: t1 !== dragged, zoomedClass: svg.classList.contains('zoomed'), touchAction: getComputedStyle(svg).touchAction, scrollWidth: document.documentElement.scrollWidth };
  // Mouse input does not zoom.
  const s0 = svg.style.transform;
  svg.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'mouse', clientX: cx, clientY: cy, bubbles: true }));
  svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'mouse', clientX: cx + 50, clientY: cy, bubbles: true }));
  r.mouseIgnored = svg.style.transform === s0;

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
