// In-page driver for tests/browser/dialog.slow.ts (S17). The slow test injects this module before src/ui/main.ts.
// It answers GitHub with a fake built from the ky fixture, drives the real screen (SC1, SC2, SC5) and POSTs what it
// saw to /__dialog_result. Results are booleans and numbers only: the fake token never leaves this page.
// v3 (S23): the poster date line is the map head's `text.hd-date` (src/render/render.ts `headLines`); v2 named it `text.date`.
// Diff DF46: the poster draws it (src/render/poster.ts `pushPosterHead`) as the bare date in both image languages.
// diff DF11: the dialog's 이미지 언어 starts on the screen language (Korean here); the driver reads the Korean poster,
// then picks English and reads the English one.
export {};

const FAKE_TOKEN = 'github_pat_FAKE_S17_NOT_A_REAL_TOKEN_0000';
const HANGUL = /[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/;
const realFetch = window.fetch.bind(window);

interface Seen {
  url: string;
  auth: string | null;
}
const requests: Seen[] = [];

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
  const key = `${parts[1]}/${parts[2]}`;
  const repo = REPOS[key];
  if (!repo || (repo.private && auth !== `Bearer ${FAKE_TOKEN}`)) return json({ message: 'Not Found' }, 404);
  const rest = parts.slice(3);
  if (rest.length === 0) return json({ name: repo.name, owner: { login: repo.owner }, default_branch: 'main', private: repo.private });
  if (rest[0] === 'git' && rest[1] === 'trees') {
    const g = await graph();
    return json({ sha: 'tree0', truncated: false, tree: g.files.map((f, i) => ({ path: f.id, type: 'blob', sha: `b${i}`, size: f.loc * 30 })) });
  }
  if (rest[0] === 'git' && rest[1] === 'blobs') {
    // Token-path bodies by blob sha (SYSTEM §4-1 v3): the tree above names file i `b<i>`.
    const file = (await graph()).files[Number(decodeURIComponent(rest[2] ?? '').slice(1))];
    return file ? new Response(await body(file.id)) : json({ message: 'Not Found' }, 404);
  }
  if (rest[0] === 'commits') return json([{ commit: { committer: { date: '2026-12-19T09:00:00Z' } } }]);
  return json({ message: 'Not Found' }, 404);
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.hostname !== 'api.github.com' && url.hostname !== 'raw.githubusercontent.com') return realFetch(input, init);
  const auth = new Headers(init?.headers).get('Authorization');
  requests.push({ url: url.href, auth });
  return fakeGitHub(url, auth);
};

// Downloads: record the file name and read the blob before the page revokes its URL.
const downloads: { name: string; blob: Promise<Blob> }[] = [];
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
  if (this.download) downloads.push({ name: this.download, blob: realFetch(this.href).then((r) => r.blob()) });
};

const copied: string[] = [];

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
const previewSvg = () => $<SVGSVGElement>('.preview svg');
const textHangul = (svg: Element) => [...svg.querySelectorAll('text')].filter((t) => HANGUL.test(t.textContent ?? '')).length;
const svgDoc = (text: string) => new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
const leaks = () => {
  const store = (s: Storage) => Array.from({ length: s.length }, (_, i) => `${s.key(i)}=${s.getItem(s.key(i)!)}`).join('\n');
  return {
    address: location.href.includes(FAKE_TOKEN),
    localStorage: store(localStorage).includes(FAKE_TOKEN),
    sessionStorage: store(sessionStorage).includes(FAKE_TOKEN),
    cookie: document.cookie.includes(FAKE_TOKEN),
  };
};

async function post(phase: string, result: unknown): Promise<void> {
  await realFetch(`/__dialog_result?phase=${phase}`, { method: 'POST', body: JSON.stringify(result) });
}

async function lastDownload(name: string, nth = 1): Promise<Blob> {
  const d = await waitFor(`download ${name} #${nth}`, () => downloads.filter((x) => x.name === name)[nth - 1]);
  return d.blob;
}
const pressed = (key: string) => [...document.querySelectorAll(`[data-key^="${key}-"]`)].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('data-key'));

