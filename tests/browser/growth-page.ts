// Page script of tests/browser/growth.html: the real SC4 DOM over the growth fixture's fake GitHub (no real GitHub).
// `?shot=<case>` only draws that case (for a screenshot); without it every case runs and the rows are POSTed to
// /__growth_result for tests/browser/growth.slow.ts.
import { cssDeclarations, tokens } from '../../src/design/tokens';
import '../../src/ui/style.css';
import { buildGrowthSeries, type GrowthSeries } from '../../src/growth';
import { drawMap } from '../../src/pipeline/draw';
import { createEngine } from '../../src/pipeline/engine';
import { openGrowth, type GrowthDeps, type Store } from '../../src/ui/actions';
import { fetchRepository } from '../../src/ui/collect';
import { closeGrowth, initialState, mapConfig, setGrowthIndex, setLocale, viewOf, type AppState, type MapView } from '../../src/ui/state';
import { render, type GrowthHandlers, type Handlers, type ViewEnv } from '../../src/ui/view';
import { GROWTH_REPO, growthGitHub } from '../fixtures/growth';

const style = document.createElement('style');
style.textContent = `:root {\n${cssDeclarations(tokens.light)}\n}`;
document.head.append(style);

const root = document.getElementById('app')!;
const engine = createEngine();
const env: ViewEnv = { link: () => null, art: () => '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' };

interface Row {
  name: string;
  ok: boolean;
  detail?: unknown;
}
const rows: Row[] = [];
/** Errors thrown in event handlers (a redraw that throws inside an input listener only reaches here). */
const pageErrors: string[] = [];
addEventListener('error', (e) => pageErrors.push(String(e.message)));
const check = (name: string, ok: boolean, detail?: unknown) => rows.push({ name, ok, detail });

/** A store that redraws on every change, like main.ts, with only the growth handlers live. */
function mount(view: MapView, deps: GrowthDeps) {
  let state: AppState = { ...initialState('ko'), screen: 'map', view, repoInput: GROWTH_REPO };
  const store: Store = { get: () => state, set: (next) => ((state = next), draw()) };
  const growth: GrowthHandlers = {
    openGrowth: () => void openGrowth(store, deps),
    retryGrowth: () => void openGrowth(store, deps, true),
    closeGrowth: () => store.set(closeGrowth(state)),
    growthIndex: (i) => store.set(setGrowthIndex(state, i)),
  };
  // Handlers other steps add are no-ops here.
  const on = new Proxy(growth, { get: (t, k) => (t as unknown as Record<string | symbol, unknown>)[k] ?? (() => {}) }) as unknown as Handlers;
  const draw = () => render(root, state, on, env);
  draw();
  return { store, open: () => openGrowth(store, deps), retry: () => openGrowth(store, deps, true), locale: (l: 'ko' | 'en') => store.set(setLocale(state, l)) };
}

async function mainView(fetch: typeof globalThis.fetch): Promise<MapView> {
  const collection = await fetchRepository(GROWTH_REPO, { fetch });
  return viewOf(collection, drawMap(engine, collection.raw, mapConfig()));
}

const depsWith = (fetch: typeof globalThis.fetch): GrowthDeps => ({ series: (ref, opts) => buildGrowthSeries(ref, { ...opts, fetch }) });
const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T & Element>(sel) as T | null;
const qa = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
const dots = () => qa('.growth-dot').map((d) => d.dataset.state);
const stopDots = () => dots().filter((d) => d !== 'missing').length;
const label = () => q('.growth-label')?.textContent ?? '';
const mapSvg = () => q('.growth-map svg');
const click = (key: string) => q<HTMLButtonElement>(`[data-key="${key}"]`)!.click();

