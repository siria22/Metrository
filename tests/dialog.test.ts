// S17: download dialog (SC5) — share link and copy, private repository, last commit date, map-only aspect and
// theme feeding ArtOptions (PRD R23, R30, AC1-2, AC6-1; SYSTEM §4-6, §4-8, §4-9). DOM checks are in
// tests/browser/dialog.slow.ts; this file covers the state, the actions and the SVG the dialog hands to M7.
// diff DF11: the image language, the screen language until one is picked in the dialog.
import { describe, expect, it } from 'vitest';
import { imageCopies, screenCopy, type Locale } from '../src/design/copy';
import { pngPlan, svgSize } from '../src/export';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { posterQrPlacement, renderArt } from '../src/render/poster';
import { qrMatrix, qrPathData } from '../src/render/qr';
import type { CollectedSources, CollectStats } from '../src/source/github';
import { copyLink, openDownload, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import {
  artInput,
  artOptions,
  chosenArt,
  closeDialog,
  DEFAULT_ART,
  initialState,
  mapConfig,
  openDialog,
  setCopy,
  setImageLocale,
  setLocale,
  setPoster,
  shareLink,
  viewOf,
  type AppState,
  type DialogState,
  type MapView,
} from '../src/ui/state';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };
const HANGUL = /[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/;
const engine = createEngine();

function viewFor(repo: string, isPrivate = false): MapView {
  const raw = loadFixture(repo);
  const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate }, sources: {} as CollectedSources };
  return viewOf(collection, drawMap(engine, raw, mapConfig()));
}

const views = new Map(FIXTURE_REPOS.map((r) => [r, viewFor(r)]));
const ky = views.get('sindresorhus/ky')!;
const kyPrivate = viewFor('sindresorhus/ky', true);
const onMap = (view: MapView, locale: Locale = 'ko'): AppState => ({ ...initialState(locale), screen: 'map', view });

function store(start: AppState): Store {
  let s = start;
  return { get: () => s, set: (n) => (s = n) };
}

/** Text content of every `<text>` element of an SVG string. */
const texts = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
const qrLink = (svg: string) => /<g class="qr" data-link="([^"]*)"/.exec(svg)?.[1] ?? null;
const qrPath = (svg: string) => /<g class="qr"[^>]*>\s*<rect[^>]*\/>\s*<path d="([^"]*)"/.exec(svg)?.[1] ?? null;

/** The dialog of a freshly opened window whose last-commit answer has arrived. */
async function openedWith(view: MapView, date: string | null, locale: Locale = 'ko'): Promise<DialogState> {
  const st = store(onMap(view, locale));
  await openDownload(st, async () => (date ? { date } : null));
  return st.get().dialog!;
}

describe('dialog defaults (SC5, OPEN D22)', () => {
  it('opens with the poster on, paper theme, auto aspect and no copy result', () => {
    expect(DEFAULT_ART).toEqual({ theme: 'paper', aspect: 'auto' });
    expect(chosenArt(onMap(ky))).toEqual(DEFAULT_ART);
    const d = openDialog(onMap(ky)).dialog!;
    expect(d).toEqual({ poster: true, lastCommit: undefined, png: 'idle', theme: 'paper', aspect: 'auto', copy: 'idle', lang: 'ko' });
  });

  it('feeds the dialog theme and aspect into ArtOptions for the preview and both downloads', () => {
    const d: DialogState = { ...openDialog(onMap(ky)).dialog!, theme: 'night', aspect: 'square' };
    expect(artOptions(d, 'L')).toEqual({ theme: 'night', aspect: 'square', poster: true, shareLink: 'L', lastCommit: null, lang: 'ko' });
    // Map alone at each aspect: the SVG takes that aspect, so the PNG (twice the SVG) does too (R23, M7).
    const ratios: Record<DialogState['aspect'], number | null> = { auto: null, landscape: 3 / 2, square: 1 };
    for (const aspect of ['auto', 'landscape', 'square'] as const) {
      const svg = renderArt(artInput(ky), artOptions({ ...d, poster: false, theme: 'paper', aspect }, null));
      const size = svgSize(svg);
      const png = pngPlan(svg, { poster: false }).canvas;
      expect([png.width, png.height]).toEqual([size.width * 2, size.height * 2]);
      if (ratios[aspect] !== null) expect(size.width / size.height).toBeCloseTo(ratios[aspect]!, 6);
    }
    // The theme reaches the image: night and paper backgrounds differ.
    const paper = renderArt(artInput(ky), artOptions({ ...d, theme: 'paper' }, null));
    const night = renderArt(artInput(ky), artOptions({ ...d, theme: 'night' }, null));
    expect(paper).not.toBe(night);
  });
});

