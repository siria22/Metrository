// v3 follow-up of 2026-12-24 (Sirius: 「긴 링크만 QR 상자를 키움」): DF48 a share link longer than version 4 grows the
// poster's QR box so that no module falls under 2 poster units (4 px in the PNG, RISKS K14); a short link keeps the DF45
// box (88 units at the head's right edge), and the head grows only when the QR is taller than its text. Measured on
// the SVG strings the app downloads.
import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import type { Locale } from '../src/design/copy';
import type { RawGraph } from '../src/ir/types';
import { PNG_SCALE } from '../src/export';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { posterHeadHeight, posterQrPlacement, renderArt } from '../src/render/poster';
import { qrMatrix, qrMatrixFromPath, QR_QUIET } from '../src/render/qr';
import type { CollectedSources, CollectStats } from '../src/source/github';
import type { Collection } from '../src/ui/collect';
import { artInput, artOptions, initialState, mapConfig, openDialog, shareLink, viewOf, type MapView } from '../src/ui/state';
import { loadFixture } from './fixtures';

/** Figma preview units (384 wide) in poster units (1200 wide). */
const u = (figma: number) => (figma * 1200) / 384;
const PAGE = { origin: 'https://siria22.github.io', pathname: '/Metrository/' };
const engine = createEngine();

function viewFor(raw: RawGraph, isPrivate = false): MapView {
  const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: raw.meta.ref, isPrivate }, sources: {} as CollectedSources };
  return viewOf(collection, drawMap(engine, raw, mapConfig()));
}
const HONO = viewFor(loadFixture('honojs/hono'));

function poster(view: MapView, lang: Locale, link: string | null): string {
  const dialog = openDialog({ ...initialState(lang), screen: 'map', view }).dialog!;
  return renderArt(artInput(view), artOptions({ ...dialog, lastCommit: { date: '2026-12-19T08:12:00Z' } }, link));
}

const num = (tag: string, name: string) => Number(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)![1]);
const rects = (svg: string, re: RegExp) => [...svg.matchAll(re)].map((m) => ['x', 'y', 'width', 'height'].map((k) => num(m[0], k)));
const qrOf = (svg: string) => {
  const m = /<g class="qr"[^>]*>\n(<rect [^>]*\/>)\n<path d="([^"]*)"/.exec(svg)!;
  return { box: ['x', 'y', 'width', 'height'].map((k) => num(m[1], k)), d: m[2] };
};
const mapScale = (svg: string) => Number(/<g class="map" transform="translate\([-\d.]+ [-\d.]+\) scale\(([\d.]+)\)">/.exec(svg)![1]);
const bytes = (s: string) => new TextEncoder().encode(s).length;

const base = `${PAGE.origin}${PAGE.pathname}?repo=`;
/**
 * The links measured: hono (55 bytes, version 4), facebook/react-native (65 bytes, version 5, the first that DF45's
 * fixed box shrank to 1-unit modules), a 120-byte link (version 7) and the longest link allowed (216 bytes, version
 * 11, RISKS K14). Expected: modules per side, QR box side, head height (both rules) and the hono app map scale.
 */
const CASES: { name: string; link: string; bytes: number; count: number; box: number; head: number; scale: number }[] = [
  { name: 'hono', link: shareLink(HONO, PAGE)!, bytes: 55, count: 33, box: 88, head: 125, scale: 1.226 },
  { name: 'react-native', link: `${base}facebook/react-native`, bytes: 65, count: 37, box: 90, head: 126.1875, scale: 1.224 },
  { name: '120 bytes', link: `${base}${'o'.repeat(30)}/${'r'.repeat(45)}`, bytes: 120, count: 45, box: 106, head: 142.1875, scale: 1.206 },
  { name: 'longest', link: `https://${'u'.repeat(39)}.github.io/metrository/?repo=${'o'.repeat(39)}/${'r'.repeat(100)}`, bytes: 216, count: 61, box: 138, head: 174.1875, scale: 1.168 },
];

