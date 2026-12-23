// Loaded after src/ui/main.ts by tests/browser/s25.slow.ts only. Drives the real app page and posts what it measured
// to /__s25_result. Mode from `?s25=`: `layout` (AC1-1: SC1 copy, form order and widths, words not split), `guide`
// (AC1-2: SC6 from both links, centred, Esc and 닫기 give focus back, English guide) or `lock` (AC1-3: a held
// GitHub answer locks the three parts, steps under the button, the button stays put, unlock on finish and failure).
type Measured = Record<string, unknown>;
export {};

const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | null | undefined | false, what: string, ms = 20000): Promise<T> {
  void fetch('/__s25_log', { method: 'POST', body: what });
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await wait(30);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const $ = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel);
const rect = (sel: string) => {
  const r = $(sel)?.getBoundingClientRect();
  return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
};
const hangul = (s: string) => (s.match(/[\u3131-\u318E\uAC00-\uD7A3]/g) ?? []).length;
const activeKey = () => (document.activeElement as HTMLElement | null)?.dataset.key ?? null;

function type(sel: string, value: string): void {
  const el = $<HTMLInputElement>(sel)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function key(k: string): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
}

/** Words of an element's text (split at spaces) that the browser laid out over more than one line. */
function splitWords(el: Element): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data;
    for (const m of text.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, m.index!);
      range.setEnd(node, m.index! + m[0].length);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
      if (tops.size > 1) out.push(m[0]);
    }
  }
  return out;
}
const lineCount = (el: Element) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
};