describe('image language (diff DF11)', () => {
  it('opens on the screen language and follows it until one is picked', () => {
    expect(openDialog(onMap(ky, 'ko')).dialog!.lang).toBe('ko');
    expect(openDialog(onMap(ky, 'en')).dialog!.lang).toBe('en');
    const switched = setLocale(openDialog(onMap(ky, 'ko')), 'en');
    expect([switched.locale, switched.dialog!.lang, switched.imageLocale]).toEqual(['en', 'en', undefined]);
    // Closed, the next dialog opens on the screen language of that time.
    expect(openDialog(setLocale(closeDialog(openDialog(onMap(ky, 'ko'))), 'en')).dialog!.lang).toBe('en');
  });

  it('keeps a picked language over screen language changes and later dialogs', () => {
    const picked = setImageLocale(openDialog(onMap(ky, 'ko')), 'en');
    expect([picked.dialog!.lang, picked.imageLocale]).toEqual(['en', 'en']);
    const back = setLocale(picked, 'ko');
    expect([back.locale, back.dialog!.lang]).toEqual(['ko', 'en']);
    expect(openDialog(closeDialog(back)).dialog!.lang).toBe('en');
    // A pick needs an open dialog.
    expect(setImageLocale(onMap(ky, 'ko'), 'en')).toEqual(onMap(ky, 'ko'));
    // A new pick clears a PNG note, as the other dialog settings do.
    const failed = { ...openDialog(onMap(ky)), dialog: { ...openDialog(onMap(ky)).dialog!, png: 'error' as const } };
    expect(setImageLocale(failed, 'en').dialog!.png).toBe('idle');
  });

  it('writes the image in the dialog language: a Korean screen gives the Korean poster, a pick of English the English one', async () => {
    const d = await openedWith(ky, '2026-12-19T09:00:00Z', 'ko');
    const ko = texts(renderArt(artInput(ky), artOptions(d, shareLink(ky, PAGE))));
    // Diff DF46: the date alone, in both languages; DF45: no scan line.
    expect(ko).toContain('2026-12-19');
    expect(ko.some((t) => t.startsWith('파일 '))).toBe(true);
    expect(ko).toContain(imageCopies.ko.slots.type);
    const en = texts(renderArt(artInput(ky), artOptions({ ...d, lang: 'en' }, shareLink(ky, PAGE))));
    expect(en).toContain('2026-12-19');
    expect(en.filter((t) => HANGUL.test(t))).toEqual([]);
  });
});

describe('AC6-1 default export (poster SVG and PNG, QR = share link), English screen', () => {
  for (const [repo, view] of views) {
    it(`${repo}: default settings give a 2:3 poster whose QR holds the dialog link`, async () => {
      const d = await openedWith(view, '2026-12-19T09:00:00Z', 'en');
      const link = shareLink(view, PAGE);
      expect(link).toBe(`https://example.github.io/metrository/?repo=${repo}`);
      const svg = renderArt(artInput(view), artOptions(d, link));
      // Poster: repository name, last commit date (the bare date since diff DF46), four Identity cells, QR (R23).
      const all = texts(svg);
      expect(all).toContain(repo);
      expect(all).toContain('2026-12-19');
      expect(['Type', 'City', 'Scale', 'Complexity'].every((slot) => all.includes(slot))).toBe(true);
      expect(svg.match(/<g class="cell" /g)).toHaveLength(4);
      // The English image has no Hangul in its text elements (R24 for the English image; diff DF11).
      expect(all.filter((t) => HANGUL.test(t))).toEqual([]);
      // SVG 2:3 and PNG 2400x3600 (M7).
      expect(svgSize(svg)).toEqual({ width: 1200, height: 1800 });
      expect(pngPlan(svg, { poster: d.poster }).canvas).toEqual({ width: 2400, height: 3600 });
      // The QR encodes exactly the link the dialog shows (R30).
      expect(qrLink(svg)).toBe(link);
      const matrix = qrMatrix(link!);
      expect(qrPath(svg)).toBe(qrPathData(matrix, posterQrPlacement(matrix.length)));
    });
  }
});

