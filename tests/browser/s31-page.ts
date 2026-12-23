// Page script of tests/browser/s31.html: the real SC1 DOM and build action over a fake GitHub that answers every
// api.github.com request with a spent limit (no real GitHub). Checks CASES H-1 to H-3 (PRD AC6-1) on SC1: the alert
// under 노선도 만들기, the open panel with the 60 and 5,000 lines and the refill time, 토큰 넣기 focusing the token
// field, the guide link opening SC6; a secondary limit (no reset time) gives the line without a time. The rows are
// POSTed to /__s31_result for tests/browser/s31.slow.ts. The SC4 panel is checked in tests/browser/growth.slow.ts.
import { cssDeclarations, tokens } from '../../src/design/tokens';
import '../../src/ui/style.css';
import { screenCopy } from '../../src/design/copy';
import { createEngine } from '../../src/pipeline/engine';
import { build, type Store } from '../../src/ui/actions';
import { fetchRepository } from '../../src/ui/collect';
import { closeGuide, initialState, openGuide, setLocale, setRepoInput, setToken, type AppState } from '../../src/ui/state';
import { render, type Handlers, type ViewEnv } from '../../src/ui/view';

const style = document.createElement('style');
style.textContent = `:root {\n${cssDeclarations(tokens.light)}\n}`;
document.head.append(style);

const root = document.getElementById('app')!;
const engine = createEngine();
const env: ViewEnv = { link: () => null, art: () => '' };
const width = innerWidth;

interface Row {
  name: string;
  ok: boolean;
  detail?: unknown;
}
const rows: Row[] = [];
const pageErrors: string[] = [];
addEventListener('error', (e) => pageErrors.push(String(e.message)));
const check = (name: string, ok: boolean, detail?: unknown) => rows.push({ name: `${width}px ${name}`, ok, detail });

type Limit = 'primary' | 'secondary';
/** Every api.github.com request answers 403 with a spent primary limit, or 429 with `retry-after` (a secondary one). */
function limitedGitHub(kind: Limit, resetSeconds: number): typeof globalThis.fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (!url.startsWith('https://api.github.com/')) return new Response('404: Not Found', { status: 404 });
    const headers: Record<string, string> =
      kind === 'primary' ? { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetSeconds) } : { 'retry-after': '60', 'x-ratelimit-remaining': '42', 'x-ratelimit-reset': String(resetSeconds) };
    return new Response('{"message":"API rate limit exceeded"}', { status: kind === 'primary' ? 403 : 429, headers });
  }) as typeof globalThis.fetch;
}

/** A store that redraws on every change, like main.ts, with the SC1 handlers live. */
function mount(fetch: typeof globalThis.fetch) {
  let state: AppState = initialState('ko');
  const store: Store = { get: () => state, set: (next) => ((state = next), draw()) };
  const live = {
    build: () => void build(store, { collect: (input, opts) => fetchRepository(input, { ...opts, fetch }), engine, frame: async () => {} }),
    repoInput: (v: string) => (state = setRepoInput(state, v)),
    token: (v: string) => (state = setToken(state, v)),
    openGuide: (opener: string) => store.set(openGuide(state, opener)),
    closeGuide: () => store.set(closeGuide(state)),
    locale: (l: 'ko' | 'en') => store.set(setLocale(state, l)),
  };
  // Handlers other steps add are no-ops here.
  const on = new Proxy(live, { get: (t, k) => (t as unknown as Record<string | symbol, unknown>)[k] ?? (() => {}) }) as unknown as Handlers;
  const draw = () => render(root, state, on, env);
  draw();
  return { store, on };
}

