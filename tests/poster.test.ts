import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { imageCopy } from '../src/design/copy';
import { identityPictures, pictureFor } from '../src/design/pictures';
import { STRIP_G } from '../src/design/strip';
import { tokens } from '../src/design/tokens';
import { PNG_SCALE } from '../src/export';
import { cityG, complexityOf, complexitySign, identityResult } from '../src/identity';
import { ARCHETYPES } from '../src/identity/archetypes';
import { withConfig } from '../src/ir/config';
import { parseRawGraph } from '../src/ir/graph-io';
import type { RawGraph } from '../src/ir/types';
import { generate, type MetroResult } from '../src/pipeline/generate';
import { POSTER_SIZE, posterDate, posterQrPlacement, renderArt, type ArtInput, type ArtOptions } from '../src/render/poster';
import { qrMatrix, qrMatrixFromPath, QR_QUIET } from '../src/render/qr';
import { renderSvg } from '../src/render/render';
import { synthetic } from '../src/synthetic/graphs';

/** The v2 poster tail line, which AC7-1 says the poster no longer has. */
const DRAWN_WITH = 'Drawn with Metrository';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const HANGUL = /[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/;
const LINK = 'https://example.github.io/metrository/?repo=vitejs/vite';
/** Longest share link (RISKS K14): owner 39 and repository 100 characters, 216 bytes. */
const LONGEST = `https://${'u'.repeat(39)}.github.io/metrository/?repo=${'o'.repeat(39)}/${'r'.repeat(100)}`;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

const fixture = (name: string): RawGraph => parseRawGraph(readFileSync(join(ROOT, 'tests/fixtures', `${name}.json`), 'utf8'));

/** A synthetic graph whose paths are Korean, so the Hangul check must skip path text and still look at the rest. */
function koreanPaths(): RawGraph {
  const raw = synthetic('sbm', 300);
  const ko = (id: string) => id.replace(/^src\//, '소스/').replace(/\//g, '/모듈');
  return {
    ...raw,
    meta: { ...raw.meta, owner: '시리우스', name: '저장소' },
    files: raw.files.map((x) => ({ ...x, id: ko(x.id) })),
    edges: raw.edges.map((e) => ({ ...e, source: ko(e.source), target: ko(e.target) })),
    packages: raw.packages.map(ko),
  };
}

const INPUTS: [string, RawGraph][] = [
  ['vite', fixture('vitejs__vite')],
  ['hono', fixture('honojs__hono')],
  ['express', fixture('expressjs__express')],
  ['ky', fixture('sindresorhus__ky')],
  ['sbm', synthetic('sbm', 900)],
  ['components', synthetic('components', 600)],
  ['korean paths', koreanPaths()],
];
const RESULTS: [string, MetroResult][] = INPUTS.map(([n, raw]) => [n, generate(raw, withConfig({}))]);

/** The poster input of a result; G is counted on the drawn network here (the app counts it on the base network). */
const input = (res: MetroResult): ArtInput => ({
  layout: res.layout,
  report: res.reduced.report,
  identity: identityResult(res, complexityOf(res.network, STRIP_G)),
  frame: res.frame,
});
const art = (o: Partial<ArtOptions> = {}): ArtOptions => ({
  theme: 'paper',
  aspect: 'auto',
  poster: true,
  shareLink: LINK,
  lastCommit: { date: '2026-12-19T08:12:00Z' },
  ...o,
});

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Text content of every <text> and <title> element. */
const texts = (svg: string) => [...svg.matchAll(/<(text|title)\b[^>]*>([^<]*)<\/\1>/g)].map((m) => unescape(m[2]));
const rootSize = (svg: string) => {
  const m = /<svg [^>]*width="([\d.]+)" height="([\d.]+)" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
  return { width: Number(m[1]), height: Number(m[2]), vbW: Number(m[3]), vbH: Number(m[4]) };
};

/** Strings drawn from repository paths (AC6-1 does not count their letters): repository name, station, line and city names. */
function pathTexts(res: MetroResult): (text: string) => boolean {
  const net = res.network;
  const names = new Set<string>([`${net.meta.owner}/${net.meta.name}`, ...net.stations.map((s) => s.label), ...res.layout.cities.map((c) => c.name)]);
  for (const l of net.lines) names.add(imageCopy.lineName(l.name, l.nameExtra));
  return (t) => names.has(t) || (t.endsWith('…') && [...names].some((n) => n.startsWith(t.slice(0, -1))));
}

describe('poster SVG (M5, AC6-1 SVG part)', () => {
  for (const [name, res] of RESULTS) {
    it(`${name}: is portrait 2:3 (1200x1800, viewBox the same)`, () => {
      for (const theme of ['paper', 'night'] as const) {
        const s = rootSize(renderArt(input(res), art({ theme })));
        expect(s).toEqual({ width: POSTER_SIZE.width, height: POSTER_SIZE.height, vbW: POSTER_SIZE.width, vbH: POSTER_SIZE.height });
        expect(s.width * 3).toBe(s.height * 2);
      }
    });

    it(`${name}: has no Hangul in its text elements outside path names, poster and map-only`, () => {
      const fromPath = pathTexts(res);
      const svgs = [
        renderArt(input(res), art()),
        renderArt(input(res), art({ lang: 'en' })),
        renderArt(input(res), art({ theme: 'night', shareLink: null, lastCommit: null })),
        ...(['auto', 'landscape', 'square'] as const).map((aspect) => renderArt(input(res), art({ poster: false, aspect }))),
      ];
      for (const svg of svgs) {
        const all = texts(svg);
        expect(all.length).toBeGreaterThan(5);
        expect(all.filter((t) => !fromPath(t) && HANGUL.test(t))).toEqual([]);
      }
    });
  }

  // diff DF11: the mirror of the Hangul check for the Korean image. Its copy has no Latin word but the brand, the
  // English slogan (diff DF14), the repository name and branch, the type, city and scale names, and the citation of
  // the metro data.
  for (const [name, res] of RESULTS) {
    it(`${name}: the Korean image has no Latin word in its copy outside those names, poster and map-only`, () => {
      const fromPath = pathTexts(res);
      const id = input(res).identity;
      const citation = imageCopy.metroSource.replace(/^Comparison data: /, '').replace(/, data from 2009$/, '');
      const kept = [citation, imageCopy.brand, imageCopy.slogan, `${res.network.meta.owner}/${res.network.meta.name}`, res.network.meta.ref, id.combined, id.nearest, id.urban, id.scale];
      const svgs = [
        renderArt(input(res), art({ lang: 'ko' })),
        renderArt(input(res), art({ lang: 'ko', theme: 'night', shareLink: null, lastCommit: null })),
        ...(['auto', 'landscape', 'square'] as const).map((aspect) => renderArt(input(res), art({ lang: 'ko', poster: false, aspect }))),
      ];
      svgs.forEach((svg, i) => {
        const copy = texts(svg).filter((t) => !fromPath(t));
        // The map-only image has at least the legend title and the stats in Hangul (the slogan is English, diff DF14).
        expect(copy.filter((t) => HANGUL.test(t)).length, `image ${i}`).toBeGreaterThanOrEqual(i < 2 ? 9 : 2);
        // Wrapped lines are split at spaces, so joining them gives a name back whole before it is taken out.
        let rest = copy.join(' ');
        for (const k of [...kept].sort((a, b) => b.length - a.length)) rest = rest.split(k).join(' ');
        expect(rest.match(/[A-Za-z]+/g) ?? [], `image ${i}`).toEqual([]);
      });
    });
  }

  it('the Korean-path input really carries Hangul in its path names, which the check skips', () => {
    const [, res] = RESULTS.find(([n]) => n === 'korean paths')!;
    const all = texts(renderArt(input(res), art()));
    expect(all.filter((t) => HANGUL.test(t)).length).toBeGreaterThan(10);
  });

  it('holds the repository name, the branch, the date, every station name and the four slots; no scan line (DF45, DF46)', () => {
    const [, res] = RESULTS[0];
    const id = input(res).identity;
    const all = texts(renderArt(input(res), art()));
    expect(all).toContain('vitejs/vite');
    // Diff DF44-DF46: the branch in parentheses after the name, the bare date.
    expect(all).toContain('(main)');
    expect(all).toContain('2026-12-19');
    for (const s of res.network.stations) expect(all, s.label).toContain(s.label);
    for (const slot of ['Type', 'City', 'Scale', 'Complexity']) expect(all).toContain(slot);
    // diff DF6: never Unclassified; the nearest type's name when no type is classified.
    expect(all).toContain(res.identity.archetype.primary === null ? res.identity.nearest : res.identity.combined);
    expect(all).not.toContain('Unclassified');
    expect(all).toContain(res.identity.urban);
    expect(all).toContain(res.identity.scale);
    // Wrapped lines are split at spaces, so the drawn lines joined by spaces give the sentence back.
    expect(all.join(' ')).toContain(imageCopy.compare(id.complexity.nearest, complexitySign(id.complexity.g, cityG(id.complexity.nearest), id.complexity.relation)));
    expect(all).toContain(imageCopy.metroSource);
    expect(all).not.toContain('Drawn with Metrository');
    expect(all).not.toContain('Scan to open the live map.');
  });

  it('draws a picture in the Type, City and Scale cells, the nearest city in the Complexity cell (DF4), one legend row per line, without page hit areas', () => {
    for (const [, res] of RESULTS) {
      const svg = renderArt(input(res), art());
      expect((svg.match(/<g class="cell" /g) ?? []).length).toBe(4);
      expect((svg.match(/<g class="pic" /g) ?? []).length).toBe(3);
      expect((svg.match(/<g class="city" /g) ?? []).length).toBe(1);
      expect(svg).toContain(`data-city="${input(res).identity.complexity.nearest}"`);
      expect(svg).not.toMatch(/strip-card|strip-mark/);
      expect((svg.match(/<g class="lg" /g) ?? []).length).toBe(res.network.lines.length);
      expect(svg).not.toContain('fill="transparent"');
    }
  });

  it('leaves the date line out when the last commit date is missing or unreadable', () => {
    const [, res] = RESULTS[0];
    for (const lastCommit of [null, { date: 'not a date' }]) {
      const svg = renderArt(input(res), art({ lastCommit }));
      expect(svg).not.toContain('Last commit');
      expect(svg).not.toContain('class="hd-date"');
    }
  });

  it('reads the commit date as YYYY-MM-DD in UTC', () => {
    expect(posterDate('2026-12-19T23:59:59Z')).toBe('2026-12-19');
    expect(posterDate('2026-12-19')).toBe('2026-12-19');
    expect(posterDate('Sat, 19 Dec 2026 10:00:00 GMT')).toBe('2026-12-19');
    expect(posterDate('')).toBeNull();
  });

  it('gives the same string for the same input', () => {
    for (const [, res] of RESULTS) {
      const a = renderArt(input(res), art());
      expect(renderArt(input(res), art())).toBe(a);
      expect(renderArt(input(res), art({ poster: false, aspect: 'landscape' }))).toBe(renderArt(input(res), art({ poster: false, aspect: 'landscape' })));
    }
  });
});

describe('share-link QR on the poster (M5, uqr, OPEN D24)', () => {
  const [, res] = RESULTS[0];
  const qrPath = (svg: string) => /<g class="qr" data-link="([^"]*)" shape-rendering="crispEdges">\n<rect [^>]*\/>\n<path d="([^"]*)"/.exec(svg);

  for (const link of [LINK, LONGEST]) {
    it(`encodes the link given in ArtOptions (${link.length} bytes): the path reads back to uqr's matrix with error correction M`, () => {
      const svg = renderArt(input(res), art({ shareLink: link }));
      const m = qrPath(svg)!;
      expect(m).not.toBeNull();
      expect(unescape(m[1])).toBe(link);
      const expected = encode(link, { ecc: 'M', border: 0 }).data;
      const p = posterQrPlacement(expected.length);
      expect(qrMatrixFromPath(m[2], p)).toEqual(expected);
      expect(qrMatrix(link)).toEqual(expected);
    });

    it(`uses whole-number modules and positions and keeps a 4-module quiet zone (${link.length} bytes)`, () => {
      const svg = renderArt(input(res), art({ shareLink: link }));
      const d = qrPath(svg)![2];
      expect(d).toMatch(/^(M\d+ \d+h\d+v\d+h-\d+z)+$/);
      const n = qrMatrix(link).length;
      const p = posterQrPlacement(n);
      const box = /<g class="qr"[^>]*>\n<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/.exec(svg)!.slice(1).map(Number);
      expect(p.x - box[0]).toBeGreaterThanOrEqual(QR_QUIET * p.module);
      expect(box[0] + box[2] - (p.x + n * p.module)).toBeGreaterThanOrEqual(QR_QUIET * p.module);
      expect(p.y - box[1]).toBeGreaterThanOrEqual(QR_QUIET * p.module);
      expect(box[1] + box[3] - (p.y + n * p.module)).toBeGreaterThanOrEqual(QR_QUIET * p.module);
      // The PNG is the poster at 2x (2400x3600), so a module of 2 units is 4 px, the floor RISKS K14 sets. Diff DF45
      // shrinks the QR box to 28 Figma units (88): a link of version 4 (33 modules, 62 bytes) or less keeps 2-unit
      // modules; the longest link (61 modules) gets 1-unit modules, 2 px in the PNG, under that floor (reported).
      expect(p.module * PNG_SCALE).toBeGreaterThanOrEqual(n <= 33 ? 4 : 2);
    });
  }

  it('the longest link needs version 11 (61 modules), as RISKS K14 counted', () => {
    expect(new TextEncoder().encode(LONGEST).length).toBe(216);
    expect(encode(LONGEST, { ecc: 'M', border: 0 }).version).toBe(11);
  });

  it('has no QR for a private repository (shareLink null); no poster has a scan line since diff DF45', () => {
    const svg = renderArt(input(res), art({ shareLink: null }));
    expect(svg).not.toContain('class="qr"');
    expect(svg).not.toContain('crispEdges');
    expect(svg).not.toContain('class="scan"');
    expect(texts(svg)).not.toContain(DRAWN_WITH);
  });
});

describe('map-only SVG (M5, poster off)', () => {
  for (const [name, res] of RESULTS.slice(0, 4)) {
    it(`${name}: keeps the chosen aspect — auto is the map's own size, landscape 3:2, square 1:1`, () => {
      const own = rootSize(res.svg);
      const auto = rootSize(renderArt(input(res), art({ poster: false, aspect: 'auto' })));
      expect([auto.width, auto.height]).toEqual([own.width, own.height]);
      const land = rootSize(renderArt(input(res), art({ poster: false, aspect: 'landscape' })));
      expect(land.width * 2).toBe(land.height * 3);
      expect(land.width).toBeGreaterThanOrEqual(own.width);
      expect(land.height).toBeGreaterThanOrEqual(own.height);
      const sq = rootSize(renderArt(input(res), art({ poster: false, aspect: 'square' })));
      expect(sq.width).toBe(sq.height);
      expect(sq.width).toBe(Math.max(own.width, own.height));
    });

    it(`${name}: is the page's map without the hover hit areas, with English head and legend`, () => {
      const svg = renderArt(input(res), art({ poster: false }));
      expect(svg).not.toContain('fill="transparent"');
      expect(res.svg).toContain('fill="transparent"');
      expect(svg).toBe(res.svg.replace(/\n<rect [^>]*fill="transparent"\/>/g, ''));
      const all = texts(svg);
      expect(all).toContain(imageCopy.legend);
      expect(all).toContain(imageCopy.stats(res.reduced.report.files, res.reduced.report.stations, res.reduced.report.lines));
      expect(all).toContain(imageCopy.brand);
    });
  }

  it('the page map uses the night theme of the config and the download uses the theme of ArtOptions', () => {
    const [, res] = RESULTS[0];
    const night = renderSvg(res.layout, { theme: 'night', showLabels: true, showLegend: true }, res.reduced.report, { hitAreas: false, frame: res.frame });
    expect(renderArt(input(res), art({ poster: false, theme: 'night' }))).toBe(night);
    expect(night).toContain(`fill="${tokens.palette.map.night.bg}"`);
  });
});

describe('Identity pictures (M9) and module boundaries', () => {
  it('has a picture for every type, city and scale value', () => {
    expect(Object.keys(identityPictures.type).sort()).toEqual(['Unclassified', ...ARCHETYPES].sort());
    expect(Object.keys(identityPictures.urban).sort()).toEqual(['Archipelago', 'Intercity Network', 'Metropolitan Area', 'Single City']);
    expect(Object.keys(identityPictures.scale).sort()).toEqual(['City', 'Metropolis', 'Town', 'Village']);
    for (const table of Object.values(identityPictures))
      for (const [k, p] of Object.entries(table)) {
        expect(p.lines.length, k).toBeGreaterThan(0);
        expect(p.stations.length, k).toBeGreaterThan(0);
      }
  });

  it('falls back to Unclassified, Single City and Town for unknown values', () => {
    expect(pictureFor('type', null)).toBe(identityPictures.type.Unclassified);
    expect(pictureFor('type', 'Nowhere')).toBe(identityPictures.type.Unclassified);
    expect(pictureFor('urban', 'Nowhere')).toBe(identityPictures.urban['Single City']);
    expect(pictureFor('scale', 'Nowhere')).toBe(identityPictures.scale.Town);
  });

  it('keeps picture and QR colours in the token file as #RRGGBB', () => {
    const { identity, qr } = tokens.palette;
    for (const c of [identity.tile, identity.region, identity.rail, identity.station, identity.stationStroke, identity.track, identity.fill, identity.tick, ...Object.values(identity.lines), qr.dark, qr.light])
      expect(c).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('only M5 imports uqr, and M5 imports no collection, export or screen module (SYSTEM §3-2)', () => {
    const src = filesUnder(join(ROOT, 'src')).filter((f) => f.endsWith('.ts'));
    const importers = src.filter((f) => /from\s+'uqr'/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(ROOT.length).replace(/\\/g, '/'));
    expect(importers).toEqual(['src/render/qr.ts']);
    const render = src.filter((f) => /[\\/]src[\\/]render[\\/]/.test(f));
    const bad = render.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/from\s+'(\.\.\/(source|export|ui)[^']*)'/g)].map((m) => `${f}: ${m[1]}`));
    expect(bad).toEqual([]);
  });
});