describe('private repository (AC1-2 dialog part, R23, R30)', () => {
  it('has no share link and no QR, and the screen gives the reason', async () => {
    const d = await openedWith(kyPrivate, '2026-12-19T09:00:00Z');
    expect(shareLink(kyPrivate, PAGE)).toBeNull();
    const svg = renderArt(artInput(kyPrivate), artOptions(d, null));
    expect(svg).not.toContain('class="qr"');
    expect(svg).not.toContain('?repo=');
    // Diff DF45: no scan line on any poster; DF46: the date alone.
    expect(texts(svg)).toContain('2026-12-19');
    expect(screenCopy.ko.download.privateReason).toContain('비공개 저장소');
    expect(screenCopy.ko.download.posterHelpPrivate).not.toContain('QR');
  });

  it('copies nothing for a private repository', async () => {
    const st = store(openDialog(onMap(kyPrivate)));
    const written: string[] = [];
    await copyLink(st, null, async (t) => void written.push(t));
    expect(written).toEqual([]);
    expect(st.get().dialog?.copy).toBe('idle');
  });
});

describe('last commit date (SYSTEM §4-1, §4-6)', () => {
  it('leaves the date line out when the read fails (null)', async () => {
    const d = await openedWith(ky, null);
    expect(d.lastCommit).toBeNull();
    const svg = renderArt(artInput(ky), artOptions(d, shareLink(ky, PAGE)));
    expect(svg).not.toContain('Last commit');
    expect(svg).not.toContain('마지막 커밋');
    expect(svg).not.toContain('class="date"');
  });

  it('asks once each time the dialog opens; the M1 reader keeps the first answer per repository', async () => {
    let calls = 0;
    const read = async () => (calls++, { date: '2026-12-19' });
    const st = store(onMap(ky));
    await openDownload(st, read);
    st.set(closeDialog(st.get()));
    await openDownload(st, read);
    expect(calls).toBe(2);
  });
});

describe('「링크 복사」 (IA SC5.8)', () => {
  it('writes the dialog link and records success', async () => {
    const st = store(openDialog(onMap(ky)));
    const link = shareLink(ky, PAGE);
    const written: string[] = [];
    await copyLink(st, link, async (t) => void written.push(t));
    expect(written).toEqual([link]);
    expect(st.get().dialog?.copy).toBe('done');
  });

  it('records a failure when the clipboard refuses', async () => {
    const st = store(openDialog(onMap(ky)));
    await copyLink(st, shareLink(ky, PAGE), async () => {
      throw new Error('denied');
    });
    expect(st.get().dialog?.copy).toBe('failed');
  });

  it('does nothing without an open dialog, and a new dialog starts with no copy result', async () => {
    const st = store(onMap(ky));
    await copyLink(st, 'L', async () => {});
    expect(st.get().dialog).toBeNull();
    const reopened = openDialog(closeDialog(setCopy(openDialog(onMap(ky)), 'done')));
    expect(reopened.dialog?.copy).toBe('idle');
    expect(setPoster(setCopy(openDialog(onMap(ky)), 'done'), false).dialog?.copy).toBe('done');
  });
});

describe('dialog copy (AC7-3 parity for the new keys)', () => {
  it('names the three aspects and builds the map-only size line', () => {
    expect(screenCopy.ko.download.mapSize('auto', 3072, 2000)).toBe('자동 비율, PNG 3072×2000');
    expect(screenCopy.en.download.mapSize('square', 1800, 1800)).toBe('Square aspect, PNG 1800×1800');
    expect(Object.keys(screenCopy.en.download.aspects)).toEqual(Object.keys(screenCopy.ko.download.aspects));
  });
});