/** AC5-1 on screen: stop dots and range positions equal the tag count (cap 12); sliding to the end shows each stop. */
async function sliderCase(extra: number, expected: string[]): Promise<void> {
  const gh = growthGitHub({ extraReleases: extra });
  const view = await mainView(gh.fetch);
  const ui = mount(view, depsWith(gh.fetch));
  // 성장 보기 on SC2 starts the build; wait until the series lands.
  click('growth-open');
  while (ui.store.get().growth?.busy !== false) await new Promise((r) => setTimeout(r, 20));
  const name = `slider-${expected.length}`;
  const range = q<HTMLInputElement>('.growth-range');
  check(`${name}: stop dots`, stopDots() === expected.length, { dots: dots() });
  check(`${name}: range positions`, !!range && Number(range.max) + 1 === expected.length, { max: range?.max });
  check(`${name}: starts on the newest snapshot`, label() === expected[expected.length - 1], { label: label() });
  // To the first stop with 이전 시점, one map per press.
  const seen = [label()];
  let svg = mapSvg();
  let changed = 0;
  while (!q<HTMLButtonElement>('[data-key="growth-prev"]')!.disabled) {
    click('growth-prev');
    seen.unshift(label());
    if (mapSvg() !== svg) changed++;
    svg = mapSvg();
  }
  check(`${name}: 이전 시점 walks every stop`, JSON.stringify(seen) === JSON.stringify(expected), { seen });
  check(`${name}: each stop shows its own map`, changed === expected.length - 1, { changed });
  // The slider itself, to the end.
  const r = q<HTMLInputElement>('.growth-range')!;
  r.focus();
  r.value = r.max;
  r.dispatchEvent(new Event('input', { bubbles: true }));
  check(`${name}: slider to the end`, label() === expected[expected.length - 1] && dots()[dots().length - 1] === 'current', { label: label() });
  check(`${name}: the slider keeps focus after the redraw`, document.activeElement === q('.growth-range'));
  check(`${name}: position text`, q('.growth-slider-head .muted')?.textContent === `시점 ${expected.length}개 중 ${expected.length}번째`, { text: q('.growth-slider-head .muted')?.textContent });
  // Close and open again: no new request.
  const calls = gh.calls.length;
  click('growth-close');
  check(`${name}: 노선도로 돌아가기 shows SC2`, !q('.growth-page') && !!q('[data-key="growth-open"]'));
  click('growth-open');
  await new Promise((r2) => setTimeout(r2, 0));
  check(`${name}: reopening fetches nothing`, !!q('.growth-page') && gh.calls.length === calls, { calls: gh.calls.length - calls });
  ui.locale('en');
  const hangul = /[\u3131-\u318E\uAC00-\uD7A3]/;
  check(`${name}: English SC4 has no Hangul`, !hangul.test(q('.growth-page')!.textContent ?? ''), { text: q('.growth-page')?.textContent?.slice(0, 200) });
}

async function limitCase(): Promise<void> {
  const view = await mainView(growthGitHub().fetch);
  const ui = mount(view, depsWith(growthGitHub({ limitAfter: 4 }).fetch));
  await ui.open();
  const alert = q('.growth-alert-row .alert p')?.textContent ?? '';
  check('limit: alert says made and left', alert.includes('시점 2개까지만') && alert.includes('남은 3개'), { alert });
  check('limit: unmade snapshots are hollow placeholders, made ones are stops', JSON.stringify(dots()) === JSON.stringify(['missing', 'missing', 'missing', 'done', 'current']), { dots: dots() });
  check('limit: 다시 시도 is there', !!q('[data-key="growth-retry"]'));
}

async function emptyCase(): Promise<void> {
  const gh = growthGitHub();
  const view = await mainView(gh.fetch);
  const full = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config: view.draw.config, main: view.collection.sources });
  const one: GrowthSeries = { mode: 'monthly', snapshots: full.snapshots.slice(-1), available: 1, skipped: [] };
  const ui = mount(view, { series: async () => one });
  await ui.open();
  check('empty: title of the empty frame', q('.growth-empty-title')?.textContent === '시점을 나눌 수 없는 저장소', { text: q('.growth-empty-title')?.textContent });
  check('empty: no slider', !q('.growth-range'));
}

/** Draws one case and stops, for a screenshot. */
async function shot(name: string): Promise<void> {
  const gh = growthGitHub({ extraReleases: name === 'default' ? 7 : 0 });
  const view = await mainView(gh.fetch);
  if (name === 'loading') {
    const ui = mount(view, { series: (ref, opts) => new Promise<GrowthSeries>(() => (opts.onSnapshot?.(3, 5), void ref)) });
    void ui.open();
  } else if (name === 'error') {
    await mount(view, depsWith(growthGitHub({ limitAfter: 4, extraReleases: 7 }).fetch)).open();
  } else if (name === 'empty') {
    const full = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config: view.draw.config, main: view.collection.sources });
    await mount(view, { series: async () => ({ mode: 'monthly', snapshots: full.snapshots.slice(-1), available: 1, skipped: [] }) }).open();
  } else {
    const ui = mount(view, depsWith(gh.fetch));
    await ui.open();
    ui.store.set(setGrowthIndex(ui.store.get(), 8));
  }
  document.title = 'ready';
}

async function main(): Promise<void> {
  const shotCase = new URLSearchParams(location.search).get('shot');
  if (shotCase) return shot(shotCase);
  const tags = ['v0.1.0', 'v0.2.0', 'v0.3.0', 'v0.4.0', 'v1.0.0'];
  await sliderCase(0, tags);
  const fifteen = [...tags, ...Array.from({ length: 10 }, (_, k) => `v1.0.${k + 1}`)];
  // samplePoints(15 tags, 12): indexes round(i * 14 / 11).
  await sliderCase(10, Array.from({ length: 12 }, (_, i) => fifteen[Math.round((i * 14) / 11)]));
  await limitCase();
  await emptyCase();
  check('no error thrown on the page', pageErrors.length === 0, { pageErrors });
  await fetch('/__growth_result', { method: 'POST', body: JSON.stringify(rows) });
}

main().catch((e) => fetch('/__growth_result', { method: 'POST', body: JSON.stringify([...rows, { name: 'page', ok: false, detail: String(e?.stack ?? e) }]) }));
