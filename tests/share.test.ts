// S32: sharing from the download dialog (PRD R31, AC7-2, AC7-3; SYSTEM §1 SharePayload, §4-11; OPEN D6, YT-21).
// The share addresses, the payload, the PNG made ahead for the share sheet and the sheet call itself. The DOM side
// (buttons, links, private repository, error row) is measured in tests/browser/s32.slow.ts.
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { pngFile, type PngEnv } from '../src/export';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import type { CollectedSources, CollectStats } from '../src/source/github';
import { openDownload, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import {
  deviceShareReady,
  facebookShareUrl,
  FACEBOOK_SHARER,
  prepareShareFile,
  shareData,
  shareFileMade,
  shareFileStarted,
  shareFileWanted,
  sharePayload,
  shareText,
  shareToDevice,
  X_INTENT,
  xShareUrl,
  type ShareNavigator,
} from '../src/ui/share';
import { closeDialog, initialState, mapConfig, openDialog, setPoster, shareLink, viewOf, type AppState, type MapView } from '../src/ui/state';
import { loadFixture } from './fixtures';

const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };
const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';
const engine = createEngine();

function viewFor(repo: string, isPrivate = false): MapView {
  const raw = loadFixture(repo);
  const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate }, sources: {} as CollectedSources };
  return viewOf(collection, drawMap(engine, raw, mapConfig()));
}

const hono = viewFor('honojs/hono');
const honoPrivate = viewFor('honojs/hono', true);
const onMap = (view: MapView, token = ''): AppState => ({ ...initialState('ko'), screen: 'map', view, token });

function store(start: AppState): Store {
  let s = start;
  return { get: () => s, set: (n) => (s = n) };
}

/** A dialog open on `view` with the last commit date read, as `openDownload` leaves it. */
async function opened(view: MapView, token = ''): Promise<Store> {
  const st = store(onMap(view, token));
  await openDownload(st, async () => ({ date: '2026-12-19' }));
  return st;
}

const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'honojs-hono.png', { type: 'image/png' });
const params = (url: string) => [...new URL(url).searchParams.entries()];

describe('share addresses (OPEN D6, RISKS K5)', () => {
  const link = shareLink(hono, PAGE)!;

  it('X: x.com/intent/tweet with text, url and hashtags only, every value encoded', () => {
    const url = xShareUrl(link, shareText(hono, screenCopy.ko));
    expect(url.startsWith(`${X_INTENT}?`)).toBe(true);
    expect(params(url)).toEqual([
      ['text', 'honojs/hono의 지하철 노선도예요.'],
      ['url', 'https://example.github.io/metrository/?repo=honojs/hono'],
      ['hashtags', 'Metrository'],
    ]);
    // The share link's own `?` and `=` are encoded, so X reads one `url` value.
    expect(url).toContain(`url=${encodeURIComponent(link)}&`);
  });

  it('X text follows the screen language', () => {
    expect(new URL(xShareUrl(link, shareText(hono, screenCopy.en))).searchParams.get('text')).toBe('honojs/hono as a metro map.');
  });

  it('Facebook: sharer.php with u only', () => {
    const url = facebookShareUrl(link);
    expect(url.startsWith(`${FACEBOOK_SHARER}?`)).toBe(true);
    expect(params(url)).toEqual([['u', link]]);
  });

  it('the X url, the Facebook u and the copied link are the same ?repo= address (AC7-2)', () => {
    const x = new URL(xShareUrl(link, 'x')).searchParams.get('url');
    const fb = new URL(facebookShareUrl(link)).searchParams.get('u');
    expect(x).toBe(link);
    expect(fb).toBe(link);
    expect(new URL(link).searchParams.get('repo')).toBe('honojs/hono');
    expect([...new URL(link).searchParams.keys()]).toEqual(['repo']);
  });
});

