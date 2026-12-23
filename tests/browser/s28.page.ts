// Drives the real SC2 and SC3 screen in the browser (S28): files not fetched (AC4-2, R21), files left off the map
// (R22) and scope toggles whose fetches all fail (AC4-1). POSTs the rows to /__s28_result.
export {};

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const until = async (cond: () => boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};
const svgText = () => $('.map-area svg')?.outerHTML ?? '';
const click = (key: string) => $<HTMLElement>(`[data-key="${key}"]`)!.click();
const notices = () => [...document.querySelectorAll('.notice .alert')].map((a) => (a.textContent ?? '').trim());
const analysed = () => Number(($('.scope-count')?.textContent ?? '').replace(/\D/g, ''));
/**
 * The station count in the screen map's stats line, which follows the screen language (diff DF13): 「역 m개」 on a
 * Korean screen, 「m stations」 on an English one. NaN when neither form is there.
 */
const stations = () => {
  const m = /역 ([\d,]+)개|([\d,]+) stations?/.exec($('.map-area svg .hd-stats')?.textContent ?? '');
  return m ? Number((m[1] ?? m[2]).replace(/,/g, '')) : NaN;
};
const excluded = () => Number(/현재 노선도에서 제외된 파일: (\d+)개/.exec($('[data-key="excluded-files"]')?.textContent ?? '')?.[1] ?? NaN);
const rows: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => rows.push({ name, ok, detail: detail === undefined ? undefined : String(detail) });

async function main() {
  await until(() => !!$('.map-area svg') && !!$('.panel'), 'first map and panel');
  if ($('[data-key="locale-ko"]')?.getAttribute('aria-pressed') === 'false') {
    click('locale-ko');
    await until(() => $('[data-key="locale-ko"]')?.getAttribute('aria-pressed') === 'true', 'Korean');
  }

  // AC4-2: three bodies failed on the first map (SC2, advanced settings folded).
  check('F-3a first map names the three files', notices().includes('파일 3개를 받지 못해 빼고 그렸어요.'), notices().join(' | '));
  check('F-3b the map has a station', stations() >= 1, stations());
  click('advanced');
  await until(() => !!$('[data-key="excluded-files"]'), 'advanced settings open');
  check('F-3a the notice stays with advanced settings open', notices().includes('파일 3개를 받지 못해 빼고 그렸어요.'), notices().join(' | '));
  const line = $('[data-key="excluded-files"]')!;
  const head = $('.tree-head')!;
  check('F-3c the line sits above the file tree', !!(line.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING), line.textContent);
  check('F-3d n = analysed − stations (first map)', excluded() === analysed() - stations(), `${excluded()} = ${analysed()} - ${stations()}`);
  // Fewer lines and stations: files leave the map and the line follows.
  for (const [key, v] of [['lines', 2], ['stations', 10]] as const) {
    const r = $<HTMLInputElement>(`[data-key="${key}"]`)!;
    r.value = String(v);
    r.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => Number($<HTMLInputElement>(`[data-key="${key}"]`)!.value) <= Math.max(v, 4), `${key} ${v}`);
  }
  check('F-3d n = analysed − stations (10 stations)', excluded() === analysed() - stations() && excluded() > 0, `${excluded()} = ${analysed()} - ${stations()}`);

  // AC4-1: every body fails; 테스트 파일 포함 on, then 기본 제외 off.
  (window as unknown as { __allFail: boolean }).__allFail = true;
  const toggles: [string, boolean, string, string][] = [
    ['scope-tests', false, '테스트 파일 포함', '새 파일을 하나도 받지 못해 테스트 파일 포함을 되돌렸어요. 네트워크 연결을 확인하고 다시 켜 주세요.'],
    ['scope-defaults', true, '기본 제외', '새 파일을 하나도 받지 못해 기본 제외를 되돌렸어요. 네트워크 연결을 확인하고 다시 꺼 주세요.'],
  ];
  for (const [key, was, name, text] of toggles) {
    const files = analysed();
    const svg = svgText();
    const box = $<HTMLInputElement>(`[data-key="${key}"]`)!;
    check(`${name}: starts ${was ? 'on' : 'off'}`, box.checked === was);
    box.click();
    await until(() => notices().some((t) => t.startsWith('새 파일을 하나도 받지 못해') && t.includes(name)), `${name} reverted`);
    await until(() => !$<HTMLInputElement>(`[data-key="${key}"]`)!.disabled, `${name} enabled`);
    check(`${name}: toggle back ${was ? 'on' : 'off'}`, $<HTMLInputElement>(`[data-key="${key}"]`)!.checked === was);
    check(`${name}: the alert says why`, notices().includes(text), notices().join(' | '));
    check(`${name}: the alert is an error above the map`, !!$('.map-side .notice .alert-error'));
    check(`${name}: analysed count unchanged`, analysed() === files, `${files} -> ${analysed()}`);
    check(`${name}: map unchanged`, svgText() === svg);
  }
}

main()
  .catch((e) => check('page', false, e))
  .finally(() => void fetch('/__s28_result', { method: 'POST', body: JSON.stringify(rows) }));
