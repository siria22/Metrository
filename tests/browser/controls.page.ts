// Drives the real SC2 and SC3 screen in the browser (S15). `?shot=<state>` stops at a state for a screenshot;
// without it the page runs every check and POSTs the rows to /__controls_result.
export {};

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const until = async (cond: () => boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};
const github = () => (window as unknown as { __github: string[] }).__github;
const svgText = () => $('.map-area svg')?.outerHTML ?? '';
const click = (key: string) => $<HTMLElement>(`[data-key="${key}"]`)!.click();
const value = (key: string) => $<HTMLInputElement>(`[data-key="${key}"]`)!.value;
const analysed = () => Number(($('.scope-count')?.textContent ?? '').replace(/\D/g, ''));
const rows: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => rows.push({ name, ok, detail: detail === undefined ? undefined : String(detail) });

async function main() {
  const shot = new URLSearchParams(location.search).get('shot');
  await until(() => !!$('.map-area svg') && !!$('.panel'), 'first map and panel');
  if (shot === 'sc2') return;
  const fetched = github().length;
  check('panel is 440px wide', Math.round($('.panel')!.getBoundingClientRect().width) === 440, $('.panel')!.getBoundingClientRect().width);
  check('detailed is pressed after the first map', $('[data-key="preset-detailed"]')!.getAttribute('aria-pressed') === 'true');
  const expect: [string, number, number][] = [['normal', 9, 50], ['detailed', 12, 80], ['simple', 6, 30]];
  for (const [id, lines, stations] of expect) {
    const before = svgText();
    click(`preset-${id}`);
    await until(() => $(`[data-key="preset-${id}"]`)?.getAttribute('aria-pressed') === 'true', `${id} pressed`);
    check(`${id}: sliders ${lines}/${stations}`, value('lines') === String(lines) && value('stations') === String(stations), `${value('lines')}/${value('stations')}`);
    // v3 S27 deleted the result line under the map (PRD R8): count the drawn stations and legend rows instead.
    const st = document.querySelectorAll('.map-area svg circle.st, .map-area svg circle.st-x').length;
    const ln = document.querySelectorAll('.map-area svg g.lg').length;
    check(`${id}: result within the sliders`, st > 0 && st <= stations && ln > 0 && ln <= lines, `${st} stations, ${ln} lines`);
    check(`${id}: svg drawn`, svgText().length > 0, before.length);
  }
  check('presets made no GitHub request', github().length === fetched, github().slice(fetched).join(' '));

  const range = $<HTMLInputElement>('[data-key="stations"]')!;
  range.value = '40';
  range.dispatchEvent(new Event('input', { bubbles: true }));
  range.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => value('stations') === '40', 'stations 40');
  check('station slider redraws without a request', github().length === fetched);

  click('theme-night');
  await until(() => $('[data-key="theme-night"]')?.getAttribute('aria-pressed') === 'true', 'night pressed');
  click('aspect-square');
  await until(() => $('[data-key="aspect-square"]')?.getAttribute('aria-pressed') === 'true', 'square pressed');
  const svg = $('.map-area svg')!;
  check('square aspect draws a square map', svg.getAttribute('width') === svg.getAttribute('height'), `${svg.getAttribute('width')}x${svg.getAttribute('height')}`);
  click('theme-paper');
  click('aspect-auto');
  check('theme and aspect made no GitHub request', github().length === fetched);

  click('advanced');
  await until(() => !!$('.advanced'), 'advanced open');
  if (shot === 'sc3') return;
  check('default excludes on', $<HTMLInputElement>('[data-key="scope-defaults"]')!.checked);
  check('analysed count shown', /분석한 파일 \d+개/.test($('.scope-count')!.textContent ?? ''), $('.scope-count')!.textContent);
  check('no examples row with default excludes', !$('[data-path="examples"]'));
  const n0 = analysed();
  const t = $<HTMLInputElement>('[data-key="scope-defaults"]')!;
  t.click();
  await until(() => !$('.scope-count .progress') && analysed() > n0, 'more files analysed');
  check('default excludes off: analysed count rises', analysed() > n0, `${n0} -> ${analysed()}`);
  check('examples row appears', !!$('[data-path="examples"]'));
  check('only the new files were fetched', github().slice(fetched).every((u) => /examples\/|vite\.config/.test(u)), github().slice(fetched).join(' '));

  const search = $<HTMLInputElement>('[data-key="tree-search"]')!;
  search.focus();
  search.value = 'layoutt';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => !!$('.tree-empty'), 'empty search');
  check('empty search text', ($('.tree-empty')!.textContent ?? '').startsWith("'layoutt'에 맞는 파일이나 폴더가 없어요."));
  check('search keeps focus', (document.activeElement as HTMLElement)?.dataset.key === 'tree-search');
  if (shot === 'empty') return;
  search.value = '';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => !!$('[data-path="examples"]'), 'tree back');

  // SC3 오류: the fewest lines and stations, then include files without a station until one is refused.
  const set = async (key: string, v: number) => {
    const r = $<HTMLInputElement>(`[data-key="${key}"]`)!;
    r.value = String(v);
    r.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => value(key) === String(v) || Number(value(key)) > v, `${key} ${v}`);
  };
  await set('lines', 2);
  await set('stations', 10);
  click('tree-open-src');
  await until(() => !!$('[data-path="src/m0.ts"]'), 'src open');
  const refusedBefore = github().length;
  for (let i = 0; i < 12 && !$('.advanced .alert-error'); i++) {
    const box = $<HTMLInputElement>(`[data-key="tree-in-src/m${i}.ts"]`);
    if (box && !box.checked) {
      box.click();
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  const alert = $('.advanced .alert-error');
  check('a check over the cap is refused above the tree', !!alert && /더 포함할 수 있는 역 \d+개를 넘어요\./.test(alert.textContent ?? ''), alert?.textContent);
  check('the refusal sits right above the tree header', alert?.nextElementSibling?.classList.contains('tree-head') === true);
  check('tree checks made no GitHub request', github().length === refusedBefore);
  if (shot === 'refused') return;

  click('controls-close');
  await until(() => !$('.panel') && !!$('[data-key="controls-open"]')?.offsetWidth, 'panel closed');
  check('closing the panel puts 노선도 설정 in the header row (v3 S27)', !!$('.map-head [data-key="controls-open"]')?.offsetWidth);
  click('controls-open');
  await until(() => !!$('.panel'), 'panel back');
  check('panel opens again', !!$('.panel'));
}

main()
  .catch((e) => check('page', false, e))
  .finally(() => {
    if (new URLSearchParams(location.search).get('shot')) return;
    void fetch('/__controls_result', { method: 'POST', body: JSON.stringify(rows) });
  });
