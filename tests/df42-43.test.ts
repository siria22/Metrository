// v3 follow-ups DF42 and DF43 (Sirius 2026-12-24), measured in Node. The screen boxes (equal width and height, the
// computed corner radius at 360, 768 and 1440) are measured on the real page by tests/browser/df35-41.slow.ts.
//  - DF42 (replaces DF36): the Complexity card, the poster Complexity cell and the example cards draw the nearest city
//    as the comparison row's day drawing, `cityArt(id, 'paper')`, whatever the map theme. The row keeps the map theme.
//  - DF43: that drawing is fitted into the picture tile the other three pictures use (160 x 120), centred, without
//    distortion, and every picture tile has the strip cards' corner radius (`radius/xs`), on the screen and the poster.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as cityArtModule from '../src/design/city-art';
import { CITY_ART, CITY_TILE_FIT, cityArt, cityArtContent, cityTileBody } from '../src/design/city-art';
import { CITY_IDS } from '../src/design/copy';
import { EXAMPLE_MAPS } from '../src/design/examples';
import { PICTURE_TILE, pictureFor } from '../src/design/pictures';
import { tokens } from '../src/design/tokens';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { POSTER_SIZE, renderArt } from '../src/render/poster';
import type { CollectStats, CollectedSources } from '../src/source/github';
import type { Collection } from '../src/ui/collect';
import { exampleCards } from '../src/ui/examples';
import { cityPictureSvg, pictureSvg } from '../src/ui/picture';
import { artInput, artOptions, initialState, mapConfig, openDialog, shareLink, viewOf, type MapView } from '../src/ui/state';
import { loadFixture } from './fixtures';

const identity = tokens.palette.identity;
const engine = createEngine();
const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };
const CSS = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function viewFor(raw: RawGraph): MapView {
  const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: raw.meta.ref, isPrivate: false }, sources: {} as CollectedSources };
  return viewOf(collection, drawMap(engine, raw, mapConfig()));
}
const REPOS = ['vitejs/vite', 'sindresorhus/ky', 'honojs/hono'] as const;
const VIEWS = new Map(REPOS.map((r) => [r, viewFor(loadFixture(r))]));
const poster = (view: MapView, theme: 'paper' | 'night') => {
  const dialog = openDialog({ ...initialState('ko'), screen: 'map', view }).dialog!;
  return renderArt(artInput(view), artOptions({ ...dialog, theme, lastCommit: { date: '2026-12-19T08:12:00Z' } }, shareLink(view, PAGE)));
};
const cellOf = (svg: string, slot: string) => {
  const from = svg.indexOf(`<g class="cell" data-slot="${slot}">`);
  return svg.slice(from, svg.indexOf('</g>\n</g>', from) + 4);
};

describe('DF42: the Complexity slot draws the comparison row day drawing, whatever the map theme', () => {
  it('the screen picture holds cityArt(id, paper) once, with data-city and the tile background, for every city', () => {
    for (const id of CITY_IDS) {
      const svg = cityPictureSvg(id);
      expect(svg.split(cityArtContent(id, 'paper')).length - 1, id).toBe(1);
      // One svg element, as the other pictures: the drawing sits in a <g>, not a nested svg.
      expect(svg.split('<svg').length - 1, id).toBe(1);
      expect(cityArt(id, 'paper'), id).toBe(cityArt(id, 'paper').slice(0, cityArt(id, 'paper').indexOf('>') + 1) + cityArtContent(id, 'paper') + '</svg>');
      expect(svg, id).toMatch(new RegExp(`^<svg [^>]*data-city="${id}"`));
      expect(svg, id).toContain(`<rect width="${PICTURE_TILE.width}" height="${PICTURE_TILE.height}" fill="${identity.tile}"/>`);
      expect(svg, id).not.toContain(tokens.palette.map.night.bg);
    }
    // The day drawing's background is the tile's (DF41), so the margins and the drawing read as one tile.
    expect(tokens.palette.map.paper.bg).toBe(identity.tile);
    // The DF36 picture-style drawing is gone.
    expect('cityPicture' in cityArtModule).toBe(false);
  });

  it('the example cards draw the same picture as the screen card', () => {
    for (const ex of EXAMPLE_MAPS) {
      const card = exampleCards(ex, 'ko')[3];
      const id = /data-city="([\w-]+)"/.exec(card.picture)![1] as (typeof CITY_IDS)[number];
      expect(card.picture, ex.id).toBe(cityPictureSvg(id));
      expect(card.picture, ex.id).toContain(cityArtContent(id, 'paper'));
    }
  });

  it('the poster Complexity cell draws the day drawing in both map themes, once', () => {
    for (const [repo, view] of VIEWS) {
      const nearest = view.identity.complexity.nearest;
      for (const theme of ['paper', 'night'] as const) {
        const svg = poster(view, theme);
        const cell = cellOf(svg, 'complexity');
        expect(cell, `${repo} ${theme}`).toContain(cityArtContent(nearest, 'paper'));
        expect(svg.split(cityArtContent(nearest, 'paper')).length - 1, `${repo} ${theme}`).toBe(1);
        expect(svg.split('<svg').length - 1, `${repo} ${theme} one svg`).toBe(1);
        if (theme === 'night') expect(svg, repo).not.toContain(cityArtContent(nearest, 'night'));
      }
    }
  });

  it('the comparison row still follows the map theme', () => {
    expect(cityArt('seoul', 'night')).toContain(tokens.palette.map.night.bg);
    expect(cityArt('seoul', 'night')).not.toContain(identity.tile);
  });
});

