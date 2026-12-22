// In-page driver for tests/browser/s32.slow.ts (S32). The slow test injects this module before src/ui/main.ts.
// It answers GitHub with a fake built from the ky fixture, replaces the share sheet (`navigator.share`, `canShare`),
// `window.open` and the clipboard with recorders, drives the real screen (SC1, SC2, SC5) and POSTs what it saw to
// /__s32_result. Nothing reaches X, Facebook or GitHub. The fake token is never posted: results only say whether a
// string held it.
export {};

const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';
const realFetch = window.fetch.bind(window);

type FixtureGraph = { files: { id: string; loc: number }[]; edges: { from: string; to: string }[] };
let fixture: Promise<FixtureGraph> | null = null;
const graph = (): Promise<FixtureGraph> => (fixture ??= realFetch('/tests/fixtures/sindresorhus__ky.json').then((r) => r.json() as Promise<FixtureGraph>));

function relative(from: string, to: string): string {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  const up = a.length - i;
  return (up === 0 ? './' : '../'.repeat(up)) + b.slice(i).join('/');
}

async function body(path: string): Promise<string> {
  const g = await graph();
  return g.edges
    .filter((e) => e.from === path)
    .map((e) => `import '${relative(e.from, e.to)}';`)
    .join('\n');
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const REPOS: Record<string, { owner: string; name: string; private: boolean }> = {
  'sindresorhus/ky': { owner: 'sindresorhus', name: 'ky', private: false },
  'acme/secret': { owner: 'acme', name: 'secret', private: true },
};

/** Fake api.github.com and raw.githubusercontent.com. A private repository answers 404 without the right token. */
async function fakeGitHub(url: URL, auth: string | null): Promise<Response> {
  const parts = url.pathname.split('/').filter(Boolean);
  if (url.hostname === 'raw.githubusercontent.com') {
    const key = `${parts[0]}/${parts[1]}`;
    if (!REPOS[key] || REPOS[key].private) return new Response('', { status: 404 });
    return new Response(await body(decodeURIComponent(parts.slice(3).join('/'))));
  }
  if (parts[0] !== 'repos') return json({ message: 'Not Found' }, 404);
  const repo = REPOS[`${parts[1]}/${parts[2]}`];
  if (!repo || (repo.private && auth !== `Bearer ${FAKE_TOKEN}`)) return json({ message: 'Not Found' }, 404);
  const rest = parts.slice(3);
  if (rest.length === 0) return json({ name: repo.name, owner: { login: repo.owner }, default_branch: 'main', private: repo.private });
  if (rest[0] === 'git' && rest[1] === 'trees') {
    const g = await graph();
    return json({ sha: 'tree0', truncated: false, tree: g.files.map((f, i) => ({ path: f.id, type: 'blob', sha: `b${i}`, size: f.loc * 30 })) });
  }
  if (rest[0] === 'git' && rest[1] === 'blobs') {
    const file = (await graph()).files[Number(decodeURIComponent(rest[2] ?? '').slice(1))];
    return file ? new Response(await body(file.id)) : json({ message: 'Not Found' }, 404);
  }
  if (rest[0] === 'commits') return json([{ commit: { committer: { date: '2026-12-19T09:00:00Z' } } }]);
  return json({ message: 'Not Found' }, 404);
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.hostname !== 'api.github.com' && url.hostname !== 'raw.githubusercontent.com') return realFetch(input, init);
  return fakeGitHub(url, new Headers(init?.headers).get('Authorization'));
};

// Recorders. `window.open` never opens anything; the share sheet records what it was handed.
const opens: unknown[][] = [];
window.open = (...args: unknown[]) => (opens.push(args), null);
const shares: ShareData[] = [];
let canShareFiles = true;
const fakeShare = (data: ShareData) => (shares.push(data), Promise.resolve());
const fakeCanShare = (data?: ShareData) => (data?.files ? canShareFiles : true);
function setShareSheet(on: boolean): void {
  Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: on ? fakeShare : undefined });
  Object.defineProperty(navigator, 'canShare', { configurable: true, writable: true, value: on ? fakeCanShare : undefined });
}
setShareSheet(true);
const copied: string[] = [];
let clipboardWorks = true;
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (t: string) => (clipboardWorks ? void copied.push(t) : Promise.reject(new Error('denied'))) },
});
// Count canvas PNG encodes, to see that a private dialog makes no share PNG.
let encodes = 0;
const realToBlob = HTMLCanvasElement.prototype.toBlob;
let failEncode = false;
HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, type?: string, q?: number) {
  encodes++;
  if (failEncode) return cb(null);
  return realToBlob.call(this, cb, type, q);
};
// Downloads: swallow them (the PNG button is only pressed here to make it fail). Other anchors click as usual.
const realAnchorClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
  if (!this.download) realAnchorClick.call(this);
};

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(what: string, get: () => T | null | undefined | false, ms = 30000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await sleep(50);
  }
}
function type(sel: string, value: string): void {
  const el = $<HTMLInputElement>(sel)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const click = (sel: string) => $<HTMLElement>(sel)!.click();
const box = (el: Element | null) => (el ? el.getBoundingClientRect() : null);
const href = (key: string) => $<HTMLAnchorElement>(`[data-key="${key}"]`)?.href ?? null;
const deviceButton = () => $<HTMLButtonElement>('[data-key="share-device"]');
const setPoster = (on: boolean) => {
  const t = $<HTMLInputElement>('[data-key="poster"]')!;
  t.checked = on;
  t.dispatchEvent(new Event('change', { bubbles: true }));
};
const shareKeys = () => [...document.querySelectorAll('.share-buttons [data-key]')].map((e) => e.getAttribute('data-key'));
const shareLabels = () => [...document.querySelectorAll('.share-buttons .btn')].map((e) => e.textContent);
const shareView = (d: ShareData | undefined) =>
  d && { title: d.title, text: d.text, url: d.url, files: d.files ? d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })) : null };