describe('DF48 a long share link grows the poster QR box, never its modules under 2 units', () => {
  const right = 1200 - u(32);
  for (const c of CASES) {
    it(`${c.name}: the link is ${c.bytes} bytes, ${c.count} modules per side`, () => {
      expect(bytes(c.link)).toBe(c.bytes);
      expect(qrMatrix(c.link)).toHaveLength(c.count);
      expect(qrMatrix(c.link)).toEqual(encode(c.link, { ecc: 'M', border: 0 }).data);
    });

    for (const lang of ['en', 'ko'] as const) {
      const svg = poster(HONO, lang, c.link);
      const { box, d } = qrOf(svg);
      const p = posterQrPlacement(c.count);
      const [top, bottom] = rects(svg, /<rect class="hd-rule" [^>]*\/>/g);

      it(`${c.name} ${lang}: modules of at least 2 units (4 px in the PNG), whole numbers, ${QR_QUIET}-module quiet zone`, () => {
        expect(p.module).toBe(2);
        expect(p.module * PNG_SCALE).toBeGreaterThanOrEqual(4);
        expect(d).toMatch(/^(M\d+ \d+h\d+v\d+h-\d+z)+$/);
        expect(qrMatrixFromPath(d, p)).toEqual(qrMatrix(c.link));
        expect(p.x - box[0]).toBeGreaterThanOrEqual(QR_QUIET * p.module);
        expect(box[0] + box[2] - (p.x + c.count * p.module)).toBeGreaterThanOrEqual(QR_QUIET * p.module);
        expect(p.y - box[1]).toBeGreaterThanOrEqual(QR_QUIET * p.module);
        expect(box[1] + box[3] - (p.y + c.count * p.module)).toBeGreaterThanOrEqual(QR_QUIET * p.module);
      });

      it(`${c.name} ${lang}: the box is ${c.box} square, right edge on the content edge, top at 119, as posterQrPlacement says`, () => {
        expect(box).toEqual([right - c.box, 119, c.box, c.box]);
        expect(p.box).toEqual({ x: box[0], y: box[1], size: box[2] });
        // A box past 88 holds exactly the modules at 2 units and the quiet zone, no more.
        if (c.box > 88) expect(c.box).toBe(2 * (c.count + 2 * QR_QUIET));
      });

      it(`${c.name} ${lang}: brand and slogan end u(5) before the QR's left edge`, () => {
        for (const cls of ['hd-brand', 'hd-slogan']) {
          const tag = new RegExp(`<text class="${cls}"[^>]*>`).exec(svg)![0];
          expect(num(tag, 'x')).toBeCloseTo(box[0] - u(5), 1);
        }
      });

      it(`${c.name} ${lang}: the head is ${c.head} high (the tallest of its two columns and the QR box), the map ${c.scale}`, () => {
        // Left column (11 and 7 at line height 1.5, a gap of 2) 90.625; right column (8 and 7) 76.6; the QR box from
        // its top (1.8 under the text top) down. The text sits between rules 1.5 thick with gaps of 4.
        const textTop = top[1] + top[3] + u(4);
        const textH = Math.max((u(11) + u(7)) * 1.5 + u(2), (u(8) + u(7)) * 1.5 + u(2), box[1] + box[3] - textTop);
        expect(bottom[1] + bottom[3] - top[1]).toBeCloseTo(2 * (u(1.5) + u(4)) + textH, 1);
        expect(bottom[1] + bottom[3] - top[1]).toBeCloseTo(c.head, 1);
        expect(posterHeadHeight(c.count)).toBeCloseTo(c.head, 6);
        expect(box[1] + box[3]).toBeLessThanOrEqual(bottom[1] - u(4) + 0.001);
        const area = rects(svg, /<rect class="poster-map-area" [^>]*\/>/g)[0];
        expect(area[1]).toBeCloseTo(top[1] + c.head + u(8), 1);
        expect(mapScale(svg)).toBe(c.scale);
        // The DF12 target of hono with the app's settings (0.75, less what the DF25 Type lines took) still holds.
        expect(mapScale(svg)).toBeGreaterThanOrEqual((0.75 * 0.745) / 0.792);
      });
    }
  }

  it('hono keeps the DF45 head exactly: the 88 box at (1012, 119), the head u(40), the map at 1.226', () => {
    const svg = poster(HONO, 'en', CASES[0].link);
    expect(qrOf(svg).box).toEqual([1012, 119, 88, 88]);
    expect(posterHeadHeight(33)).toBe(posterHeadHeight(null));
    expect(posterHeadHeight(33)).toBeCloseTo(u(40), 6);
    expect(mapScale(svg)).toBe(1.226);
  });

  it('a private repository has no QR and the head of a short link', () => {
    const svg = poster(viewFor(loadFixture('honojs/hono'), true), 'en', null);
    expect(svg).not.toContain('class="qr"');
    const [top, bottom] = rects(svg, /<rect class="hd-rule" [^>]*\/>/g);
    expect(bottom[1] + bottom[3] - top[1]).toBeCloseTo(u(40), 1);
    expect(mapScale(svg)).toBe(1.226);
  });
});