/** Elements of the app sticking out of the viewport width. */
function outside(): string[] {
  const w = document.documentElement.clientWidth;
  const out: string[] = [];
  for (const el of document.querySelectorAll('#app *')) {
    if (el.parentElement?.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.left < -0.5 || r.right > w + 0.5) out.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''}`);
  }
  return out;
}

async function layout(r: Measured): Promise<void> {
  await until(() => $('[data-key="build"]'), 'first screen');
  await wait(200);
  const form = rect('.first-form')!;
  const repo = rect('[data-key="repo"]')!;
  const langs = $('#repo-langs');
  r.page = { innerWidth, clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth };
  r.outside = outside();
  r.headline = $('h1.headline')?.textContent;
  r.intro = [...document.querySelectorAll('.intro p')].map((p) => p.textContent);
  r.placeholder = $<HTMLInputElement>('[data-key="repo"]')!.placeholder;
  r.langs = { text: langs?.textContent, belowRepo: !!langs && langs.getBoundingClientRect().top >= repo.bottom, aboveToken: !!langs && langs.getBoundingClientRect().bottom <= rect('[data-key="token"]')!.top };
  // The token field shows with no toggle: visible, enabled, and no button on SC1 that unfolds it.
  const token = rect('[data-key="token"]');
  r.token = { visible: !!token && token.height > 0, toggles: document.querySelectorAll('main.first [aria-controls="token-sheet"], main.first [aria-expanded]').length, topToken: !!$('[data-key="top-token"]') };
  const build = rect('[data-key="build"]')!;
  const link = rect('[data-key="guide-open"]')!;
  r.order = { buildBelowToken: build.top >= token!.bottom, buildBelowLink: build.top >= link.bottom, linkBelowToken: link.top >= token!.bottom };
  r.buildWidth = { build: build.width, form: form.width, left: build.left - form.left };
  const korean = ['h1.headline', ...[...document.querySelectorAll('.intro p')].map((_, i) => `.intro p:nth-child(${i + 1})`)];
  r.split = Object.fromEntries(korean.map((sel) => [sel, splitWords($(sel)!)]));
  r.lines = Object.fromEntries(korean.map((sel) => [sel, lineCount($(sel)!)]));
  r.wordBreak = getComputedStyle(document.body).wordBreak;
  r.overflowWrap = getComputedStyle(document.body).overflowWrap;
}

async function guide(r: Measured): Promise<void> {
  await until(() => $('[data-key="guide-open"]'), 'guide link');
  // AC1-2 first line: the link under the token field opens SC6 in the middle of the screen, in Korean.
  $<HTMLButtonElement>('[data-key="guide-open"]')!.click();
  const box = await until(() => $('.guide'), 'guide overlay');
  await wait(100);
  const b = box.getBoundingClientRect();
  const text = box.textContent ?? '';
  r.open1 = {
    centreX: Math.abs((b.left + b.right) / 2 - document.documentElement.clientWidth / 2),
    centreY: Math.abs((b.top + b.bottom) / 2 - innerHeight / 2),
    width: b.width,
    role: box.getAttribute('role'),
    modal: box.getAttribute('aria-modal'),
    hangul: hangul(text),
    menus: ['Settings', 'Developer settings', 'Fine-grained tokens', 'Contents', 'Read-only', 'Generate new token', 'Token name', 'Description', 'All repositories', 'Add permissions'].filter((m) => !text.includes(m)),
    steps: box.querySelectorAll('.guide-steps li').length,
    focus: activeKey(),
    create: $<HTMLAnchorElement>('[data-key="guide-create"]')?.href,
    docs: $<HTMLAnchorElement>('[data-key="guide-docs"]')?.href,
    newTab: $<HTMLAnchorElement>('[data-key="guide-docs"]')?.target,
    behindInert: !!$('main.first')?.closest('[inert]') || ($('main.first') as HTMLElement | null)?.inert === true,
  };
  // AC1-2 second line: Esc closes it and focus goes back to the link.
  key('Escape');
  await until(() => !$('.guide'), 'guide closed');
  await wait(50);
  r.close1 = { closed: !$('.guide'), focus: activeKey() };

  // AC1-2 third line: a wrong token gives the token error, and its link opens the same overlay.
  type('[data-key="repo"]', 'honojs/hono');
  type('[data-key="token"]', FAKE_TOKEN);
  $<HTMLButtonElement>('[data-key="build"]')!.click();
  await until(() => $('[data-key="guide-open-error"]'), 'token error link');
  const alert = $('.notice-first .alert-error');
  const build = rect('[data-key="build"]')!;
  r.tokenError = { text: alert?.textContent, belowButton: (alert?.getBoundingClientRect().top ?? 0) >= build.bottom };
  $<HTMLButtonElement>('[data-key="guide-open-error"]')!.click();
  await until(() => $('.guide'), 'guide overlay from the error');
  r.open2 = { title: $('#guide-title')?.textContent, focus: activeKey() };
  $<HTMLButtonElement>('[data-key="guide-close"]')!.click();
  await until(() => !$('.guide'), 'guide closed again');
  await wait(50);
  r.close2 = { focus: activeKey() };
  // Backdrop click also closes.
  $<HTMLButtonElement>('[data-key="guide-open"]')!.click();
  await until(() => $('.guide'), 'guide for backdrop');
  $<HTMLElement>('.guide-overlay')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await until(() => !$('.guide'), 'guide closed by backdrop');

  // The screen language decides the guide's language.
  $<HTMLButtonElement>('[data-key="locale-en"]')!.click();
  await wait(100);
  $<HTMLButtonElement>('[data-key="guide-open"]')!.click();
  const en = await until(() => $('.guide'), 'English guide');
  r.english = { hangul: hangul(en.textContent ?? ''), docs: $<HTMLAnchorElement>('[data-key="guide-docs"]')?.href, title: $('#guide-title')?.textContent };
  key('Escape');
}

async function lock(r: Measured): Promise<void> {
  await until(() => $('[data-key="build"]'), 'first screen');
  await wait(200);
  type('[data-key="repo"]', 'honojs/hono');
  const before = rect('[data-key="build"]')!;
  (window as unknown as { __s25HoldOn: () => void }).__s25HoldOn();
  $<HTMLButtonElement>('[data-key="build"]')!.click();
  await until(() => $('.notice-first .steps'), 'steps');
  await wait(100);
  const during = rect('[data-key="build"]')!;
  const steps = rect('.notice-first')!;
  const disabled = (sel: string) => $<HTMLInputElement | HTMLButtonElement>(sel)?.disabled === true;
  const dim = (sel: string) => Number(getComputedStyle($(sel)!).opacity);
  r.held = {
    repo: disabled('[data-key="repo"]'),
    token: disabled('[data-key="token"]'),
    build: disabled('[data-key="build"]'),
    dimmed: [dim('[data-key="build"]'), dim('.field:has([data-key="repo"])'), dim('.field:has([data-key="token"])')],
    stepsBelow: steps.top >= during.bottom,
    gap: steps.top - during.bottom,
    moved: Math.max(Math.abs(before.top - during.top), Math.abs(before.left - during.left), Math.abs(before.width - during.width)),
    label: $('[data-key="build"]')?.textContent,
  };
  (window as unknown as { __s25Release: () => void }).__s25Release();
  await until(() => $('.map-area svg'), 'map');
  // The form is gone once the map shows; the brand brings SC1 back to measure the same three (CASES C-2, RC15).
  $<HTMLButtonElement>('[data-key="brand"]')!.click();
  await until(() => $('[data-key="build"]'), 'first screen again');
  r.afterMap = { repo: disabled('[data-key="repo"]'), token: disabled('[data-key="token"]'), build: disabled('[data-key="build"]') };

  // A failed build unlocks too.
  type('[data-key="repo"]', 'nobody/nothing-here');
  (window as unknown as { __s25HoldOn: () => void }).__s25HoldOn();
  $<HTMLButtonElement>('[data-key="build"]')!.click();
  await until(() => $('.notice-first .steps'), 'steps of the failing build');
  r.heldFail = { repo: disabled('[data-key="repo"]'), token: disabled('[data-key="token"]'), build: disabled('[data-key="build"]') };
  (window as unknown as { __s25Release: () => void }).__s25Release();
  await until(() => $('.notice-first .alert-error'), 'error alert');
  r.afterFail = { repo: disabled('[data-key="repo"]'), token: disabled('[data-key="token"]'), build: disabled('[data-key="build"]'), errorBelow: rect('.notice-first')!.top >= rect('[data-key="build"]')!.bottom };
}

async function main(): Promise<void> {
  const mode = new URLSearchParams(location.search).get('s25');
  const r: Measured = { mode };
  try {
    if (mode === 'layout') await layout(r);
    else if (mode === 'guide') await guide(r);
    else await lock(r);
  } catch (e) {
    r.failure = String(e);
  }
  await wait(200);
  r.errors = (window as unknown as { __s18Errors: string[] }).__s18Errors;
  await fetch('/__s25_result', { method: 'POST', body: JSON.stringify(r) });
}

void main();
