// v3 follow-ups of 2026-12-23 (Sirius on DF4, DF11, DF12): DF13 the screen map writes its head in the screen language,
// DF14 the slogan stays English in both image languages, DF15 the poster source line opens like the screen's, DF16
// the poster legend band is lower so the map grows back. The zoom kept across a language switch on the real screen,
// and the Korean head there, are measured by tests/browser/zoom.slow.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { imageCopies, imageCopy, screenCopy, type Locale } from '../src/design/copy';
import { textAdvance } from '../src/design/font';
import { STRIP_G } from '../src/design/strip';
import { complexityOf, identityResult } from '../src/identity';
import { withConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { generate, type MetroResult } from '../src/pipeline/generate';
import { LABEL_FONT } from '../src/pipeline/layout';
import { renderArt, type ArtInput, type ArtOptions } from '../src/render/poster';
import { LEGEND_FONT, legendKeys, lineLabels } from '../src/render/render';
import { synthetic } from '../src/synthetic/graphs';
import type { CollectedSources, CollectStats } from '../src/source/github';
import type { Collection } from '../src/ui/collect';
import { initialControls, mapViewOf, screenSvg } from '../src/ui/controls';
import { artInput, artOptions, initialState, mapConfig, mapReady, openDialog, setLocale, shareLink, viewOf, type MapView } from '../src/ui/state';
import { keepsZoom } from '../src/ui/zoom';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const HANGUL = /[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/;
const SLOGAN = 'Every repository has its own world.';
const CITATION = 'Gallotti, Porter & Barthelemy (2016), Science Advances 2:e1500445, Table S1, CC BY-NC 4.0';
const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };

const collectionOf = (raw: RawGraph): Collection => ({ raw, stats: {} as CollectStats, repo: { defaultBranch: raw.meta.ref, isPrivate: false }, sources: {} as CollectedSources });
const engine = createEngine();
const VIEWS = new Map(FIXTURE_REPOS.map((r) => [r, viewOf(collectionOf(loadFixture(r)), drawMap(engine, loadFixture(r), mapConfig()))]));

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** `<text>` contents with their class (empty when none), in order. */
const textsOf = (svg: string) => [...svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((m) => ({ cls: /class="([^"]*)"/.exec(m[1])?.[1] ?? '', text: unescape(m[2]) }));
const rootSize = (svg: string) => {
  const m = /<svg [^>]*width="([\d.]+)" height="([\d.]+)"/.exec(svg)!;
  return { width: Number(m[1]), height: Number(m[2]) };
};
/** The head legend group of a map image and its texts (title first, then the line rows, then the notation rows). */
const headLegend = (svg: string) => {
  const from = svg.indexOf('<g class="hd-legend"');
  return textsOf(svg.slice(from, svg.indexOf('\n<g transform=', from))).map((t) => t.text);
};
/** Station marks of the map body: every circle's centre, in drawing order. */
const stations = (svg: string) => [...svg.matchAll(/<circle class="st(?:-x)?" [^>]*cx="([-\d.]+)" cy="([-\d.]+)"/g)].map((m) => `${m[1]},${m[2]}`);

// ---- DF13: the screen map in the screen language ----

describe('DF13 the screen map head follows the screen language', () => {
  for (const repo of FIXTURE_REPOS) {
    const view = VIEWS.get(repo)!;
    const r = view.draw.result;
    const report = r.reduced.report;
    const en = screenSvg(view, 'en');
    const ko = screenSvg(view, 'ko');

    it(`${repo}: an English screen shows the engine's English map: Lines, the English notation rows and stats`, () => {
      expect(en).toBe(r.svg);
      const legend = headLegend(en);
      expect(legend[0]).toBe('Lines');
      for (const key of legendKeys(r.network)) expect(legend, key).toContain(imageCopy.keys[key]);
      const texts = textsOf(en);
      expect(texts.find((t) => t.cls === 'hd-stats')!.text).toBe(imageCopy.stats(report.files, report.stations, report.lines));
      expect(texts.filter((t) => t.cls.startsWith('hd') && HANGUL.test(t.text))).toEqual([]);
    });

    it(`${repo}: a Korean screen shows the same map with the Korean head: 노선, the Korean notation rows and stats, the English slogan`, () => {
      const legend = headLegend(ko);
      expect(legend[0]).toBe('노선');
      for (const key of legendKeys(r.network)) {
        expect(legend, key).toContain(imageCopies.ko.keys[key]);
        expect(legend, key).not.toContain(imageCopy.keys[key]);
      }
      expect(legend).not.toContain('Lines');
      const texts = textsOf(ko);
      expect(texts.find((t) => t.cls === 'hd-stats')!.text).toBe(imageCopies.ko.stats(report.files, report.stations, report.lines));
      expect(texts.find((t) => t.cls === 'hd-slogan')!.text).toBe(SLOGAN);
      expect(texts.find((t) => t.cls === 'hd-brand')!.text).toBe('Metrository');
      // The page's hover areas stay on the screen map in both languages.
      expect(ko).toContain('fill="transparent"');
      // Same layout: the same station marks in the same places.
      expect(stations(ko)).toEqual(stations(en));
    });

    it(`${repo}: the Korean head keeps the DF9 frame, and grows the image only past it`, () => {
      const size = rootSize(ko);
      if (r.frame) {
        expect(size.width).toBeGreaterThanOrEqual(r.frame.width);
        expect(size.height).toBeGreaterThanOrEqual(r.frame.height);
      }
      // For these four the Korean head fits the frame, so both languages draw at one size and the zoom carries over.
      expect(size).toEqual(rootSize(en));
    });
  }

  it('switching the screen language runs no engine stage and keeps the view; each language draws its string once', () => {
    const raw = loadFixture('honojs/hono');
    const own = createEngine();
    const view = viewOf(collectionOf(raw), drawMap(own, raw, mapConfig()));
    const counts = { ...own.counts };
    const run = vi.spyOn(own, 'run');
    const plan = vi.spyOn(own, 'plan');
    let s = mapReady(initialState('ko'), view);
    const first = screenSvg(s.view!, s.locale);
    expect(headLegend(first)[0]).toBe('노선');
    s = setLocale(s, 'en');
    expect(s.view).toBe(view);
    expect(headLegend(screenSvg(s.view!, s.locale))[0]).toBe('Lines');
    s = setLocale(s, 'ko');
    expect(screenSvg(s.view!, s.locale)).toBe(first);
    expect(run).not.toHaveBeenCalled();
    expect(plan).not.toHaveBeenCalled();
    expect(own.counts).toEqual(counts);
    // The state the downloads read is untouched: the dialog still follows the image language (diff DF11).
    expect(s.view!.draw.result.svg).toBe(screenSvg(view, 'en'));
  });

  it('a chosen aspect draws the Korean screen map on the same canvas as the English one', () => {
    const raw = loadFixture('sindresorhus/ky');
    const draw = drawMap(engine, raw, mapConfig());
    for (const aspect of ['square', 'landscape'] as const) {
      const view = mapViewOf(collectionOf(raw), draw, { ...initialControls(), aspect });
      expect(view.aspect).toBe(aspect);
      const ko = screenSvg(view, 'ko');
      expect(rootSize(ko)).toEqual(rootSize(view.draw.result.svg));
      expect(headLegend(ko)[0]).toBe('노선');
    }
    expect(mapViewOf(collectionOf(raw), draw, initialControls()).aspect).toBeUndefined();
  });

  it('keeps the zoom for the same view in another language and for a theme change; a new layout starts fitted', () => {
    const view = VIEWS.get('honojs/hono')!;
    const other = VIEWS.get('sindresorhus/ky')!;
    const layout = view.draw.result.layout;
    const shown = { view, layout, frame: '0 0 1600 1400' };
    // DF13: the same view in the other screen language, whether or not its head changed the image size.
    expect(keepsZoom(shown, { view, layout, frame: '0 0 1600 1400' })).toBe(true);
    expect(keepsZoom(shown, { view, layout, frame: '0 0 1640 1400' })).toBe(true);
    // DF2: a theme change makes a new view on the same layout and frame.
    const night = { ...view } as MapView;
    expect(keepsZoom(shown, { view: night, layout, frame: '0 0 1600 1400' })).toBe(true);
    expect(keepsZoom(shown, { view: night, layout, frame: '0 0 1600 1600' })).toBe(false);
    expect(keepsZoom(shown, { view: other, layout: other.draw.result.layout, frame: '0 0 1600 1400' })).toBe(false);
    expect(keepsZoom(null, { view, layout, frame: '0 0 1600 1400' })).toBe(false);
  });
});

// ---- DF14 and DF15: slogan and source line ----

describe('DF14 the slogan is the English sentence in both image languages', () => {
  it('both image copies carry it, and no Korean draft is left', () => {
    expect(imageCopies.en.slogan).toBe(SLOGAN);
    expect(imageCopies.ko.slogan).toBe(SLOGAN);
    const source = readFileSync(fileURLToPath(new URL('../src/design/copy.ts', import.meta.url)), 'utf8');
    expect(source).not.toContain('DRAFT for Sirius');
  });

  it('the Korean poster and map image draw it at the head\'s top right', () => {
    const view = VIEWS.get('honojs/hono')!;
    for (const poster of [true, false]) {
      const svg = renderArt(artInput(view), { ...artOptions(openDialog({ ...initialState('ko'), screen: 'map', view }).dialog!, shareLink(view, PAGE)), poster });
      expect(textsOf(svg).find((t) => t.cls === 'hd-slogan')!.text).toBe(SLOGAN);
    }
  });
});

describe('DF15 the poster source line opens like the screen source line', () => {
  it('ko 비교 자료, en Comparison data, the citation unchanged', () => {
    expect(imageCopies.ko.metroSource).toBe(`비교 자료: ${CITATION}, 2009년 자료`);
    expect(imageCopies.en.metroSource).toBe(`Comparison data: ${CITATION}, data from 2009`);
    expect(screenCopy.ko.identity.metroSource.startsWith(`비교 자료: ${CITATION}. `)).toBe(true);
    expect(screenCopy.en.identity.metroSource.startsWith(`Comparison data: ${CITATION}. `)).toBe(true);
  });

  it('the poster draws the line of its image language', () => {
    const view = VIEWS.get('vitejs/vite')!;
    for (const lang of ['ko', 'en'] as const) {
      const svg = renderArt(artInput(view), artOptions({ ...openDialog({ ...initialState(lang), screen: 'map', view }).dialog!, lastCommit: { date: '2026-12-19' } }, shareLink(view, PAGE)));
      expect(textsOf(svg).find((t) => t.cls === 'source')!.text).toBe(imageCopies[lang].metroSource);
    }
  });
});

// ---- DF16: the lower legend band ----

const LINK = 'https://example.github.io/metrository/?repo=vitejs/vite';
const art = (lang: Locale): ArtOptions => ({ theme: 'paper', aspect: 'auto', poster: true, shareLink: LINK, lastCommit: { date: '2026-12-19T08:12:00Z' }, lang });
const inputOf = (res: MetroResult): ArtInput => ({ layout: res.layout, report: res.reduced.report, identity: identityResult(res, complexityOf(res.network, STRIP_G)), frame: res.frame });

interface Band {
  cols: number;
  /** Legend scale and the band's place: top of its first rule to the bottom of its second. */
  k: number;
  top: number;
  bottom: number;
  /** Line rows' names and baselines, notation rows' baselines, all in poster units. */
  names: string[];
  lineYs: number[];
  keyYs: number[];
  fontSize: number;
  mapScale: number;
  width: number;
}

function bandOf(svg: string): Band {
  const g = /<g class="poster-legend" data-cols="(\d)" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)">/.exec(svg)!;
  const [cols, , gy, k] = [Number(g[1]), Number(g[2]), Number(g[3]), Number(g[4])];
  const rules = [...svg.matchAll(/<rect class="hd-rule" x="[\d.]+" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
  const [above, below] = rules.slice(2);
  const body = svg.slice(g.index, svg.indexOf('\n</g>\n<rect class="hd-rule"', g.index));
  const lines = [...body.matchAll(/<g class="lg" [^>]*>\n<rect [^>]*\/>\n<text x="[\d.]+" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
  const keys = [...body.matchAll(/<g class="lg-key" [^>]*>[\s\S]*?<text x="[\d.]+" y="([\d.]+)"/g)];
  const scale = Number(/<g class="map" transform="translate\([-\d.]+ [-\d.]+\) scale\(([\d.]+)\)">/.exec(svg)![1]);
  return {
    cols,
    k,
    top: above[0],
    bottom: below[0] + below[2],
    names: lines.map((m) => unescape(m[3])),
    lineYs: lines.map((m) => gy + k * Number(m[1])),
    keyYs: keys.map((m) => gy + k * Number(m[1])),
    fontSize: k * Number(lines[0][2]),
    mapScale: scale,
    width: above[1],
  };
}

/**
 * Diff DF25 gives the Type cell two note lines (a classified type's structure sentence, an unclassified one's closeness
 * with the nearest type's shape), so the cells take more of the poster and every map below is smaller whatever the
 * band does. The DF16 targets keep their share of the map scale: each is scaled by the map scale after DF25 over the
 * one before it, both measured at the DF25 build (2026-12-23; before = commit eab4304).
 */
const DF25_SCALE: Record<string, [before: number, after: number]> = {
  'hono app': [0.792, 0.745],
  'honojs/hono': [0.677, 0.635],
  'vitejs/vite': [0.559, 0.522],
  'sindresorhus/ky': [0.926, 0.926],
  'expressjs/express': [0.519, 0.462],
};
const df25 = (key: string) => DF25_SCALE[key][1] / DF25_SCALE[key][0];
/**
 * Diff DF26 breaks the Type cell's lines before a type name, never inside it. The English closeness line of ky and vite
 * (nearest Modular Metropolis) then takes a line more, so their English maps are smaller again; the other cases keep
 * their lines. Same rule as DF25: the target is scaled by the English generate map scale after DF26 over the one
 * before it, both measured at the DF26 build (2026-12-23; before = commit 73932fe).
 */
const DF26_SCALE: Record<string, [before: number, after: number]> = {
  'vitejs/vite': [0.522, 0.485],
  'sindresorhus/ky': [0.926, 0.868],
};
const df26 = (key: string) => (DF26_SCALE[key] ? DF26_SCALE[key][1] / DF26_SCALE[key][0] : 1);
/**
 * Diff DF28 drops the closeness line under a classified type, so express (Branching City) has one note in the Type cell
 * and its maps grow back part of what DF25 took; the Unclassified cases keep both lines and their scale. Same rule as
 * DF25: the target is scaled by the generate map scale after DF28 over the one before it, both measured at the DF28
 * build (2026-12-23; before = commit 7e3b1fb). Not all the way back to 0.519: the one note, 「A hierarchy that splits
 * at every junction」, takes two lines where the old 「Fairly close to Branching City」 took one.
 */
const DF28_SCALE: Record<string, [before: number, after: number]> = {
  'expressjs/express': [0.462, 0.49],
};
const df28 = (key: string) => (DF28_SCALE[key] ? DF28_SCALE[key][1] / DF28_SCALE[key][0] : 1);
/**
 * DF28: the map scales of the Unclassified cases, measured before DF28 (7e3b1fb), which DF28 did not move. DF39 and
 * DF40 move them, measured at their build (2026-12-24, before = 2a73382 with the values above): the Type cell loses
 * the unique-shape line (DF39), and the Complexity value 「50: 198 stations, 19 lines」 takes two value lines where
 * 「= Berlin U-Bahn」 took one (DF40), so English hono, whose tallest row is now the Complexity row, gives back 0.012
 * while every Korean case and the shorter English ones grow. All stay above their DF12 targets.
 *
 * Diff DF44-DF46 (2026-12-24, before = 1db4d74 with 0.733, 0.78, 0.625, 0.677, 0.55 and 0.926): the head loses its
 * branch and date lines (u(65) to u(40) high with its rules), the tail with the QR and the scan line goes (the QR moves
 * into the head, the source line under the cells), and the cell text shrinks from 8, 10, 8 to 6, 8, 6. Every freed unit
 * goes to the map: hono app grows to 1.226 in both languages (the map area's width now bounds it), hono generate to
 * 0.871 and vite to 0.744; ky stays at 0.926, where the width already bounded it.
 */
const DF28_KEPT: Record<string, number> = {
  'hono app en': 1.226,
  'hono app ko': 1.226,
  'honojs/hono generate en': 0.871,
  'honojs/hono generate ko': 0.871,
  'vitejs/vite generate en': 0.744,
  'sindresorhus/ky generate en': 0.926,
};

/** The five cases Sirius measured (hono with the app's settings, the four fixtures with the generate defaults) and Korean hono and express. */
const BAND_CASES: { name: string; lang: Locale; svg: string; res: MetroResult; target?: number }[] = [];
for (const lang of ['en', 'ko'] as const) {
  const view = VIEWS.get('honojs/hono')!;
  const dialog = openDialog({ ...initialState(lang), screen: 'map', view }).dialog!;
  const svg = renderArt(artInput(view), artOptions({ ...dialog, lastCommit: { date: '2026-12-19T08:12:00Z' } }, shareLink(view, PAGE)));
  // DF12 took hono from 0.805 to 0.691: half of that back is 0.748 (Sirius: 0.75 or more).
  BAND_CASES.push({ name: `hono app ${lang}`, lang, svg, res: view.draw.result, target: 0.75 * df25('hono app') });
}
// Before DF12, after DF12: half of the loss back is the target.
const GEN: [string, number, number, Locale[]][] = [
  ['honojs/hono', 0.641, 0.582, ['en', 'ko']],
  ['vitejs/vite', 0.49, 0.475, ['en']],
  ['sindresorhus/ky', 0.926, 0.874, ['en']],
  ['expressjs/express', 0.518, 0.472, ['en', 'ko']],
];
for (const [repo, before, after, langs] of GEN) {
  const res = generate(loadFixture(repo), withConfig({}));
  for (const lang of langs) BAND_CASES.push({ name: `${repo} generate ${lang}`, lang, svg: renderArt(inputOf(res), art(lang)), res, target: lang === 'en' ? ((before + after) / 2) * df25(repo) * df26(repo) * df28(repo) : undefined });
}

/** Room for a row's name in a band column at legend scale k: the column less the swatch, its gap and 12 after (poster.ts). */
const nameRoom = (width: number, cols: number, k: number) => width / cols / k - 48;

describe('DF16 the poster legend band is lower and the map grows back', () => {
  for (const c of BAND_CASES) {
    const b = bandOf(c.svg);
    const net = c.res.network;
    const rows = new Set([...b.lineYs, ...b.keyYs].map((y) => Math.round(y))).size;

    it(`${c.name}: six columns when every row fits at six, else five`, () => {
      expect([5, 6]).toContain(b.cols);
      const widest = Math.max(...[...lineLabels(net).values(), ...legendKeys(net).map((key) => imageCopies[c.lang].keys[key])].map((t) => textAdvance(t, LEGEND_FONT)));
      if (b.cols === 6) expect(widest).toBeLessThanOrEqual(nameRoom(b.width, 6, b.k));
      else expect(widest).toBeGreaterThan(nameRoom(b.width, 6, b.k));
    });

    it(`${c.name}: no line name is cut`, () => {
      expect(b.names).toEqual([...lineLabels(net).values()]);
      expect(b.names.filter((n) => n.includes('\u2026'))).toEqual([]);
    });

    // At legend scale 1 the band is at most 46 + 20 per row high, 110 at the most. Since diff DF44-DF46 the larger maps
    // grow the legend with their labels (scale k over 1), so the legend's part of those bounds (all but the two rules
    // and their gaps, 25 units) grows by k. k is written to 3 decimals and the rule places and heights to 1 (up to 0.11 off together), hence the slack.
    const atScale = (bound: number) => 25 + (bound - 25) * Math.max(1, b.k + 0.0005) + 0.15;
    it(`${c.name}: the band is at most 46 + 20 per row high (${rows} rows), and 110 at the most, at legend scale 1 (scaled by k past 1)`, () => {
      const h = b.bottom - b.top;
      expect(h).toBeLessThanOrEqual(atScale(46 + 20 * rows));
      expect(h).toBeLessThanOrEqual(atScale(110));
    });

    it(`${c.name}: legend text no smaller than the map's station labels`, () => {
      expect(b.fontSize).toBeGreaterThanOrEqual(LABEL_FONT * b.mapScale);
      expect(b.fontSize).toBeLessThan(15.6);
    });

    if (c.target !== undefined)
      it(`${c.name}: the map scale is at least ${c.target.toFixed(3)} (half of what DF12 took back, less what the DF25 and DF26 Type lines take, plus what DF28 gives back)`, () => {
        expect(b.mapScale).toBeGreaterThanOrEqual(c.target!);
      });

    if (DF28_KEPT[c.name] !== undefined)
      it(`${c.name}: an Unclassified poster's map scale is ${DF28_KEPT[c.name]} (DF28 kept it, DF39, DF40 and DF44-DF46 moved it)`, () => {
        expect(inputOf(c.res).identity.archetype.primary).toBeNull();
        expect(b.mapScale).toBe(DF28_KEPT[c.name]);
      });
  }

  it('the notation rows share the last line row when they fit in its free places (hono app: 7 lines in 5 columns since DF44-DF46, 2 marks)', () => {
    const b = bandOf(BAND_CASES[0].svg);
    expect([b.cols, b.names.length, b.keyYs.length]).toEqual([5, 7, 2]);
    const last = Math.max(...b.lineYs);
    for (const y of b.keyYs) expect(y).toBeCloseTo(last, 3);
  });

  it('notation rows that do not fit take a row of their own (hono generate: 12 lines fill two rows of six)', () => {
    const b = bandOf(BAND_CASES.find((c) => c.name === 'honojs/hono generate en')!.svg);
    expect(b.names).toHaveLength(12);
    for (const y of b.keyYs) expect(y).toBeGreaterThan(Math.max(...b.lineYs) + 15);
  });

  it('a small map whose labels grow past 13 units grows the legend with them', () => {
    const res = generate(synthetic('sbm', 60), withConfig({ selection: { maxStations: 8 }, clustering: { maxLines: 3 } }));
    const b = bandOf(renderArt(inputOf(res), art('en')));
    expect(b.mapScale * LABEL_FONT).toBeGreaterThan(13);
    expect(b.k).toBeGreaterThan(1);
    // Both scales are written to 3 decimals; at the map's largest scale (2, which this map reaches since DF44-DF46)
    // the rounded legend scale can fall 0.002 short of the labels' 24.
    expect(b.fontSize).toBeGreaterThanOrEqual(LABEL_FONT * b.mapScale - 0.01);
  });
});