describe('DF43: one picture box, the city fitted inside, rounded corners', () => {
  it('fits the 132:72 drawing into the 160 x 120 tile as wide as the tile, centred, undistorted', () => {
    const { scale, x, y } = CITY_TILE_FIT;
    expect(scale).toBeCloseTo(PICTURE_TILE.width / CITY_ART.width, 9);
    expect(x).toBeCloseTo(0, 9);
    expect(y).toBeCloseTo((PICTURE_TILE.height - CITY_ART.height * scale) / 2, 9);
    expect(y).toBeCloseTo(16.364, 3);
    expect(x + CITY_ART.width * scale).toBeLessThanOrEqual(PICTURE_TILE.width + 1e-9);
    expect(y + CITY_ART.height * scale + y).toBeCloseTo(PICTURE_TILE.height, 9);
    // One scale on both axes: no distortion.
    expect(cityTileBody('seoul')).toMatch(/^<g transform="translate\(0 16\.3636\) scale\(1\.2121\)"><rect /);
  });

  it('gives the city picture the same viewBox, the same box, as the type, city and scale pictures', () => {
    const viewBox = (svg: string) => /viewBox="([^"]+)"/.exec(svg)![1];
    const other = viewBox(pictureSvg(pictureFor('type', 'Hub City')));
    expect(other).toBe(`0 0 ${PICTURE_TILE.width} ${PICTURE_TILE.height}`);
    for (const id of CITY_IDS) expect(viewBox(cityPictureSvg(id)), id).toBe(other);
  });

  it('rounds the screen and example picture tiles with radius/xs and drops the city-only box rules', () => {
    expect(/(?:^|\n)\.pic svg,\s*\.example-pic svg \{\s*border-radius: var\(--radius-xs\);\s*\}/.exec(CSS), '.pic svg, .example-pic svg rule').not.toBeNull();
    expect(CSS).not.toMatch(/pic-city/);
    expect(tokens.light['radius/xs']).toBe(3);
    expect(tokens.dark['radius/xs']).toBe(3);
  });

  it('draws the four poster tiles in one box, rounded by radius/xs, the city inside its tile and left of its text', () => {
    const K = POSTER_SIZE.width / 384;
    for (const [repo, view] of VIEWS) {
      for (const theme of ['paper', 'night'] as const) {
        const svg = poster(view, theme);
        const where = `${repo} ${theme}`;
        const tiles = (['type', 'urban', 'scale', 'complexity'] as const).map((slot) => {
          const cell = cellOf(svg, slot);
          const m = /<g class="pic(?:-city)?" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)">(?:<rect|\n<rect) width="(\d+)" height="(\d+)" rx="([\d.]+)" fill="([^"]+)"\/>/.exec(cell);
          expect(m, `${where} ${slot} tile`).not.toBeNull();
          const [x, y, s, w, h, rx] = m!.slice(1, 7).map(Number);
          const [, cx, cy, cw, ch] = /<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(cell)!.map(Number);
          return { slot, cell, x, y, w: w * s, h: h * s, r: rx * s, fill: m![7], box: { cx, cy, cw, ch } };
        });
        for (const t of tiles) {
          expect(t.w, `${where} ${t.slot} width`).toBeCloseTo(tiles[0].w, 6);
          expect(t.h, `${where} ${t.slot} height`).toBeCloseTo(tiles[0].h, 6);
          expect(t.w / t.h, `${where} ${t.slot} 4:3`).toBeCloseTo(4 / 3, 6);
          expect(t.r, `${where} ${t.slot} radius`).toBeCloseTo(tokens.light['radius/xs'] * K, 1);
          expect(t.fill).toBe(identity.tile);
          expect(t.x).toBeGreaterThan(t.box.cx);
          expect(t.y).toBeGreaterThan(t.box.cy);
          expect(t.y + t.h).toBeLessThan(t.box.cy + t.box.ch);
        }
        expect(tiles[0].w).toBeCloseTo(112, 6);
        expect(tiles[0].h).toBeCloseTo(84, 6);
        // The Complexity tile stands under the City tile, at the same x.
        const [, urban, , cx] = tiles;
        expect(cx.x, where).toBeCloseTo(urban.x, 6);
        // The city drawing inside its tile, centred in its height, and the text right of it.
        const [, gx, gy, k] = /<g class="city" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)" data-city="[\w-]+">/.exec(cx.cell)!.map(Number);
        expect(gx).toBeCloseTo(cx.x, 1);
        expect(gx + CITY_ART.width * k).toBeLessThanOrEqual(cx.x + cx.w + 0.05);
        expect(gy).toBeGreaterThan(cx.y);
        expect(gy - cx.y).toBeCloseTo(cx.y + cx.h - (gy + CITY_ART.height * k), 0);
        const textX = [...cx.cell.matchAll(/<text class="\w+" x="([-\d.]+)"/g)].map((m) => Number(m[1]));
        for (const t of textX) expect(t).toBeGreaterThan(cx.x + cx.w);
      }
    }
  });
});
