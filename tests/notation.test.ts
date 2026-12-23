import { describe, expect, it } from 'vitest';
import { imageCopy } from '../src/design/copy';
import { HANGUL_EM, MAP_FONT, textAdvance } from '../src/design/font';
import { STRIP_G } from '../src/design/strip';
import { tokens } from '../src/design/tokens';
import { complexityOf, identityResult } from '../src/identity';
import { withConfig } from '../src/ir/config';
import type { MetroLayout, MetroNetwork, RawGraph } from '../src/ir/types';
import { generate, type MetroResult } from '../src/pipeline/generate';
import { LABEL_FONT } from '../src/pipeline/layout';
import { renderArt, type ArtInput, type ArtOptions } from '../src/render/poster';
import {
  FONT,
  INTERCHANGE_R,
  interchangeRadius,
  labelSize,
  LEGEND_TEXT_W,
  legendKeys,
  legendNames,
  LINE_GAP,
  LINE_WIDTH,
  lineColor,
  lineLabels,
  RING,
  renderSvg,
  THEMES,
} from '../src/render/render';
import { synthetic, SYNTHETIC_KINDS } from '../src/synthetic/graphs';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

// ---- helpers ----

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Names in the <title> of every line path. */
const lineTitles = (svg: string) => [...svg.matchAll(/<path class="ln" data-line="[^"]+"[^>]*><title>([^<]*)<\/title>/g)].map((m) => unescape(m[1]));
/** Text of every legend line row. */
const legendTexts = (svg: string) =>
  [...svg.matchAll(/<g class="lg" data-line="[^"]+">([\s\S]*?)<\/g>/g)].map((m) => unescape(/<text[^>]*>([^<]*)<\/text>/.exec(m[1])![1]));
/** Notation rows of the legend, with the text each one shows. */
const legendKeyRows = (svg: string) =>
  [...svg.matchAll(/<g class="lg-key" data-key="(\w+)">([\s\S]*?)<\/g>/g)].map((m) => ({ key: m[1], text: unescape(/<text[^>]*>([^<]*)<\/text>/.exec(m[2])![1]) }));

const input = (res: MetroResult): ArtInput => ({ layout: res.layout, report: res.reduced.report, identity: identityResult(res, complexityOf(res.network, STRIP_G)) });
const art = (o: Partial<ArtOptions>): ArtOptions => ({ theme: 'paper', aspect: 'auto', poster: true, shareLink: null, lastCommit: null, ...o });

/** The three images that carry the notation: the screen map, the map-only download and the poster. */
function images(res: MetroResult): [string, string][] {
  return [
    ['screen', res.svg],
    ['map only', renderArt(input(res), art({ poster: false }))],
    ['poster', renderArt(input(res), art({ poster: true }))],
  ];
}

/** `res`'s network with its first lines renamed, laid out the same way. */
function renamed(res: MetroResult, names: [string, number][]): MetroLayout {
  const lines = res.network.lines.map((l, i) => (i < names.length ? { ...l, name: names[i][0], nameExtra: names[i][1] } : l));
  const network: MetroNetwork = { ...res.network, lines };
  return { ...res.layout, network };
}

// ---- AC3-1 ----

/** AC3-1 inputs: the 12 test graphs (600 files) and the 4 fixtures, default settings. */
const AC_INPUTS: [string, RawGraph][] = [
  ...SYNTHETIC_KINDS.map((k): [string, RawGraph] => [`${k} 600`, synthetic(k, 600)]),
  ...FIXTURE_REPOS.map((r): [string, RawGraph] => [r, loadFixture(r)]),
];
const AC_RESULTS: [string, MetroResult][] = AC_INPUTS.map(([n, raw]) => [n, generate(raw, withConfig({}))]);

describe('AC3-1 interchange legend and line names', () => {
  it('runs on 16 inputs, some with passages and some with shared interchanges', () => {
    expect(AC_RESULTS).toHaveLength(16);
    expect(AC_RESULTS.filter(([, r]) => r.network.transfers.length > 0).length).toBeGreaterThan(0);
    expect(AC_RESULTS.filter(([, r]) => r.network.stations.some((s) => s.lines.length >= 2)).length).toBeGreaterThan(0);
    expect(AC_RESULTS.filter(([, r]) => r.network.transfers.length === 0).length).toBeGreaterThan(0);
  });

  it.each(AC_RESULTS)('%s: a map with a transfer passage lists it in the legend, in every image', (_, res) => {
    const has = res.network.transfers.length > 0;
    for (const [where, svg] of images(res)) {
      expect(svg.includes('<path class="tr"'), where).toBe(has);
      const row = legendKeyRows(svg).find((r) => r.key === 'passage');
      expect(Boolean(row), where).toBe(has);
      if (row) expect(row.text).toBe(imageCopy.keys.passage);
    }
  });

  it.each(AC_RESULTS)('%s: a map with a shared interchange lists it in the legend, in every image', (_, res) => {
    const shared = res.network.stations.some((s) => s.lines.length >= 2);
    const marked = res.network.stations.some((s) => s.interchange);
    for (const [where, svg] of images(res)) {
      const row = legendKeyRows(svg).find((r) => r.key === 'interchange');
      if (shared) expect(row?.text, where).toBe(imageCopy.keys.interchange);
      // The row explains a mark, so it appears exactly when the map draws one.
      expect(Boolean(row), where).toBe(marked);
      expect(svg.includes('<circle class="st-x"'), where).toBe(marked);
    }
  });

  it.each(AC_RESULTS)('%s: line names differ from each other on the map and in the legend', (_, res) => {
    const drawn = res.network.lines.filter((l) => l.segments.length).length;
    for (const [where, svg] of images(res)) {
      const titles = lineTitles(svg);
      expect(titles, where).toHaveLength(drawn);
      expect(new Set(titles).size, where).toBe(titles.length);
      const legend = legendTexts(svg);
      expect(legend, where).toHaveLength(res.network.lines.length);
      expect(new Set(legend).size, where).toBe(legend.length);
    }
  });
});

// ---- line names (PRD R13) ----

describe('line names stay distinct when the clustering repeats one (PRD R13, DRAFT Q3)', () => {
  const base = generate(synthetic('sbm', 900), withConfig({}));
  const n = base.network.lines.length;

  it('numbers repeated names from the second line on, in line order', () => {
    const labels = lineLabels(renamed(base, Array.from({ length: n }, () => ['src', 0])).network);
    const names = base.network.lines.map((l) => labels.get(l.id)!);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(names.slice(0, 3)).toEqual(['src', 'src 2', 'src 3']);
    expect(new Set(names).size).toBe(n);
  });

  it('keeps names distinct when a real name already looks like a numbered one', () => {
    const net = renamed(base, [
      ['src', 0],
      ['src 2', 0],
      ['src', 0],
      ['src', 2],
      ['src', 2],
    ]).network;
    const names = [...lineLabels(net).values()];
    expect(new Set(names).size).toBe(names.length);
    expect(names.slice(0, 5)).toEqual(['src', 'src 2', 'src 3', 'src +2', 'src 2 +2']);
  });

  it('draws the distinct names on the map and in the legend', () => {
    const layout = renamed(base, Array.from({ length: n }, () => ['packages/core', 0]));
    const svg = renderSvg(layout, { theme: 'paper', showLabels: true, showLegend: true }, base.reduced.report, { hitAreas: false });
    expect(new Set(lineTitles(svg)).size).toBe(lineTitles(svg).length);
    expect(new Set(legendTexts(svg)).size).toBe(n);
  });

  it('keeps legend names distinct and inside the row when long names are cut', () => {
    const cases: [string, number][][] = [
      // Same long beginning, different endings.
      [`packages/${'x'.repeat(40)}/alpha`, `packages/${'x'.repeat(40)}/beta`, `packages/${'x'.repeat(40)}/gamma`].map((s) => [s, 0]),
      // Different only in the middle.
      [`${'a'.repeat(30)}X${'a'.repeat(30)}`, `${'a'.repeat(30)}Y${'a'.repeat(30)}`].map((s) => [s, 0]),
      // The same long name on every line.
      Array.from({ length: n }, () => [`packages/${'long-name-'.repeat(6)}`, 0]),
      // Long names with extra-module counts.
      [`${'w'.repeat(40)}`, `${'w'.repeat(40)}`].map((s) => [s, 3]),
    ];
    for (const names of cases) {
      const net = renamed(base, names).network;
      const shown = [...legendNames(net).values()];
      expect(new Set(shown).size).toBe(shown.length);
      for (const s of shown) expect(textAdvance(s, 13)).toBeLessThanOrEqual(LEGEND_TEXT_W + 1e-9);
    }
  });

  it('leaves short names as they are', () => {
    const shown = legendNames(base.network);
    for (const l of base.network.lines) {
      const name = imageCopy.lineName(l.name, l.nameExtra);
      if (textAdvance(name, 13) <= LEGEND_TEXT_W) expect(shown.get(l.id)).toBe(name);
    }
  });
});

// ---- notation marks (OPEN D1, D4) ----

describe('notation marks', () => {
  it('keeps an interchange inside the 16 px station box unless three or more lines run side by side', () => {
    expect(interchangeRadius(1)).toBe(INTERCHANGE_R);
    expect(interchangeRadius(2)).toBe(INTERCHANGE_R);
    expect(2 * (INTERCHANGE_R + RING / 2)).toBeLessThanOrEqual(16);
    for (let k = 1; k <= 6; k++) expect(interchangeRadius(k) + RING / 2).toBeGreaterThanOrEqual(((k - 1) * LINE_GAP + LINE_WIDTH) / 2);
  });

  it('draws every interchange the same size today, ringed in ink and filled white', () => {
    const [, res] = AC_RESULTS.find(([n]) => n === 'vitejs/vite')!;
    const marks = [...res.svg.matchAll(/<circle class="st-x"[^>]* r="([\d.]+)" fill="([^"]+)" stroke="([^"]+)"/g)];
    expect(marks.length).toBe(res.network.stations.filter((s) => s.interchange).length);
    for (const m of marks) expect([Number(m[1]), m[2], m[3]]).toEqual([INTERCHANGE_R, THEMES.paper.station, THEMES.paper.ink]);
  });

  it('lists only the marks a map draws, interchanges first', () => {
    for (const [, res] of AC_RESULTS) {
      const keys = legendKeys(res.network);
      expect(keys).toEqual(
        [
          res.network.stations.some((s) => s.interchange) && 'interchange',
          res.network.transfers.length > 0 && 'passage',
          res.network.intercity.length > 0 && 'intercity',
        ].filter(Boolean),
      );
    }
  });

  it('draws an intercity rail row when the map has one', () => {
    const [, res] = AC_RESULTS.find(([n]) => n === 'components 600')!;
    const net: MetroNetwork = { ...res.network, intercity: [{ a: res.network.stations[0].id, b: res.network.stations[1].id }] as MetroNetwork['intercity'] };
    expect(legendKeys(net)).toContain('intercity');
    const svg = renderSvg({ ...res.layout, network: net }, { theme: 'night', showLabels: true, showLegend: true }, res.reduced.report, { hitAreas: true });
    const row = legendKeyRows(svg).find((r) => r.key === 'intercity');
    expect(row?.text).toBe(imageCopy.keys.intercity);
    expect(svg).toContain(`stroke="${THEMES.night.rail}"`);
  });

  it('keeps the notation rows inside the legend height and out of the hit areas', () => {
    const [, res] = AC_RESULTS.find(([n]) => n === 'vitejs/vite')!;
    const svg = renderArt(input(res), art({ poster: false }));
    const height = Number(/<svg [^>]*height="([\d.]+)"/.exec(svg)![1]);
    const ys = [...svg.matchAll(/<g class="lg-key" data-key="\w+">[\s\S]*?<text x="[\d.]+" y="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(ys.length).toBe(2);
    for (const y of ys) expect(y).toBeLessThan(height);
    expect(svg).not.toContain('fill="transparent"');
  });
});

// ---- palette (OPEN D2) ----

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function lab(h: string): [number, number, number] {
  const [r, g, b] = rgb(h).map(linear);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** CIEDE2000 colour difference. */
function deltaE(c1: string, c2: string): number {
  const [L1, a1, b1] = lab(c1);
  const [L2, a2, b2] = lab(c2);
  const rad = Math.PI / 180;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const [p1, p2] = [(1 + G) * a1, (1 + G) * a2];
  const [C1, C2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
  const [h1, h2] = [(Math.atan2(b1, p1) / rad + 360) % 360, (Math.atan2(b2, p2) / rad + 360) % 360];
  let dh = h2 - h1;
  if (C1 * C2 === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
  const Lb = (L1 + L2) / 2;
  const Cp = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2 !== 0) hb = (Math.abs(h1 - h2) > 180 ? hb + (hb < 360 ? 360 : -360) : hb) / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const Rc = 2 * Math.sqrt(Cp ** 7 / (Cp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const Sc = 1 + 0.045 * Cp;
  const Sh = 1 + 0.015 * Cp * T;
  const Rt = -Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad) * Rc;
  const [dl, dc, dhh] = [(L2 - L1) / Sl, (C2 - C1) / Sc, dH / Sh];
  return Math.sqrt(dl ** 2 + dc ** 2 + dhh ** 2 + Rt * dc * dhh);
}
const hue = (h: string) => {
  const [, a, b] = lab(h);
  return (Math.atan2(b, a) / (Math.PI / 180) + 360) % 360;
};

describe('line palette (OPEN D2)', () => {
  const sets = [
    ['paper', tokens.palette.lines, THEMES.paper],
    ['night', tokens.palette.nightLines, THEMES.night],
  ] as const;

  it('has twelve colours per theme, and lineColor picks the set of the theme drawn', () => {
    for (const [, set, theme] of sets) {
      expect(set).toHaveLength(12);
      for (const c of set) expect(c).toMatch(/^#[0-9A-F]{6}$/);
      set.forEach((c, i) => expect(lineColor(i, theme)).toBe(c));
      expect(lineColor(12, theme)).toBe(set[0]);
    }
    expect(lineColor(3)).toBe(tokens.palette.lines[3]);
  });

  it('keeps every line at 3:1 or more against its map background', () => {
    for (const [name, set, theme] of sets) for (const c of set) expect(contrast(c, theme.bg), `${name} ${c}`).toBeGreaterThanOrEqual(3);
  });

  it('keeps lines apart from each other and from the rail and ink greys', () => {
    for (const [name, set, theme] of sets) {
      for (let i = 0; i < set.length; i++) {
        for (let j = i + 1; j < set.length; j++) expect(deltaE(set[i], set[j]), `${name} ${i}-${j}`).toBeGreaterThanOrEqual(12);
        expect(deltaE(set[i], theme.rail), `${name} ${i} rail`).toBeGreaterThanOrEqual(15);
        expect(deltaE(set[i], theme.ink), `${name} ${i} ink`).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it('gives each slot the same hue in both themes', () => {
    tokens.palette.lines.forEach((c, i) => {
      const d = Math.abs(hue(c) - hue(tokens.palette.nightLines[i]));
      expect(Math.min(d, 360 - d), `slot ${i + 1}`).toBeLessThanOrEqual(15);
    });
  });
});

// ---- map font (OPEN YT-10, D19) ----

describe('map font widths (OPEN YT-10)', () => {
  it('draws with the system font stack defined once in the token module', () => {
    expect(FONT).toBe(MAP_FONT);
    expect(MAP_FONT.startsWith('system-ui')).toBe(true);
  });

  it('adds glyph widths, counts wide scripts as one em and never makes bold narrower', () => {
    expect(textAdvance('ab', 10)).toBeCloseTo(textAdvance('a', 10) + textAdvance('b', 10), 9);
    expect(textAdvance('소스', 12)).toBe(24);
    expect(textAdvance('', 12)).toBe(0);
    for (let c = 0x20; c <= 0x7e; c++) {
      const ch = String.fromCharCode(c);
      expect(textAdvance(ch, 100, true), ch).toBeGreaterThanOrEqual(textAdvance(ch, 100));
    }
  });

  it('counts every Hangul syllable and jamo at the measured 1 em, regular and bold (diff DF11, Korean image)', () => {
    // Headless Chrome on Windows, 2026-12-23: the stack (Malgun Gothic) 1.000 em for 302 syllables; Noto Sans KR 0.920.
    expect(HANGUL_EM).toBe(1);
    for (const s of ['가', '힣', '노', '선', 'ㄱ', 'ㅏ', '모든 저장소에는'.replace(/ /g, '')]) {
      expect(textAdvance(s, 10), s).toBeCloseTo(10 * HANGUL_EM * [...s].length, 9);
      expect(textAdvance(s, 10, true), s).toBeCloseTo(10 * HANGUL_EM * [...s].length, 9);
    }
    // A mixed line adds the Hangul em to the Latin table widths.
    expect(textAdvance('마지막 커밋 2026', 12)).toBeCloseTo(5 * 12 * HANGUL_EM + textAdvance('  2026', 12), 9);
  });

  it('keeps every bold label inside the width the layout reserved, and regular labels at the label size', () => {
    let shrunk = 0;
    for (const [, res] of AC_RESULTS) {
      const byId = new Map(res.network.stations.map((s) => [s.id, s]));
      for (const l of res.layout.labels) {
        const s = byId.get(l.station)!;
        const size = labelSize(s.label, l.width, s.interchange);
        if (!s.interchange) expect(size).toBe(LABEL_FONT);
        else expect(textAdvance(s.label, size, true)).toBeLessThanOrEqual(l.width + 1e-9);
        if (size < LABEL_FONT) shrunk++;
        expect(size).toBeGreaterThanOrEqual(9);
      }
    }
    expect(shrunk).toBeGreaterThan(0);
  });
});