async function post(phase: string, result: unknown): Promise<void> {
  await realFetch(`/__s32_result?phase=${phase}`, { method: 'POST', body: JSON.stringify(result) });
}

async function buildRepo(repo: string): Promise<void> {
  await waitFor('first screen', () => $('[data-key="repo"]'));
  type('[data-key="repo"]', repo);
  click('[data-key="build"]');
  await waitFor('SC2 map', () => $('[data-key="download"]') && $('.map-area')?.getAttribute('aria-label')?.includes(repo));
}

async function phaseA(): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {};
  await waitFor('first screen', () => $('[data-key="repo"]'));
  click('[data-key="locale-ko"]');
  await buildRepo('sindresorhus/ky');

  // Public repository, poster on (AC7-2). The dialog draws at once; the last commit and the share PNG come later.
  click('[data-key="download"]');
  r.lockedAtOpen = deviceButton()?.disabled ?? null;
  const link = $<HTMLInputElement>('[data-key="share-link"]')?.value ?? '';
  r.link = link;
  r.keys = shareKeys();
  r.labels = shareLabels();
  r.xHref = href('share-x');
  r.facebookHref = href('share-facebook');
  r.xTarget = [$('[data-key="share-x"]')?.getAttribute('target'), $('[data-key="share-x"]')?.getAttribute('rel')];
  await waitFor('poster date', () => $('.preview svg text.hd-date'));
  const readyStart = performance.now();
  await waitFor('device share unlocked', () => deviceButton() && !deviceButton()!.disabled);
  r.unlockMs = Math.round(performance.now() - readyStart);

  // Geometry at 1280px (Figma SC5 189:213): field, then the buttons 8px below; buttons 8px apart, wrapping.
  r.space2 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-2'));
  const field = box($('[data-key="share-link"]')?.closest('.field') ?? null);
  const b = shareKeys().map((k) => box($(`[data-key="${k}"]`))!);
  r.fieldToButtons = field && b[0] ? Math.round(b[0].top - field.bottom) : null;
  r.buttonGap = b.length > 1 ? Math.round(b[1].left - b[0].right) : null;
  r.buttonHeights = b.map((x) => Math.round(x.height));
  r.shareInsideDialog = (() => {
    const d = box($('.dialog'));
    return !!d && b.every((x) => x.left >= d.left && x.right <= d.right);
  })();

  // X and Facebook: a click opens the share address in a new tab through window.open; the page stays.
  const before = location.href;
  click('[data-key="share-x"]');
  click('[data-key="share-facebook"]');
  r.opens = opens.slice();
  r.pageStayed = location.href === before;

  // Copy link.
  click('[data-key="copy-link"]');
  await waitFor('copy status', () => $('.copy-status')?.textContent);
  r.copied = copied.slice();
  r.copyStatus = $('.copy-status')?.textContent;

  // Device share: called inside the click (counted right after it), with the poster PNG.
  click('[data-key="share-device"]');
  r.sharesRightAfterClick = shares.length;
  r.shareWithFile = shareView(shares[0]);
  const f = shares[0]?.files?.[0];
  if (f) {
    const bmp = await createImageBitmap(f);
    r.shareFileSize = [bmp.width, bmp.height];
  }
  // The browser refuses files: the link alone.
  canShareFiles = false;
  click('[data-key="share-device"]');
  r.shareNoFiles = shareView(shares[1]);
  canShareFiles = true;
  // Map alone: ready at once, no file.
  setPoster(false);
  await waitFor('map-only preview', () => $('.preview-map svg'));
  r.mapOnlyReady = deviceButton()?.disabled === false;
  click('[data-key="share-device"]');
  r.shareMapOnly = shareView(shares[2]);
  r.mapOnlyKeys = shareKeys();
  setPoster(true);
  await waitFor('poster preview', () => $('.preview svg text.hd-date'));
  await waitFor('device share unlocked again', () => deviceButton() && !deviceButton()!.disabled);

  // PNG failure (Figma SC5 오류 189:257): the alert sits under the button row, above the divider and the share block.
  const rowTopBefore = box($('.btn-row'))!.top;
  failEncode = true;
  click('[data-key="png"]');
  const alert = await waitFor('png alert', () => $('.download-group .alert-error'));
  failEncode = false;
  r.alertAfterButtons = alert.previousElementSibling?.classList.contains('btn-row') ?? false;
  const row = box($('.btn-row'))!;
  const a = box(alert)!;
  const divider = box($('hr.divider'))!;
  const fieldAfter = box($('[data-key="share-link"]'))!;
  r.alertOrder = [row.bottom <= a.top, a.bottom <= divider.top, divider.bottom <= fieldAfter.top];
  r.buttonRowStayed = Math.round(row.top) === Math.round(rowTopBefore);
  r.alertText = alert.textContent;

  // Copy failure: the link field gets the focus with its whole address selected (SYSTEM §4-11).
  clipboardWorks = false;
  click('[data-key="copy-link"]');
  await waitFor('copy failed', () => $('.copy-status.copy-failed'));
  const input = $<HTMLInputElement>('[data-key="share-link"]')!;
  r.copyFailedStatus = $('.copy-status')?.textContent;
  r.copyFailedFocus = document.activeElement === input;
  r.copyFailedSelection = [input.selectionStart, input.selectionEnd, input.value.length];
  clipboardWorks = true;
  click('[data-key="dialog-close"]');

  // A browser with no share sheet: no 「다른 앱으로 공유」, the other three stay.
  setShareSheet(false);
  click('[data-key="download"]');
  await waitFor('dialog', () => $('[data-key="share-link"]'));
  r.noSheetKeys = shareKeys();
  click('[data-key="dialog-close"]');
  setShareSheet(true);

  // English screen: the X text follows the screen language.
  click('[data-key="locale-en"]');
  click('[data-key="download"]');
  await waitFor('dialog', () => $('[data-key="share-x"]'));
  r.enXHref = href('share-x');
  r.enLabels = shareLabels();
  click('[data-key="dialog-close"]');
  click('[data-key="locale-ko"]');

  // Private repository with a fake token (AC7-3), the share sheet present: no share route at all.
  click('[data-key="load-open"]');
  await waitFor('load panel', () => $('[data-key="load-token"]'));
  type('[data-key="load-token"]', FAKE_TOKEN);
  type('[data-key="load-repo"]', 'acme/secret');
  click('[data-key="load-build"]');
  await waitFor('private map', () => $('.map-area')?.getAttribute('aria-label')?.includes('acme/secret'));
  const opensBefore = opens.length;
  const sharesBefore = shares.length;
  click('[data-key="download"]');
  await waitFor('private poster date', () => $('.preview svg text.hd-date'));
  const encodesAtDate = encodes;
  await sleep(1500);
  r.privateEncodes = encodes - encodesAtDate;
  r.privatePresent = ['share-link', 'copy-link', 'share-x', 'share-facebook', 'share-device'].filter((k) => $(`[data-key="${k}"]`) !== null);
  r.privateReason = $('[data-key="private-reason"]')?.textContent;
  const hrefs = [...document.querySelectorAll('a[href]')].map((e) => (e as HTMLAnchorElement).href);
  const strings = [...hrefs, ...[...document.querySelectorAll('input')].map((i) => i.value)];
  r.privateHrefCount = hrefs.length;
  r.privateHrefToken = strings.some((s) => s.includes(FAKE_TOKEN));
  r.privateHrefRepo = strings.some((s) => s.includes('acme/secret') || s.toLowerCase().includes('acme%2fsecret'));
  r.privateOpensOrShares = opens.length - opensBefore + (shares.length - sharesBefore);
  r.anyOpenHasToken = JSON.stringify(opens).includes(FAKE_TOKEN);
  return r;
}

/** The shared address, opened in a fresh page (AC7-2 「새 탭에서 열면 그 저장소의 노선도가 그려진다」). */
async function phaseB(): Promise<Record<string, unknown>> {
  await waitFor('shared map', () => $('.map-area')?.getAttribute('aria-label')?.includes('sindresorhus/ky'));
  const stations = await waitFor('stations', () => document.querySelectorAll('.map-area circle.st, .map-area circle.st-x').length);
  return { search: location.search, stations };
}

async function run(): Promise<void> {
  if (location.hash === '#s32-b') {
    await post('B', await phaseB().catch((e) => ({ error: String(e) })));
    return;
  }
  const a = await phaseA().catch((e) => ({ error: String(e) }));
  await post('A', a);
  if ('error' in a || typeof a.link !== 'string') return;
  location.assign(`${a.link}#s32-b`);
}

void run();