describe('SharePayload (SYSTEM §1, §4-11)', () => {
  it('a public map: the share link, the text, and the poster PNG made for the image on screen', async () => {
    const st = await opened(hono, FAKE_TOKEN);
    const link = shareLink(hono, PAGE);
    const file = png();
    const made = shareFileMade(shareFileStarted(st.get(), hono, 'ART'), hono, 'ART', file);
    expect(sharePayload(hono, made.dialog!, link, 'ART', screenCopy.ko)).toEqual({ link, text: 'honojs/hono의 지하철 노선도예요.', file });
    // Another image on screen (the PNG is stale), or the map alone: no file.
    expect(sharePayload(hono, made.dialog!, link, 'OTHER', screenCopy.ko)!.file).toBeNull();
    expect(sharePayload(hono, setPoster(made, false).dialog!, link, 'ART', screenCopy.ko)!.file).toBeNull();
  });

  it('a private map has no payload, and no share address can be made from it (AC7-3)', async () => {
    const st = await opened(honoPrivate, FAKE_TOKEN);
    expect(shareLink(honoPrivate, PAGE)).toBeNull();
    expect(sharePayload(honoPrivate, st.get().dialog!, null, 'ART', screenCopy.ko)).toBeNull();
    // Even a link handed in by mistake does not make a private repository shareable.
    expect(sharePayload(honoPrivate, st.get().dialog!, 'https://x/?repo=honojs/hono', 'ART', screenCopy.ko)).toBeNull();
  });

  it('no share address or payload carries the token (AC7-3)', async () => {
    const st = await opened(hono, FAKE_TOKEN);
    const link = shareLink(hono, PAGE)!;
    const p = sharePayload(hono, st.get().dialog!, link, 'ART', screenCopy.ko)!;
    for (const s of [link, xShareUrl(link, p.text), facebookShareUrl(link), p.text, JSON.stringify(p)]) expect(s).not.toContain(FAKE_TOKEN);
  });
});

describe('poster PNG made ahead for the share sheet (OPEN YT-21)', () => {
  const link = shareLink(hono, PAGE);

  it('is wanted once the dialog shows a public poster with its date, for the image on screen', async () => {
    const before = openDialog(onMap(hono));
    let asked = 0;
    const artOf = () => (asked++, 'ART');
    expect(shareFileWanted(before, link, artOf)).toBeNull(); // date not read yet
    expect(asked).toBe(0);
    const st = await opened(hono);
    expect(shareFileWanted(st.get(), link, artOf)).toBe('ART');
    // Already made or being made for this image: not again. A changed image: again.
    const busy = shareFileStarted(st.get(), hono, 'ART');
    expect(shareFileWanted(busy, link, artOf)).toBeNull();
    expect(shareFileWanted(busy, link, () => 'ART2')).toBe('ART2');
  });

  it('is not wanted for the map alone, a private repository or a closed dialog', async () => {
    const st = await opened(hono);
    expect(shareFileWanted(setPoster(st.get(), false), link, () => 'ART')).toBeNull();
    expect(shareFileWanted(closeDialog(st.get()), link, () => 'ART')).toBeNull();
    const priv = await opened(honoPrivate);
    expect(shareFileWanted(priv.get(), null, () => 'ART')).toBeNull();
    expect(shareFileWanted(priv.get(), 'https://x/?repo=a/b', () => 'ART')).toBeNull();
  });

  it('prepareShareFile: busy, then the file; the button is locked until then', async () => {
    const st = await opened(hono);
    let release: (f: File) => void = () => {};
    const done = prepareShareFile(st, hono, 'ART', () => new Promise<File>((r) => (release = r)));
    expect(st.get().dialog!.shareFile).toEqual({ art: 'ART', busy: true, file: null });
    expect(deviceShareReady(st.get().dialog!, 'ART')).toBe(false);
    const file = png();
    release(file);
    expect(await done).toBeNull();
    expect(st.get().dialog!.shareFile).toEqual({ art: 'ART', busy: false, file });
    expect(deviceShareReady(st.get().dialog!, 'ART')).toBe(true);
    // The image changed after it was made: locked again until the new one is made.
    expect(deviceShareReady(st.get().dialog!, 'ART2')).toBe(false);
  });

  it('a PNG that could not be made unlocks the button with no file (the sheet gets the link alone)', async () => {
    const st = await opened(hono);
    const e = await prepareShareFile(st, hono, 'ART', async () => {
      throw new Error('canvas');
    });
    expect(e).toBeInstanceOf(Error);
    expect(st.get().dialog!.shareFile).toEqual({ art: 'ART', busy: false, file: null });
    expect(deviceShareReady(st.get().dialog!, 'ART')).toBe(true);
  });

  it('drops a late PNG for a closed dialog or another image', async () => {
    const st = await opened(hono);
    let release: (f: File) => void = () => {};
    const done = prepareShareFile(st, hono, 'ART', () => new Promise<File>((r) => (release = r)));
    st.set(closeDialog(st.get()));
    release(png());
    await done;
    expect(st.get().dialog).toBeNull();
    const st2 = await opened(hono);
    const started = shareFileStarted(st2.get(), hono, 'NEW');
    expect(shareFileMade(started, hono, 'OLD', png())).toBe(started);
    expect(shareFileMade(started, honoPrivate, 'NEW', png())).toBe(started);
  });

  it('the map alone needs no file: the button is ready at once', async () => {
    const st = await opened(hono);
    expect(deviceShareReady(st.get().dialog!, 'ART')).toBe(false);
    expect(deviceShareReady(setPoster(st.get(), false).dialog!, 'MAP')).toBe(true);
  });

  it('M7 pngFile: the 2400x3600 poster PNG as an image/png File with the download name', async () => {
    const log = { canvas: [0, 0] };
    const env: PngEnv = {
      createObjectURL: () => 'blob:x',
      revokeObjectURL: () => {},
      loadImage: async () => ({}) as CanvasImageSource,
      createCanvas: (w, h) => ((log.canvas = [w, h]), { getContext: () => ({ drawImage: () => {} }), toBlob: (cb) => cb(new Blob(['png'], { type: 'image/png' })) }),
    };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800"></svg>';
    const f = await pngFile(svg, { poster: true }, 'honojs-hono.png', env);
    expect(f).toBeInstanceOf(File);
    expect([f.name, f.type, f.size]).toEqual(['honojs-hono.png', 'image/png', 3]);
    expect(log.canvas).toEqual([2400, 3600]);
  });
});

