// Drives the real SC2 screen (src/ui/main.ts) over the fake GitHub of tests/browser/df31.html (diff DF31): a build from
// the load panel and a scope toggle that hit the rate limit open the same 호출 한도 패널 as SC1 and SC4 (Figma 152:855).
// In the load panel 「토큰 넣기」 moves focus to its token field; above the map it opens a token field inside the panel
// whose Enter tries the blocked build or scope toggle again. A secondary limit gives the line without a time.
// Only fake tokens; the rows are POSTed to /__df31_result for tests/browser/df31.slow.ts.
import { screenCopy } from '../../src/design/copy';

const W = window as unknown as { __limit: string; __spent: string | null; __auth: string[]; __reset: number };
const ko = screenCopy.ko;
const TOKEN_A = 'github_pat_FAKE_FOR_QA_ONLY';
const TOKEN_B = 'github_pat_FAKE_FOR_QA_ONLY_B';

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const until = async (cond: () => boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};
const click = (key: string) => $<HTMLElement>(`[data-key="${key}"]`)!.click();
const activeKey = () => (document.activeElement as HTMLElement | null)?.dataset.key ?? null;
const type = (key: string, value: string) => {
  const input = $<HTMLInputElement>(`[data-key="${key}"]`)!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const enter = (key: string) => $<HTMLElement>(`[data-key="${key}"]`)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
const rows: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => rows.push({ name, ok, detail: detail === undefined ? undefined : JSON.stringify(detail) });
const OLD = ['한 시간쯤 뒤에 다시 시도해 주세요', 'Try again in about an hour'];

/** The panel's alert, title, three lines and two links, as on SC1 and SC4. */
function panelRows(where: string, sel: string, refill: string): void {
  const panel = $(sel);
  check(`${where}: the panel is there`, !!panel);
  check(`${where}: the alert`, panel?.querySelector('.alert p')?.textContent === ko.rateLimit.alert, panel?.querySelector('.alert')?.textContent);
  check(`${where}: the title`, panel?.querySelector('.limit-title')?.textContent === ko.rateLimit.title);
  const lines = [...(panel?.querySelectorAll('.limit-line') ?? [])].map((p) => p.textContent);
  check(`${where}: 60 and 5,000 per hour and the refill line`, lines.join('|') === [ko.rateLimit.anonymous, ko.rateLimit.token, refill].join('|'), lines);
  const links = [...(panel?.querySelectorAll('.limit-links button') ?? [])].map((b) => b.textContent);
  check(`${where}: 토큰 넣기 and the guide link`, links.join('|') === [ko.rateLimit.addToken, ko.form.guideLink].join('|'), links);
  const text = document.body.textContent ?? '';
  check(`${where}: the old one-line alert is gone`, !OLD.some((t) => text.includes(t)));
  check(`${where}: one panel on screen`, document.querySelectorAll('.limit-panel').length === 1, document.querySelectorAll('.limit-panel').length);
}

async function main() {
  await until(() => !!$('.map-area svg'), 'first map');
  if ($('[data-key="locale-ko"]')?.getAttribute('aria-pressed') === 'false') {
    click('locale-ko');
    await until(() => $('[data-key="locale-ko"]')?.getAttribute('aria-pressed') === 'true', 'Korean');
  }
  const timed = ko.rateLimit.refill(W.__reset * 1000);

  // 1. 다른 저장소 불러오기 → 노선도 만들기 with the anonymous limit spent: the panel under the load panel's button.
  W.__limit = 'anon';
  click('load-open');
  await until(() => !!$('[data-key="load-build"]'), 'load panel');
  click('load-build');
  await until(() => !!$('.load-notice .limit-panel'), 'panel in the load panel');
  panelRows('load panel', '.load-notice .limit-panel', timed);
  check('load panel: the refill time reads 오전/오후 h:mm', /^한도는 (오전|오후) \d{1,2}:\d\d에 다시 차요\.$/.test(timed), timed);
  click('limit-token-open');
  check('load panel: 토큰 넣기 focuses its token field', activeKey() === 'load-token', activeKey());
  check('load panel: no second token field', !$('[data-key="limit-token"]'));
  click('guide-open-limit');
  check('load panel: the guide link opens 토큰 발급 안내', $('.guide h2')?.textContent === ko.tokenGuide.title);
  click('guide-close');
  check('load panel: closing the guide gives focus back', activeKey() === 'guide-open-limit', activeKey());

  // 2. The load panel closed: the same failure shows the panel above the map, with a token field inside it.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await until(() => !!$('.map-side .notice .limit-panel'), 'panel above the map');
  panelRows('above the map', '.map-side .notice .limit-panel', timed);
  check('above the map: the token field starts closed', !$('[data-key="limit-token"]') && $('[data-key="limit-token-open"]')?.getAttribute('aria-expanded') === 'false');
  const box = $('.map-side .notice .limit-panel')!.getBoundingClientRect();
  check('above the map: the panel is at most 520px wide and inside the screen', box.width <= 520.5 && box.right <= document.documentElement.clientWidth, box.width);
  click('limit-token-open');
  await until(() => !!$('[data-key="limit-token"]'), 'token field in the panel');
  check('above the map: 토큰 넣기 opens the field and focuses it', activeKey() === 'limit-token' && $('[data-key="limit-token-open"]')?.getAttribute('aria-expanded') === 'true', activeKey());
  check('above the map: the field has the panel label', $('label[for="limit-token"]')?.textContent === ko.rateLimit.tokenLabel);
  const before = W.__auth.length;
  type('limit-token', TOKEN_A);
  enter('limit-token');
  await until(() => !$('.limit-panel') && !!$('.map-area svg') && !$('.map-area.dim'), 'build again with the token');
  check('above the map: Enter builds again with the token', W.__auth.slice(before).includes(TOKEN_A) && !W.__auth.slice(before).includes(''), W.__auth.slice(before));

  // 3. 테스트 파일 포함 with the token spent (git/blobs answers 403): the panel above the map, Enter toggles again.
  W.__limit = 'none';
  W.__spent = TOKEN_A;
  click('advanced');
  await until(() => !!$('[data-key="scope-tests"]'), 'advanced settings');
  const tests = () => $<HTMLInputElement>('[data-key="scope-tests"]')!;
  check('scope: 테스트 파일 포함 starts off', !tests().checked);
  tests().click();
  await until(() => !!$('.map-side .notice .limit-panel'), 'panel after the scope toggle');
  await until(() => !tests().disabled, 'toggle enabled');
  panelRows('scope', '.map-side .notice .limit-panel', timed);
  check('scope: the toggle went back', !tests().checked);
  check('scope: the token field starts closed for the new map', !$('[data-key="limit-token"]'));
  click('limit-token-open');
  await until(() => !!$('[data-key="limit-token"]'), 'token field after the scope toggle');
  const mark = W.__auth.length;
  type('limit-token', TOKEN_B);
  enter('limit-token');
  await until(() => !$('.limit-panel') && tests().checked && !tests().disabled, 'scope toggle again');
  check('scope: Enter turns 테스트 파일 포함 on again with the new token', tests().checked && W.__auth.slice(mark).length > 0 && W.__auth.slice(mark).every((t) => t === TOKEN_B), W.__auth.slice(mark));

  // 4. A secondary limit (retry-after, no reset time) from the load panel: the line without a time.
  W.__spent = null;
  W.__limit = 'anon-secondary';
  click('load-open');
  await until(() => !!$('[data-key="load-token"]'), 'load panel again');
  type('load-token', '');
  click('load-build');
  await until(() => !!$('.load-notice .limit-panel'), 'secondary panel');
  const line = $('.load-notice [data-key="limit-refill"]')?.textContent ?? '';
  check('secondary limit: the refill line has no time', line === ko.rateLimit.refill(null) && !/\d:\d\d/.test(line), line);
}

main()
  .catch((e) => check('page', false, String(e?.stack ?? e)))
  .finally(() => void fetch('/__df31_result', { method: 'POST', body: JSON.stringify(rows) }));
