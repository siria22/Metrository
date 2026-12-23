// Page script of tests/browser/growth.html: the real SC4 DOM over the growth fixture's fake GitHub (no real GitHub).
// `?shot=<case>` only draws that case (for a screenshot); without it every case runs and the rows are POSTed to
// /__growth_result for tests/browser/growth.slow.ts. The cases follow CASES G-1 to G-4 (PRD AC5-1) on the fake.
import { cssDeclarations, tokens } from '../../src/design/tokens';
import '../../src/ui/style.css';
import { buildGrowthSeries, type GrowthSeries } from '../../src/growth';
import { drawMap } from '../../src/pipeline/draw';
import { createEngine } from '../../src/pipeline/engine';
import { fetchCommitPage } from '../../src/source/github';
import { buildGrowth, moreCommits, openGrowth, type GrowthDeps, type Store } from '../../src/ui/actions';
import { fetchRepository } from '../../src/ui/collect';
import { closeGrowth, initialState, mapConfig, setGrowthIndex, setLocale, togglePick, viewOf, type AppState, type MapView } from '../../src/ui/state';
import { closeGuide, openGuide, openLimitToken, setToken } from '../../src/ui/state';
import { screenCopy } from '../../src/design/copy';
import { render, type GrowthHandlers, type Handlers, type ViewEnv } from '../../src/ui/view';
import { FAKE_RESET, GROWTH_API, GROWTH_REPO, growthGitHub } from '../fixtures/growth';

const style = document.createElement('style');
style.textContent = `:root {\n${cssDeclarations(tokens.light)}\n}`;
document.head.append(style);

const root = document.getElementById('app')!;
const engine = createEngine();
const env: ViewEnv = { link: () => null, art: () => '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' };
const HISTORY = 130;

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
    closeGrowth: () => store.set(closeGrowth(state)),
    buildGrowth: () => void buildGrowth(store, deps),
    growthIndex: (i) => store.set(setGrowthIndex(state, i)),
    pickCommit: (sha) => store.set(togglePick(state, sha)),
    moreCommits: () => void moreCommits(store, deps),
    // S31, like main.ts: the token field inside the 호출 한도 패널, focus into it.
    growthToken: () => {
      store.set(openLimitToken(state));
      root.querySelector<HTMLElement>('[data-key="limit-token"]')?.focus();
    },
  };
  // S31: the panel's token field and guide link; the guide overlay gives focus back as in the app.
  const more = {
    token: (v: string) => (state = setToken(state, v)),
    openGuide: (opener: string) => store.set(openGuide(state, opener)),
    closeGuide: () => store.set(closeGuide(state)),
  };
  // Handlers other steps add are no-ops here.
  const on = new Proxy({ ...growth, ...more }, { get: (t, k) => (t as unknown as Record<string | symbol, unknown>)[k] ?? (() => {}) }) as unknown as Handlers;
  const draw = () => render(root, state, on, env);
  draw();
  return { store, locale: (l: 'ko' | 'en') => store.set(setLocale(state, l)) };
}

async function mainView(fetch: typeof globalThis.fetch): Promise<MapView> {
  const collection = await fetchRepository(GROWTH_REPO, { fetch });
  return viewOf(collection, drawMap(engine, collection.raw, mapConfig()));
}