async function phaseA(): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {};
  await waitFor('first screen', () => $('[data-key="repo"]'));
  click('[data-key="locale-ko"]');
  type('[data-key="repo"]', 'sindresorhus/ky');
  click('[data-key="build"]');
  await waitFor('SC2 map', () => $('[data-key="download"]'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void copied.push(t) } });

  // Public repository, default settings (AC6-1).
  click('[data-key="download"]');
  await waitFor('date on the poster', () => previewSvg()?.querySelector('text.hd-date'));
  const svg = previewSvg()!;
  const link = $<HTMLInputElement>('[data-key="share-link"]')?.value ?? '';
  r.posterSize = [Number(svg.getAttribute('width')), Number(svg.getAttribute('height'))];
  r.linkEndsWithRepo = link.endsWith('?repo=sindresorhus/ky');
  r.linkStartsWithPage = link.startsWith(location.origin + location.pathname);
  r.qrIsLink = svg.querySelector('g.qr')?.getAttribute('data-link') === link;
  r.imageLangPressed = pressed('image-lang');
  r.previewHangulKo = textHangul(svg);
  r.dateTextKo = svg.querySelector('text.hd-date')?.textContent;
  click('[data-key="svg"]');
  r.svgFileHangulKo = textHangul(svgDoc(await (await lastDownload('sindresorhus-ky.svg')).text()));
  // Pick English: the preview and the files follow (diff DF11).
  click('[data-key="image-lang-en"]');
  await waitFor('English poster', () => /\bfiles?\b/.test(previewSvg()?.querySelector('text.hd-stats')?.textContent ?? ''));
  r.imageLangPressedAfter = pressed('image-lang');
  r.previewHangul = textHangul(previewSvg()!);
  r.dateText = previewSvg()!.querySelector('text.hd-date')?.textContent;
  r.sizeText = $('[data-key="size"]')?.textContent;
  r.reasonShownPublic = $('[data-key="private-reason"]') !== null;

  click('[data-key="copy-link"]');
  await waitFor('copy status', () => $('.copy-status')?.textContent);
  r.copiedIsLink = copied.length === 1 && copied[0] === link;
  r.copyStatus = $('.copy-status')?.textContent;

  click('[data-key="svg"]');
  const svgFile = svgDoc(await (await lastDownload('sindresorhus-ky.svg', 2)).text());
  r.svgFileSize = [Number(svgFile.getAttribute('width')), Number(svgFile.getAttribute('height'))];
  r.svgFileQrIsLink = svgFile.querySelector('g.qr')?.getAttribute('data-link') === link;
  r.svgFileHangul = textHangul(svgFile);
  r.svgFileHasDate = svgFile.querySelector('text.hd-date')?.textContent === r.dateText;

  click('[data-key="png"]');
  const png = await createImageBitmap(await lastDownload('sindresorhus-ky.png'));
  r.pngSize = [png.width, png.height];

  // Map alone: size line with the aspect and twice the SVG size, no QR.
  const toggle = $<HTMLInputElement>('[data-key="poster"]')!;
  toggle.checked = false;
  toggle.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor('map-only preview', () => $('.preview-map svg'));
  const map = previewSvg()!;
  r.mapOnlyQr = map.querySelector('g.qr') !== null;
  r.mapOnlySizeText = $('[data-key="size"]')?.textContent;
  r.mapOnlySvgSize = [Number(map.getAttribute('width')), Number(map.getAttribute('height'))];
  click('[data-key="dialog-close"]');

  // Private repository with a token (AC1-2): no link, no QR, the reason; the token stays out of the four places.
  // v3 S27: the top bar's 다른 저장소 불러오기 opens the load panel with both fields (PRD R9).
  click('[data-key="load-open"]');
  await waitFor('load panel', () => $('[data-key="load-token"]'));
  type('[data-key="load-token"]', FAKE_TOKEN);
  type('[data-key="load-repo"]', 'acme/secret');
  click('[data-key="load-build"]');
  await waitFor('private map', () => $('.map-area')?.getAttribute('aria-label')?.includes('acme/secret'));
  const acme = requests.filter((q) => q.url.includes('/acme/') || q.url.includes('acme%2F'));
  r.privateRequests = acme.length;
  r.privateRawRequests = acme.filter((q) => q.url.startsWith('https://raw.githubusercontent.com/')).length;
  r.privateAuthorized = acme.every((q) => q.auth === `Bearer ${FAKE_TOKEN}`);
  r.tokenInAnyUrl = requests.some((q) => q.url.includes(FAKE_TOKEN));
  r.leaksAfterBuild = leaks();

  click('[data-key="download"]');
  await waitFor('private poster date', () => previewSvg()?.querySelector('text.hd-date'));
  const priv = previewSvg()!;
  // The English pick holds for the next dialog, another repository included.
  r.privateImageLang = pressed('image-lang');
  r.privateLinkField = $('[data-key="share-link"]') !== null;
  r.privateCopyButton = $('[data-key="copy-link"]') !== null;
  r.privateReason = $('[data-key="private-reason"]')?.textContent;
  r.privateQr = priv.querySelector('g.qr') !== null;
  r.privateScanHint = [...priv.querySelectorAll('text')].some((t) => t.textContent === 'Scan to open the live map.');
  r.privatePosterHelp = $('#poster-help')?.textContent;
  click('[data-key="svg"]');
  const privText = await (await lastDownload('acme-secret.svg')).text();
  r.privateSvgQr = privText.includes('class="qr"');
  r.privateSvgToken = privText.includes(FAKE_TOKEN);
  r.leaksWithDialog = leaks();
  return r;
}

async function phaseB(): Promise<Record<string, unknown>> {
  await waitFor('first screen after reload', () => $('[data-key="token"]'));
  return { tokenFieldAfterReload: $<HTMLInputElement>('[data-key="token"]')!.value, leaksAfterReload: leaks() };
}

async function run(): Promise<void> {
  if (location.hash === '#after-reload') {
    await post('B', await phaseB().catch((e) => ({ error: String(e) })));
    return;
  }
  const a = await phaseA().catch((e) => ({ error: String(e) }));
  await post('A', a);
  if ('error' in a) return;
  location.hash = 'after-reload';
  location.reload();
}

void run();
