// v3 follow-ups of 2026-12-24 from Sirius's edited poster frame (Figma 226:1135): DF44 smaller Identity cell text,
// DF45 the QR in the head and no tail (the source line under the cells), DF46 the head's date above it at the right
// and the branch on the name's line, DF47 the Complexity note in words. Measured on the SVG strings the app downloads.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { imageCopies, type Locale } from '../src/design/copy';
import { textAdvance } from '../src/design/font';
import { tokens } from '../src/design/tokens';
import type { CityId } from '../src/identity';
import type { ComplexitySign } from '../src/design/copy';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { POSTER_SIZE, posterQrPlacement, renderArt } from '../src/render/poster';
import { qrMatrix } from '../src/render/qr';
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

function poster(view: MapView, lang: Locale, link: string | null = shareLink(view, PAGE)): string {
  const dialog = openDialog({ ...initialState(lang), screen: 'map', view }).dialog!;
  return renderArt(artInput(view), artOptions({ ...dialog, lastCommit: { date: '2026-12-19T08:12:00Z' } }, link));
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const num = (tag: string, name: string) => Number(attr(tag, name));
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** The `<text>` elements of one class: the opening tag and the text. */
const textsOf = (svg: string, cls: string) => [...svg.matchAll(new RegExp(`(<text class="${cls}"[^>]*>)([^<]*)</text>`, 'g'))].map((m) => ({ tag: m[1], text: unescape(m[2]) }));
const one = (svg: string, cls: string) => {
  const all = textsOf(svg, cls);
  expect(all, cls).toHaveLength(1);
  return all[0];
};
const rects = (svg: string, re: RegExp) => [...svg.matchAll(re)].map((m) => ['x', 'y', 'width', 'height'].map((k) => num(m[0], k)));

describe('DF44-DF46 the poster head (Figma 226:1135)', () => {
  for (const lang of ['ko', 'en'] as const) {
    const svg = poster(HONO, lang);
    const rules = rects(svg, /<rect class="hd-rule" [^>]*\/>/g);
    const [top, bottom] = rules;
    const right = 1200 - u(32);

    it(`${lang}: the head runs from the first rule at u(32) to the second, u(40) high with both rules`, () => {
      expect(top[1]).toBeCloseTo(u(32), 1);
      expect(bottom[1] + bottom[3] - top[1]).toBeCloseTo(u(40), 1);
      const area = rects(svg, /<rect class="poster-map-area" [^>]*\/>/g)[0];
      expect(area[1]).toBeCloseTo(u(32) + u(40) + u(8), 1);
    });

    it(`${lang}: the branch sits in parentheses on the repository name's baseline, u(3) after it`, () => {
      const repo = one(svg, 'hd-repo');
      const branch = one(svg, 'hd-branch');
      expect(repo.text).toBe('honojs/hono');
      expect(branch.text).toBe('(main)');
      expect(num(branch.tag, 'y')).toBe(num(repo.tag, 'y'));
      expect(num(repo.tag, 'font-size')).toBeCloseTo(u(11), 1);
      expect(num(branch.tag, 'font-size')).toBeCloseTo(u(7), 1);
      const repoEnd = num(repo.tag, 'x') + textAdvance(repo.text, num(repo.tag, 'font-size'), true);
      expect(num(branch.tag, 'x') - repoEnd).toBeCloseTo(u(3), 0);
      // Under them only the stats line; the old branch and date lines are gone from the left column.
      const stats = one(svg, 'hd-stats');
      expect(num(stats.tag, 'x')).toBe(num(repo.tag, 'x'));
      expect(num(stats.tag, 'y')).toBeGreaterThan(num(repo.tag, 'y'));
      expect(num(stats.tag, 'y')).toBeLessThan(bottom[1]);
    });

    it(`${lang}: the date alone, right-aligned to the head's right edge, in the middle of the panel's top padding`, () => {
      const date = one(svg, 'hd-date');
      expect(date.text).toBe('2026-12-19');
      expect(attr(date.tag, 'text-anchor')).toBe('end');
      expect(num(date.tag, 'x')).toBeCloseTo(right, 1);
      const size = num(date.tag, 'font-size');
      expect(size).toBeCloseTo(u(7), 1);
      // The baseline of a line box centred between the panel top (u(16)) and the first rule (u(32)).
      expect(num(date.tag, 'y')).toBeCloseTo(u(24) + size * 0.35, 0);
      expect(svg).not.toMatch(/Last commit|마지막 커밋/);
    });

    it(`${lang}: the QR is a 28-unit box at the head's right edge between the rules; brand and slogan end u(5) before it`, () => {
      const box = rects(svg, /<g class="qr"[^>]*>\n<rect [^>]*\/>/g)[0];
      expect(box[2]).toBe(Math.round(u(28)));
      expect(box[3]).toBe(Math.round(u(28)));
      expect(box[0] + box[2]).toBe(right);
      expect(box[1]).toBeGreaterThan(top[1] + top[3]);
      expect(box[1] + box[3]).toBeLessThan(bottom[1]);
      const brand = one(svg, 'hd-brand');
      const slogan = one(svg, 'hd-slogan');
      for (const t of [brand, slogan]) {
        expect(attr(t.tag, 'text-anchor')).toBe('end');
        expect(num(t.tag, 'x')).toBeCloseTo(box[0] - u(5), 1);
      }
      expect(num(brand.tag, 'font-size')).toBeCloseTo(u(8), 1);
      expect(num(slogan.tag, 'font-size')).toBeCloseTo(u(7), 1);
      // The placement tests and QA read back matches the box drawn.
      const p = posterQrPlacement(qrMatrix(shareLink(HONO, PAGE)!).length);
      expect([p.x - box[0], p.y - box[1]].every((d) => d >= 0)).toBe(true);
    });

    it(`${lang}: the brand mark (public/favicon.svg) sits u(2) before Metrository, u(7) square, as a group, not a nested svg`, () => {
      const mark = /<g class="hd-mark" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)">/.exec(svg)!;
      expect(mark).not.toBeNull();
      expect(Number(mark[3]) * 256).toBeCloseTo(u(7), 2);
      const brand = one(svg, 'hd-brand');
      const brandLeft = num(brand.tag, 'x') - textAdvance(brand.text, num(brand.tag, 'font-size'), true);
      expect(brandLeft - (Number(mark[1]) + u(7))).toBeCloseTo(u(2), 0);
      expect(svg.match(/<svg\b/g)).toHaveLength(1);
    });

    it(`${lang}: no scan line and no tail: the QR is the only one and sits in the head`, () => {
      expect(svg).not.toContain('class="scan"');
      expect(svg.match(/<g class="qr"/g)).toHaveLength(1);
    });
  }

  it('a private repository has no QR, and the brand column ends at the head\'s right edge', () => {
    const svg = poster(viewFor(loadFixture('honojs/hono'), true), 'ko', null);
    expect(svg).not.toContain('class="qr"');
    for (const cls of ['hd-brand', 'hd-slogan', 'hd-date']) expect(num(one(svg, cls).tag, 'x'), cls).toBeCloseTo(1200 - u(32), 1);
    // The head keeps its height without the QR, so the map does not move.
    const pub = rects(poster(HONO, 'ko'), /<rect class="poster-map-area" [^>]*\/>/g)[0];
    expect(rects(svg, /<rect class="poster-map-area" [^>]*\/>/g)[0]).toEqual(pub);
  });

  it('the brand mark keeps the colours of public/favicon.svg, from the token file', () => {
    const favicon = readFileSync(fileURLToPath(new URL('../public/favicon.svg', import.meta.url)), 'utf8');
    const colours = new Set((favicon.match(/#[0-9A-Fa-f]{6}\b/g) ?? []).map((c) => c.toUpperCase()));
    const b = tokens.palette.brand;
    expect(new Set([b.base, b.blue, b.mint, b.yellow])).toEqual(colours);
    expect(favicon).toContain('stroke="white"');
    expect(b.ring).toBe('#FFFFFF');
  });
});

describe('DF44 smaller Identity cell text (6, 8, 6)', () => {
  for (const lang of ['ko', 'en'] as const) {
    it(`${lang}: slot names u(6), values u(8) at the most, notes u(6)`, () => {
      const svg = poster(HONO, lang);
      const sizes = (cls: string) => textsOf(svg, cls).map((t) => num(t.tag, 'font-size'));
      expect(sizes('slot')).toHaveLength(4);
      // Sizes are written to 1 decimal.
      const r1 = (n: number) => Math.round(n * 10) / 10;
      for (const s of sizes('slot')) expect(s).toBe(r1(u(6)));
      for (const s of sizes('value')) expect(s).toBeLessThanOrEqual(r1(u(8)));
      expect(Math.max(...sizes('value'))).toBe(r1(u(8)));
      for (const s of sizes('note')) expect(s).toBe(r1(u(6)));
    });
  }
});

describe('DF45 the source line under the cells', () => {
  for (const lang of ['ko', 'en'] as const) {
    it(`${lang}: right-aligned to the cells' right edge, u(5), u(4) under them, ending at the poster padding`, () => {
      const svg = poster(HONO, lang);
      const cells = rects(svg, /<g class="cell" data-slot="\w+">\n<rect [^>]*\/>/g);
      const cellsBottom = Math.max(...cells.map((r) => r[1] + r[3]));
      const cellsRight = Math.max(...cells.map((r) => r[0] + r[2]));
      const source = one(svg, 'source');
      expect(source.text).toBe(imageCopies[lang].metroSource);
      expect(attr(source.tag, 'text-anchor')).toBe('end');
      expect(num(source.tag, 'x')).toBeCloseTo(cellsRight, 1);
      const size = num(source.tag, 'font-size');
      expect(size).toBeCloseTo(u(5), 1);
      const lineTop = POSTER_SIZE.height - u(16) - u(5) * 1.5;
      expect(lineTop - cellsBottom).toBeCloseTo(u(4), 0);
      expect(num(source.tag, 'y')).toBeCloseTo(lineTop + u(5) * 0.75 + u(5) * 0.35, 0);
      // The panel ends SECTION_GAP (u(10)) above the cells.
      const panel = rects(svg, /<rect class="poster-panel" [^>]*\/>/g)[0];
      expect(Math.min(...cells.map((r) => r[1])) - (panel[1] + panel[3])).toBeCloseTo(u(10), 0);
    });
  }
});

describe('DF47 the poster Complexity note in words', () => {
  const ko = imageCopies.ko;
  const en = imageCopies.en;
  const cases: [ComplexitySign, CityId, string, string][] = [
    ['=', 'osaka', '"오사카"만큼 복잡함', 'As complex as the Osaka Metro'],
    ['≤', 'osaka', '"오사카"보다 조금 단순함', 'A bit simpler than the Osaka Metro'],
    ['≥', 'berlin', '"베를린"보다 조금 복잡함', 'A bit more complex than the Berlin U-Bahn'],
    ['<', 'hong-kong', '"홍콩"보다 단순함', 'Simpler than the Hong Kong MTR'],
    ['>', 'new-york', '"뉴욕"보다 복잡함', 'More complex than the New York City Subway'],
  ];
  for (const [sign, city, k, e] of cases)
    it(`${sign} ${city}: 「${k}」 and 「${e}」`, () => {
      expect(ko.compare(city, sign)).toBe(k);
      expect(en.compare(city, sign)).toBe(e);
    });

  it('the hono poster writes the words, the screen card keeps the sign line', () => {
    const c = HONO.identity.complexity;
    expect(c.nearest).toBe('berlin');
    const notes = (svg: string) => textsOf(svg.slice(svg.indexOf('data-slot="complexity"')), 'note').map((t) => t.text).join(' ');
    expect(notes(poster(HONO, 'ko'))).toBe('"베를린"만큼 복잡함');
    expect(notes(poster(HONO, 'en'))).toBe('As complex as the Berlin U-Bahn');
  });
});