describe('device share sheet (SYSTEM §4-11, RISKS K5)', () => {
  const payload = { link: 'https://example.github.io/metrository/?repo=honojs/hono', text: 'honojs/hono의 지하철 노선도예요.', file: png() };

  function fakeNav(canShareFiles: boolean | 'absent', fail = false) {
    const calls: ShareData[] = [];
    const nav: ShareNavigator & { calls: ShareData[] } = {
      calls,
      share(data) {
        calls.push(data);
        return fail ? Promise.reject(new DOMException('cancelled', 'AbortError')) : Promise.resolve();
      },
    };
    if (canShareFiles !== 'absent') nav.canShare = (d) => (d?.files ? canShareFiles : true);
    return nav;
  }

  it('calls share inside the click, before anything is awaited, with the PNG when files are accepted', async () => {
    const nav = fakeNav(true);
    const done = shareToDevice(nav, payload, 'Metrository');
    expect(nav.calls).toHaveLength(1); // synchronously, still inside the user gesture
    await done;
    expect(nav.calls[0]).toEqual({ title: 'Metrository', text: payload.text, url: payload.link, files: [payload.file] });
  });

  it('shares the link alone when the browser refuses files, has no canShare, or there is no file', () => {
    expect(shareData(payload, 'Metrository', fakeNav(false))).toEqual({ title: 'Metrository', text: payload.text, url: payload.link });
    expect(shareData(payload, 'Metrository', fakeNav('absent')).files).toBeUndefined();
    expect(shareData({ ...payload, file: null }, 'Metrository', fakeNav(true)).files).toBeUndefined();
  });

  it('a cancelled sheet ends quietly; no share sheet means nothing is called', async () => {
    await expect(shareToDevice(fakeNav(true, true), payload, 'Metrository')).resolves.toBeUndefined();
    expect(shareToDevice({}, payload, 'Metrository')).toBeNull();
  });
});

describe('share copy (COPY §3, ia.json SC5.8)', () => {
  it('has the four share buttons, the D6 text and the private reason in both languages', () => {
    const ko = screenCopy.ko.download;
    expect([ko.copyLink, ko.shareX, ko.shareFacebook, ko.shareDevice]).toEqual(['링크 복사', 'X에 공유', 'Facebook에 공유', '다른 앱으로 공유']);
    expect(ko.shareText('a/b')).toBe('a/b의 지하철 노선도예요.');
    expect(ko.privateReason).toBe('비공개 저장소라 공유 링크와 공유 버튼을 두지 않고, 포스터에도 QR을 넣지 않아요. 링크를 받은 사람은 이 저장소를 열 수 없어요.');
    const en = screenCopy.en.download;
    expect([en.shareX, en.shareFacebook, en.shareDevice].every((s) => /^Share /.test(s))).toBe(true);
    expect(en.shareText('a/b')).toBe('a/b as a metro map.');
  });
});