const depsWith = (fetch: typeof globalThis.fetch): GrowthDeps => ({
  commits: (ref, opts) => fetchCommitPage(ref, { ...opts, fetch }),
  series: (ref, opts) => buildGrowthSeries(ref, { ...opts, fetch }),
});
const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T & Element>(sel) as T | null;
const qa = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => unknown, ms = 30000): Promise<void> {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${fn}`);
    await wait(20);
  }
}
const click = (key: string) => q<HTMLButtonElement>(`[data-key="${key}"]`)!.click();
const commitRows = () => qa('.growth-commit');
const box = (i: number) => commitRows()[i].querySelector<HTMLInputElement>('input.check')!;
const picked = () => q('.growth-picked')?.textContent ?? '';
const buildButton = () => q<HTMLButtonElement>('[data-key="growth-build"]')!;
const apiCalls = (calls: string[]) => calls.filter((u) => u.startsWith('https://api.github.com/'));
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
/** 「역 0」 and 「0 stations」 as words: a zero count or change, not 「역 10」 or 「10 stations」 (CASES G-4d). */
const ZERO = /역 0(?![\d,])|(^|[^\d,])0 stations/;

/** CASES G-1 to G-4 over the fake history of 130 commits. */
async function pickerCase(): Promise<void> {
  const gh = growthGitHub({ history: HISTORY });
  const view = await mainView(gh.fetch);
  const ui = mount(view, depsWith(gh.fetch));
  const mark = gh.calls.length;
  click('growth-open');
  await until(() => commitRows().length > 0);

  // G-1: the latest 100 with one call, rows of message and 「author, date」, 「더 보기」 at the end, the build locked.
  check('G-1a: 100 commit rows', commitRows().length === 100, { rows: commitRows().length });
  check('G-1b: one api.github.com request', apiCalls(gh.calls.slice(mark)).length === 1 && gh.calls[mark] === `${GROWTH_API}/commits?per_page=100`, { calls: gh.calls.slice(mark) });
  const list = q('.growth-commits')!;
  const more = q('[data-key="growth-more"]');
  check('G-1c: 「더 보기」 after the list', !!more && more.textContent === '더 보기' && !!(list.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING));
  const texts = commitRows().map((r) => [...r.querySelectorAll<HTMLElement>('.growth-commit-text > span')]);
  check('G-1d: a message line and an 「author, YYYY-MM-DD」 line per row', texts.every((t) => t[0]?.textContent && /^.+, \d{4}-\d{2}-\d{2}$/.test(t[1]?.textContent ?? '')), { first: texts[0]?.map((t) => t.textContent) });
  const oneLine = (el: HTMLElement) => el.getBoundingClientRect().height < 1.6 * parseFloat(getComputedStyle(el).lineHeight || '20');
  check('G-1e: two text lines per row', texts.every((t) => t.length === 2 && t.every(oneLine)));
  check('G-1f: no e-mail address in the list', !EMAIL.test(q('.growth-picker')!.textContent ?? ''));
  check('G-1g: 「시점 노선도 만들기」 locked', buildButton().disabled && buildButton().textContent === '시점 노선도 만들기');
  check('empty card asks for picks', q('.growth-card .growth-body p')?.textContent === '커밋 목록에서 시점으로 삼을 커밋을 2개 이상 골라 주세요.');

  // G-2: one pick, still locked.
  box(0).click();
  check('G-2a: 고른 커밋 1개', picked() === '고른 커밋 1개', { picked: picked() });
  check('G-2b: still locked', buildButton().disabled);

  // G-3: twelve picks; the 13th is refused. The list keeps its scroll place across the redraws.
  q('.growth-commits')!.scrollTop = 200;
  for (let i = 1; i < 12; i++) box(i).click();
  check('the list keeps its scroll place', q('.growth-commits')!.scrollTop === 200, { top: q('.growth-commits')!.scrollTop });
  box(12).click();
  check('G-3a: 고른 커밋 12개', picked() === '고른 커밋 12개', { picked: picked() });
  check('G-3b: the 13th is not picked', !box(12).checked && box(12).disabled);

  // G-4: rows 1, 50 and 100 only, then build.
  for (let i = 0; i < 12; i++) box(i).click();
  check('all picks taken back', picked() === '고른 커밋 0개');
  const chosen = [0, 49, 99];
  const messages = chosen.map((i) => commitRows()[i].querySelector('.growth-commit-message')!.textContent!);
  for (const i of chosen) box(i).click();
  check('3 picks unlock the build', !buildButton().disabled);
  click('growth-build');
  check('the button says 만드는 중 while building', buildButton().textContent === '만드는 중' && buildButton().disabled);
  await until(() => ui.store.get().growth?.busy === false);
  check('G-4a: 시점 3개 중', (q('.growth-slider-head .muted')?.textContent ?? '').startsWith('시점 3개 중'), { text: q('.growth-slider-head .muted')?.textContent });
  const range = q<HTMLInputElement>('.growth-range')!;
  const seen: string[] = [];
  for (let i = 0; i <= Number(range.max); i++) {
    const r = q<HTMLInputElement>('.growth-range')!;
    r.value = String(i);
    r.dispatchEvent(new Event('input', { bubbles: true }));
    const svg = q('.growth-map svg');
    const stations = svg?.querySelectorAll('circle.st, circle.st-x').length ?? 0;
    check(`G-4b: stop ${i + 1} has stations`, stations > 0, { stations });
    seen.push(q('.growth-info p')?.textContent ?? '');
    const info = q('.growth-info')?.textContent ?? '';
    const head = [...(svg?.querySelectorAll('text') ?? [])].map((t) => t.textContent).join(' | ');
    check(`G-4d: stop ${i + 1} has no 「역 0」 or 「0 stations」`, !ZERO.test(info) && !ZERO.test(head), { info });
  }
  check('G-4c: info first lines are the picked messages', JSON.stringify([...seen].sort()) === JSON.stringify([...messages].sort()), { seen, messages });
  check('G-4e: the compression caption', (q('.growth-caption')?.textContent ?? '').includes('시점마다 자동 압축으로 역 수를 정해요.'));

  // 더 보기: the second page of 30 stacks under the first and the button goes.
  click('growth-more');
  await until(() => commitRows().length > 100);
  check('더 보기 stacks the second page', commitRows().length === HISTORY && !q('[data-key="growth-more"]'), { rows: commitRows().length });

  // At desktop width the picker stands right of the growth card.
  const card = q('.growth-main')!.getBoundingClientRect();
  const panel = q('.growth-picker')!.getBoundingClientRect();
  check('the picker is right of the card at 1280px', panel.left >= card.right && Math.round(panel.width) === 400, { card: card.right, panel: [panel.left, panel.width] });

  // Close and open again: no new request, picks kept.
  const calls = gh.calls.length;
  click('growth-close');
  check('노선도로 돌아가기 shows SC2', !q('.growth-page') && !!q('[data-key="growth-open"]'));
  click('growth-open');
  await wait(0);
  check('reopening fetches nothing and keeps the picks', !!q('.growth-page') && gh.calls.length === calls && picked() === '고른 커밋 3개', { calls: gh.calls.length - calls });
  // diff DF19: the snapshot map's head follows the screen language; switching it keeps the series and fetches nothing.
  const legendTitle = () => q('.growth-map svg .hd-legend text')?.textContent ?? '';
  const series = ui.store.get().growth?.series;
  check('DF19: a Korean screen shows the snapshot head in Korean (노선)', legendTitle() === '노선', { title: legendTitle() });
  ui.locale('en');
  check('DF19: an English screen shows it in English (Lines)', legendTitle() === 'Lines', { title: legendTitle() });
  const hangul = /[\u3131-\u318E\uAC00-\uD7A3]/;
  check('English SC4 has no Hangul', !hangul.test(q('.growth-page')!.textContent ?? ''), { text: q('.growth-page')?.textContent?.slice(0, 200) });
  ui.locale('ko');
  check('DF19: back to Korean, 노선 again', legendTitle() === '노선', { title: legendTitle() });
  check('DF19: the language switches kept the series and fetched nothing', ui.store.get().growth?.series === series && gh.calls.length === calls, { calls: gh.calls.length - calls });
  ui.locale('en');
}

const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';

async function limitCase(): Promise<void> {
  const view = await mainView(growthGitHub({ history: HISTORY }).fetch);
  // The first page and the newest pick's tree; the next API call is refused. After 「토큰 넣기」 the fake switches to
  // one whose limit is not spent and that wants the (fake) token, so 다시 시도 with it can finish (S31).
  let current = growthGitHub({ history: HISTORY, limitAfter: 2 }).fetch;
  const sent: { url: string; auth: boolean }[] = [];
  const switching = ((input: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(input), auth: new Headers(init?.headers).has('authorization') });
    return current(input, init);
  }) as typeof globalThis.fetch;
  const ui = mount(view, depsWith(switching));
  click('growth-open');
  await until(() => commitRows().length > 0);
  box(0).click();
  box(99).click();
  click('growth-build');
  await until(() => ui.store.get().growth?.busy === false);
  const made = q('.growth-stop > p.muted')?.textContent ?? '';
  check('limit: the rate-limit alert stands in the panel slot', !!q('.growth-stop .growth-limit[data-slot="rate-limit-panel"] .alert'));
  check('limit: made of picked', made === '호출 한도에 막혀 고른 커밋 2개 가운데 1개까지만 만들었어요.', { made });
  check('limit: the unmade snapshot is a hollow placeholder', JSON.stringify(qa('.growth-dot').map((d) => d.dataset.state)) === JSON.stringify(['missing', 'current']));
  check('limit: 다시 시도 is there', !!q('[data-key="growth-retry"]'));
  check('limit: the notice slot sits above the card in the left column', !!q('.growth-main > .growth-stop + .growth-card'));

  // S31 (PRD R26, AC6-1, Figma 189:606): the 호출 한도 패널 in the slot, its three lines and two links.
  const ko = screenCopy.ko.rateLimit;
  const panel = q('.growth-limit[data-slot="rate-limit-panel"] .limit-panel');
  const lines = qa('.growth-limit .limit-line').map((p) => p.textContent);
  check('S31 SC4: the panel stands in the slot', !!panel);
  check('S31 SC4: the alert says the limit is used up', q('.growth-limit .alert p')?.textContent === '현재 환경에서의 호출 한도를 모두 소모했어요.');
  check('S31 SC4: the panel title', q('.growth-limit .limit-title')?.textContent === 'GitHub 호출 한도');
  check('S31 SC4: 60 per hour per IP, shared', lines[0] === '토큰 없이 부르면 IP 주소마다 시간당 60회예요. 같은 IP를 쓰는 사람끼리 나눠 써요.', { lines });
  check('S31 SC4: 5,000 per hour with a token', lines[1] === '토큰을 넣으면 그 계정마다 시간당 5,000회로 늘어나요.', { lines });
  check('S31 SC4: the refill time from x-ratelimit-reset in local time', lines[2] === ko.refill(FAKE_RESET * 1000) && /^한도는 오[전후] \d{1,2}:\d{2}에 다시 차요\.$/.test(lines[2] ?? ''), { line: lines[2] });
  const links = qa('.growth-limit .limit-links button').map((b) => b.textContent);
  check('S31 SC4: two links, 토큰 넣기 and the guide', JSON.stringify(links) === JSON.stringify(['토큰 넣기', '토큰은 어떻게 발급받나요?']), { links });
  check('S31 SC4: the panel is 520px wide', Math.round(panel?.getBoundingClientRect().width ?? 0) === 520, { width: panel?.getBoundingClientRect().width });
  check('S31 SC4: no token field before 토큰 넣기', !q('[data-key="limit-token"]'));
  click('guide-open-limit');
  check('S31 SC4: the guide link opens SC6', q('.guide h2')?.textContent === '토큰 발급 안내');
  click('guide-close');
  check('S31 SC4: closing SC6 gives focus back to the link', (document.activeElement as HTMLElement | null)?.dataset.key === 'guide-open-limit');
  click('limit-token-open');
  const field = q<HTMLInputElement>('[data-key="limit-token"]');
  check('S31 SC4: 토큰 넣기 opens a token field inside the panel', !!field && !!field.closest('.limit-body') && field.type === 'password');
  check('S31 SC4: focus moves into the field', document.activeElement === field);
  check('S31 SC4: 토큰 넣기 says it is expanded', q('[data-key="limit-token-open"]')?.getAttribute('aria-expanded') === 'true');
  check('S31 SC4: the field label and help', q('.limit-body .field label')?.textContent === '토큰' && q('.limit-body .field .help')?.textContent === '토큰은 이 탭에서만 사용하고, 절대 수집하지 않아요.');
  field!.value = FAKE_TOKEN;
  field!.dispatchEvent(new Event('input', { bubbles: true }));
  current = growthGitHub({ history: HISTORY, token: FAKE_TOKEN }).fetch;
  const mark = sent.length;
  click('growth-retry');
  await until(() => ui.store.get().growth?.busy === false);
  const after = sent.slice(mark);
  check('S31 SC4: 다시 시도 with the token finishes the same two picks', !q('.limit-panel') && (q('.growth-slider-head .muted')?.textContent ?? '').startsWith('시점 2개 중'), { text: q('.growth-slider-head .muted')?.textContent });
  check('S31 SC4: picks unchanged', picked() === '고른 커밋 2개', { picked: picked() });
  check('S31 SC4: the token went only to api.github.com, never in an address', after.length > 0 && after.every((r) => !r.url.includes(FAKE_TOKEN) && (!r.auth || r.url.startsWith('https://api.github.com/'))), { after: after.slice(0, 5) });
  check('S31 SC4: the token is not on the page', !(document.body.textContent ?? '').includes(FAKE_TOKEN));
}

/** Draws one case and stops, for a screenshot. */
async function shot(name: string): Promise<void> {
  const gh = growthGitHub({ history: HISTORY, limitAfter: name === 'error' ? 3 : undefined });
  const view = await mainView(growthGitHub({ history: HISTORY }).fetch);
  const deps = depsWith(gh.fetch);
  const ui = mount(view, name === 'loading' ? { ...deps, series: (ref, opts) => new Promise<GrowthSeries>(() => (opts.onSnapshot?.(2, 3), void ref)) } : deps);
  await openGrowth(ui.store, deps);
  if (name !== 'empty') {
    for (const i of [0, 40, 99]) ui.store.set(togglePick(ui.store.get(), ui.store.get().growth!.pages[0].items[i].sha));
    if (name === 'loading') void buildGrowth(ui.store, { ...deps, series: (ref, opts) => new Promise<GrowthSeries>(() => (opts.onSnapshot?.(2, 3), void ref)) });
    else await buildGrowth(ui.store, deps);
  }
  document.title = 'ready';
}

async function main(): Promise<void> {
  const shotCase = new URLSearchParams(location.search).get('shot');
  if (shotCase) return shot(shotCase);
  await pickerCase();
  await limitCase();
  check('no error thrown on the page', pageErrors.length === 0, { pageErrors });
  await fetch('/__growth_result', { method: 'POST', body: JSON.stringify(rows) });
}

main().catch((e) => fetch('/__growth_result', { method: 'POST', body: JSON.stringify([...rows, { name: 'page', ok: false, detail: String(e?.stack ?? e) }]) }));