const q = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const qa = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => unknown, ms = 20000): Promise<void> {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${fn}`);
    await wait(20);
  }
}
const click = (key: string) => q<HTMLButtonElement>(`[data-key="${key}"]`)!.click();
const activeKey = () => (document.activeElement as HTMLElement | null)?.dataset.key ?? null;
const hangul = /[\u3131-\u318E\uAC00-\uD7A3]/;

/** Types the repository the way a person does and presses 노선도 만들기. */
async function press(ui: ReturnType<typeof mount>): Promise<void> {
  const repo = q<HTMLInputElement>('[data-key="repo"]')!;
  repo.value = 'honojs/hono';
  repo.dispatchEvent(new Event('input', { bubbles: true }));
  click('build');
  await until(() => !ui.store.get().busy && ui.store.get().failure);
}

async function primary(): Promise<void> {
  const reset = Math.floor(Date.now() / 1000) + 3600;
  const ui = mount(limitedGitHub('primary', reset));
  await press(ui);
  const ko = screenCopy.ko.rateLimit;
  const button = q('[data-key="build"]')!.getBoundingClientRect();
  const panel = q('.notice-first .limit-panel');
  const alert = q('.notice-first .limit-panel .alert');
  // H-1a: the alert under 노선도 만들기.
  check('H-1a: the alert text', alert?.querySelector('p')?.textContent === '현재 환경에서의 호출 한도를 모두 소모했어요.', { text: alert?.textContent });
  check('H-1a: the alert is under the button', !!alert && alert.getBoundingClientRect().top >= button.bottom, { alert: alert?.getBoundingClientRect().top, button: button.bottom });
  check('the panel sits 20px under the button (Figma 189:374)', Math.round((panel?.getBoundingClientRect().top ?? 0) - button.bottom) === 20, { gap: (panel?.getBoundingClientRect().top ?? 0) - button.bottom });
  check('the panel takes the form width', Math.abs((panel?.getBoundingClientRect().width ?? 0) - q('.first-form')!.getBoundingClientRect().width) <= 1, { panel: panel?.getBoundingClientRect().width });
  // H-1b to H-1e: the open panel and its lines.
  check('H-1b: the panel is open with its title', q('.limit-body .limit-title')?.textContent === 'GitHub 호출 한도' && q('.limit-body')!.getBoundingClientRect().height > 0);
  const lines = qa('.limit-line').map((p) => p.textContent);
  check('H-1c: 60 per hour per IP, shared by the same IP', lines[0] === '토큰 없이 부르면 IP 주소마다 시간당 60회예요. 같은 IP를 쓰는 사람끼리 나눠 써요.', { lines });
  check('H-1d: 5,000 per hour with a token', lines[1] === '토큰을 넣으면 그 계정마다 시간당 5,000회로 늘어나요.', { lines });
  const d = new Date(reset * 1000);
  const h = d.getHours();
  const want = `한도는 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}에 다시 차요.`;
  check('H-1e: the refill time is x-ratelimit-reset in local 오전/오후 h:mm', lines[2] === want && lines[2] === ko.refill(reset * 1000), { line: lines[2], want });
  const links = qa('.limit-links button');
  check('two links in the panel', links.length === 2 && links[0].textContent === '토큰 넣기' && links[1].textContent === '토큰은 어떻게 발급받나요?', { links: links.map((b) => b.textContent) });
  check('the panel keeps every line inside the screen', document.documentElement.scrollWidth <= document.documentElement.clientWidth, { scroll: document.documentElement.scrollWidth });
  // H-2a: 토큰 넣기 moves focus to the always shown token field.
  click('limit-token-open');
  check('H-2a: focus is on the GitHub 토큰 (PAT) field', activeKey() === 'token' && q('label[for="token"]')?.textContent === 'GitHub 토큰 (PAT)', { active: activeKey() });
  check('SC1 opens no second token field', !q('[data-key="limit-token"]'));
  // H-3a: the guide link opens SC6; closing it gives focus back.
  click('guide-open-limit');
  check('H-3a: the guide link opens 토큰 발급 안내', q('.guide h2')?.textContent === '토큰 발급 안내');
  click('guide-close');
  check('closing SC6 gives focus back to the panel link', activeKey() === 'guide-open-limit', { active: activeKey() });
  // The same panel in English, without Hangul.
  ui.on.locale('en');
  const en = q('.limit-panel')?.textContent ?? '';
  check('English panel has no Hangul', !hangul.test(en) && en.includes('60 requests an hour') && en.includes('5,000 requests an hour'), { en });
}

async function secondary(): Promise<void> {
  const ui = mount(limitedGitHub('secondary', Math.floor(Date.now() / 1000) + 3600));
  await press(ui);
  const line = qa('.limit-line')[2]?.textContent ?? '';
  check('secondary limit: the panel opens', !!q('.notice-first .limit-panel'));
  check('secondary limit: the refill line has no time', line === screenCopy.ko.rateLimit.refill(null) && !/\d:\d\d/.test(line), { line });
}

async function main(): Promise<void> {
  await primary();
  await secondary();
  check('no error thrown on the page', pageErrors.length === 0, { pageErrors });
  await fetch('/__s31_result', { method: 'POST', body: JSON.stringify(rows) });
}

main().catch((e) => fetch('/__s31_result', { method: 'POST', body: JSON.stringify([...rows, { name: 'page', ok: false, detail: String(e?.stack ?? e) }]) }));
