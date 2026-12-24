// S23 (v3): the map image head (PRD R12, AC2-1 image part) and the poster (PRD R28, R29, R30, AC7-1), measured on
// the SVG strings the app downloads, and the IdentityResult contract the screen card reads (decision ledger RC22).
// CASES D-2a to D-2g and I-1a to I-1n; SYSTEM §4-6 v3. Positions are SVG units; text widths are M9 `textAdvance`
// estimates, which never draw narrower than the fonts measured for OPEN YT-10.
import { describe, expect, it } from 'vitest';
import { imageCopy, imageCopies, type Locale } from '../src/design/copy';
import { textAdvance } from '../src/design/font';
import { STRIP_G } from '../src/design/strip';
import { cityG, complexitySign, degreeOf, repositoryComplexity } from '../src/identity';
import { withConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { POSTER_SIZE, renderArt } from '../src/render/poster';
import { RING, THEMES } from '../src/render/render';
import type { CollectedSources, CollectStats } from '../src/source/github';
import type { Collection } from '../src/ui/collect';
import { artInput, artOptions, initialState, mapConfig, openDialog, shareLink, viewOf, type MapView } from '../src/ui/state';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

/** The v2 poster tail line, which AC7-1 says the poster no longer has. */
const DRAWN_WITH = 'Drawn with Metrository';
const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };
const engine = createEngine();

function viewFor(raw: RawGraph, config = mapConfig()): MapView {
  const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: raw.meta.ref, isPrivate: false }, sources: {} as CollectedSources };
  return viewOf(collection, drawMap(engine, raw, config));
}

const VIEWS = new Map(FIXTURE_REPOS.map((r) => [r, viewFor(loadFixture(r))]));

/**
 * The poster as downloaded with the dialog's settings untouched (CASES I-1: 「설정을 바꾸지 않은 채」). The image
 * language follows the screen language (diff DF11), so an English screen gives the English poster.
 */
function defaultPoster(view: MapView, locale: Locale = 'en'): string {
  const dialog = openDialog({ ...initialState(locale), screen: 'map', view }).dialog!;
  return renderArt(artInput(view), artOptions({ ...dialog, lastCommit: { date: '2026-12-19T08:12:00Z' } }, shareLink(view, PAGE)));
}

/** The `<rect class="hd-rule">` rules of an SVG string as [x, y, width, height] (diff DF3). */
const rulesOf = (svg: string) => [...svg.matchAll(/<rect class="hd-rule" [^>]*\/>/g)].map((m) => rectOf(m[0]));

// ---- a small reader for the SVG strings: text elements with their absolute position ----

interface Text {
  cls: string;
  text: string;
  /** Baseline start (or end, for `text-anchor="end"`) and baseline, in root units. */
  x: number;
  y: number;
  size: number;
  left: number;
  right: number;
}

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** Every `<text>` with its position through the `translate`/`scale` of the groups around it. */
function textsOf(svg: string): Text[] {
  const stack = [{ x: 0, y: 0, s: 1 }];
  const out: Text[] = [];
  for (const m of svg.matchAll(/<(\/?)(g|svg|text)\b([^>]*)>(?:([^<]*)<\/text>)?/g)) {
    const [, close, tag, attrs, content] = m;
    const top = stack[stack.length - 1];
    if (close) {
      if (tag !== 'text') stack.pop();
      continue;
    }
    if (tag === 'g' || tag === 'svg') {
      const t = /translate\(([-\d.]+) ([-\d.]+)\)(?: scale\(([-\d.]+)\))?/.exec(attr(m[0], 'transform') ?? '');
      stack.push(t ? { x: top.x + top.s * Number(t[1]), y: top.y + top.s * Number(t[2]), s: top.s * Number(t[3] ?? 1) } : { ...top });
      if (attrs.trimEnd().endsWith('/')) stack.pop();
      continue;
    }
    const x = top.x + top.s * Number(attr(m[0], 'x') ?? 0);
    const y = top.y + top.s * Number(attr(m[0], 'y') ?? 0);
    const size = top.s * Number(attr(m[0], 'font-size') ?? 0);
    const text = unescape(content ?? '');
    const w = textAdvance(text, size, Number(attr(m[0], 'font-weight') ?? 400) >= 600);
    const end = attr(m[0], 'text-anchor') === 'end';
    out.push({ cls: attr(m[0], 'class') ?? '', text, x, y, size, left: end ? x - w : x, right: end ? x : x + w });
  }
  return out;
}

const rootSize = (svg: string) => {
  const m = /<svg [^>]*width="([\d.]+)" height="([\d.]+)"/.exec(svg)!;
  return { width: Number(m[1]), height: Number(m[2]) };
};
const STATS = /^\d+ files?, \d+ stations?, \d+ lines?$/;
const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

/** The left column under the first line of the left half: the lines sharing its left edge, top to bottom. */
function leftColumn(texts: Text[], width: number): Text[] {
  const first = texts.filter((t) => t.left < width / 2).reduce((a, b) => (b.y < a.y ? b : a));
  return texts.filter((t) => near(t.left, first.left) && t.y >= first.y).sort((a, b) => a.y - b.y);
}

// ---- AC2-1, image part: the map image head (CASES D-2a to D-2g) ----

describe('AC2-1 map image head (PRD R12, Figma 152:889)', () => {
  for (const repo of FIXTURE_REPOS) {
    const view = VIEWS.get(repo)!;
    const svg = view.draw.result.svg;
    const { width: W, height: H } = rootSize(svg);
    const texts = textsOf(svg);
    const raw = loadFixture(repo);

    it(`${repo}: D-2a/b/c the first line at the top left is the repository, then the branch, then the stats`, () => {
      const col = leftColumn(texts, W);
      expect(col[0].text).toBe(repo);
      expect(col[0].left).toBeLessThan(W / 2);
      expect(col[0].y).toBeLessThan(H / 4);
      expect(col[1].text).toBe(raw.meta.ref);
      expect(col[2].text).toMatch(STATS);
      expect(col[2].text).toBe(imageCopy.stats(view.draw.result.reduced.report.files, view.draw.result.reduced.report.stations, view.draw.result.reduced.report.lines));
      expect(col[2].y).toBeLessThan(H / 4);
      // Nothing of the map is drawn above the head's last line.
      const labels = texts.filter((t) => t.cls === 'lb');
      expect(Math.min(...labels.map((t) => t.y - t.size))).toBeGreaterThan(col[2].y);
    });

    it(`${repo}: D-2d the Lines legend title starts right of those three lines`, () => {
      const col = leftColumn(texts, W).slice(0, 3);
      const title = texts.find((t) => t.text === imageCopy.legend)!;
      expect(title).toBeDefined();
      expect(title.left).toBeGreaterThan(Math.max(...col.map((t) => t.right)));
      expect(title.y).toBeLessThan(H / 4);
    });

    it(`${repo}: D-2e/f Metrository and the slogan sit in the top right quarter`, () => {
      for (const s of [imageCopy.brand, imageCopy.slogan]) {
        const t = texts.find((x) => x.text === s)!;
        expect(t, s).toBeDefined();
        expect(t.left, s).toBeGreaterThanOrEqual(W / 2);
        expect(t.right, s).toBeLessThanOrEqual(W);
        expect(t.y, s).toBeLessThan(H / 4);
      }
    });

    it(`${repo}: DF3 two heavy rules frame the head across the content width, the legend between them, the map under them`, () => {
      const rules = rulesOf(svg);
      expect(rules).toHaveLength(2);
      const col = leftColumn(texts, W);
      for (const r of rules) {
        expect([r[0], r[2]]).toEqual([16, W - 32]);
        expect(r[3]).toBeGreaterThan(RING);
      }
      for (const m of svg.matchAll(/<rect class="hd-rule" [^>]*fill="([^"]+)"\/>/g)) expect(m[1]).toBe(THEMES.paper.ink);
      expect(rules[0][1] + rules[0][3]).toBeLessThan(col[0].y - col[0].size);
      const headTexts = texts.filter((t) => !t.cls.startsWith('lb'));
      for (const t of headTexts) expect(t.y, t.text).toBeLessThan(rules[1][1]);
      const labels = texts.filter((t) => t.cls === 'lb');
      expect(Math.min(...labels.map((t) => t.y - t.size))).toBeGreaterThan(rules[1][1] + rules[1][3]);
    });

    it(`${repo}: D-2g no type line — Type, Unclassified, close to and Nearest appear 0 times`, () => {
      for (const word of ['Type', 'Unclassified', 'close to', 'Nearest']) expect(texts.filter((t) => t.text.includes(word)).map((t) => t.text), word).toEqual([]);
      expect(svg).not.toContain('class="identity"');
    });
  }
});

// ---- AC7-1: the poster (CASES I-1a to I-1n) ----

/** Each Identity cell's markup, in drawing order: Type, City, Scale, Complexity. */
function cellBlocks(svg: string): string[] {
  const from = svg.indexOf('<g class="identity">');
  return svg.slice(from, svg.indexOf('\n</g>\n</g>', from)).split('<g class="cell" ').slice(1);
}
const cellText = (block: string, cls: string) => [...block.matchAll(new RegExp(`<text class="${cls}"[^>]*>([^<]*)</text>`, 'g'))].map((m) => unescape(m[1]));
const rectOf = (tag: string) => ['x', 'y', 'width', 'height'].map((k) => Number(attr(tag, k)));

describe('AC7-1 poster (PRD R12, R28, R29, R30; Figma 153:2138)', () => {
  for (const repo of FIXTURE_REPOS) {
    const view = VIEWS.get(repo)!;
    const svg = defaultPoster(view);
    const texts = textsOf(svg);
    const W = POSTER_SIZE.width;
    const area = rectOf(/<rect class="poster-map-area"[^>]*\/>/.exec(svg)![0]);
    const head = texts.filter((t) => t.y < area[1]);
    const cells = cellBlocks(svg);
    const cellRects = cells.map((b) => rectOf(/^data-slot="\w+">\n(<rect [^>]*\/>)/.exec(b)![1]));
    const cellsBottom = Math.max(...cellRects.map((r) => r[1] + r[3]));

    it(`${repo}: is the 2:3 poster (1200x1800)`, () => {
      expect(rootSize(svg)).toEqual({ width: 1200, height: 1800 });
    });

    it(`${repo}: I-1a to I-1d (diff DF44-DF46) the head's top left reads the repository with the branch on its line, then the stats; the bare date sits above the head at the right`, () => {
      const col = leftColumn(texts, W);
      expect(col[0].text).toBe(repo);
      expect(col[0].left).toBeLessThan(W / 2);
      expect(col.slice(0, 2).map((t) => t.text)).toEqual([repo, col[1].text]);
      expect(col[1].text).toMatch(STATS);
      for (const t of col.slice(0, 2)) expect(t.y, t.text).toBeLessThan(area[1]);
      // The branch in parentheses on the name's baseline, right after it.
      const branch = texts.find((t) => t.cls === 'hd-branch')!;
      expect(branch.text).toBe(`(${loadFixture(repo).meta.ref})`);
      expect(branch.y).toBeCloseTo(col[0].y, 3);
      expect(branch.left).toBeGreaterThan(col[0].right);
      // The date alone, right-aligned to the head's right edge, above its first rule.
      const date = texts.find((t) => t.cls === 'hd-date')!;
      expect(date.text).toBe('2026-12-19');
      expect(near(date.right, area[0] + area[2])).toBe(true);
      expect(date.y).toBeLessThan(rulesOf(svg)[0][1]);
      expect(texts.filter((t) => /Last commit/.test(t.text))).toEqual([]);
    });

    it(`${repo}: I-1e (diff DF12, DF16) the Lines legend is a band under the map across the content width, in 5 or 6 columns, between two rules; none in the head`, () => {
      expect(head.find((t) => t.text === imageCopy.legend)).toBeUndefined();
      expect(head.filter((t) => t.cls.startsWith('lg') || t.cls === 'key')).toEqual([]);
      const titles = texts.filter((t) => t.text === imageCopy.legend);
      expect(titles).toHaveLength(1);
      expect(titles[0].y).toBeGreaterThan(area[1] + area[3]);
      expect(titles[0].y).toBeLessThan(Math.min(...cellRects.map((r) => r[1])));
      expect(near(titles[0].left, area[0])).toBe(true);
      expect((svg.match(/<g class="lg" /g) ?? []).length).toBe(view.draw.result.network.lines.length);
      const band = /<g class="poster-legend" data-cols="(\d)"/.exec(svg)!;
      expect([5, 6]).toContain(Number(band[1]));
      // The band's rules: one above the legend title, one under its last row, each the map area wide (diff DF3).
      const rules = rulesOf(svg).filter((r) => r[1] > area[1]);
      expect(rules).toHaveLength(2);
      for (const r of rules) expect([near(r[0], area[0]), near(r[2], area[2])]).toEqual([true, true]);
      expect(rules[0][1]).toBeGreaterThanOrEqual(area[1] + area[3]);
      expect(rules[0][1] + rules[0][3]).toBeLessThan(titles[0].y - titles[0].size);
      const legendTexts = texts.filter((t) => t.y > rules[0][1] && t.y < rules[1][1]);
      expect(legendTexts.length).toBeGreaterThan(view.draw.result.network.lines.length);
      for (const t of legendTexts) expect(t.right, t.text).toBeLessThanOrEqual(area[0] + area[2] + 0.5);
    });

    it(`${repo}: DF3 two heavy rules frame the head, the map area wide, thicker than a line on the map`, () => {
      const rules = rulesOf(svg).filter((r) => r[1] < area[1]);
      expect(rules).toHaveLength(2);
      const col = leftColumn(texts, W);
      expect(rules[0][1] + rules[0][3]).toBeLessThan(col[0].y - col[0].size);
      expect(rules[1][1]).toBeGreaterThan(col[1].y);
      for (const r of rules) {
        expect([near(r[0], area[0]), near(r[2], area[2])]).toEqual([true, true]);
        // Heavier than the ring that outlines a station and a passage, even before the map is scaled down.
        expect(r[3]).toBeGreaterThan(1.5 * RING);
      }
      // In the theme's primary text ink (diff DF3).
      for (const m of svg.matchAll(/<rect class="hd-rule" [^>]*fill="([^"]+)"\/>/g)) expect(m[1]).toBe(THEMES.paper.ink);
    });

    it(`${repo}: I-1f/g Metrository and the slogan are at the head's top right`, () => {
      for (const s of [imageCopy.brand, imageCopy.slogan]) {
        const t = head.find((x) => x.text === s)!;
        expect(t, s).toBeDefined();
        expect(t.left, s).toBeGreaterThanOrEqual(W / 2);
        expect(t.right, s).toBeLessThanOrEqual(W);
      }
    });

    it(`${repo}: I-1h/i (diff DF45) under the four cells only the source line; the QR sits in the head; no scan line, no Drawn with Metrository`, () => {
      const after = svg.slice(svg.indexOf('\n</g>\n</g>', svg.indexOf('<g class="identity">')) + '\n</g>\n</g>'.length);
      expect(after).toMatch(/^\n<text class="source"[^>]*>[^<]*<\/text>\n<\/svg>$/);
      const below = texts.filter((t) => t.y - t.size > cellsBottom);
      expect(below.map((t) => t.text)).toEqual([imageCopy.metroSource]);
      const qr = rectOf(/<g class="qr"[^>]*>\n(<rect [^>]*\/>)/.exec(svg)![1]);
      expect(qr[1] + qr[3]).toBeLessThan(area[1]);
      expect(near(qr[0] + qr[2], area[0] + area[2])).toBe(true);
      expect(svg).not.toContain('class="scan"');
      expect(texts.filter((t) => t.text.includes(DRAWN_WITH))).toEqual([]);
      expect(svg).not.toContain(DRAWN_WITH);
    });

    it(`${repo}: I-1j the map area is the poster width less twice the repository name's left x (within 1 unit)`, () => {
      const repoLeft = leftColumn(texts, W)[0].left;
      expect(Math.abs(area[2] - (W - 2 * repoLeft))).toBeLessThanOrEqual(1);
      // The map itself stays inside that area.
      const map = /<g class="map" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)">/.exec(svg)!;
      expect(Number(map[1])).toBeGreaterThanOrEqual(area[0] - 0.1);
      expect(Number(map[2])).toBeGreaterThanOrEqual(area[1] - 0.1);
    });

    it(`${repo}: I-1k every cell has two or more lines under its slot name, a value and a note`, () => {
      expect(cells).toHaveLength(4);
      cells.forEach((b, i) => {
        expect(cellText(b, 'slot'), `cell ${i}`).toHaveLength(1);
        expect(cellText(b, 'value').length, `cell ${i}`).toBeGreaterThanOrEqual(1);
        expect(cellText(b, 'note').length, `cell ${i}`).toBeGreaterThanOrEqual(1);
        expect(cellText(b, 'value').length + cellText(b, 'note').length).toBeGreaterThanOrEqual(2);
      });
      expect(cells.map((b) => cellText(b, 'slot')[0])).toEqual(['Type', 'City', 'Scale', 'Complexity']);
      expect(cellText(cells[1], 'note').join(' ')).toBe(imageCopy.urbanLine(view.identity.urban));
      expect(cellText(cells[2], 'note').join(' ')).toBe(imageCopy.scaleLine(view.identity.scale));
      // DF40 with DF22: the Complexity note is the sign line (the old measured-against line is gone).
      const c = view.identity.complexity;
      expect(cellText(cells[3], 'note').join(' ')).toBe(imageCopy.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation)));
    });

    it(`${repo}: I-1l (diff DF6, DF7, DF25, DF28, DF39) the Type value is a type name; a classified one's note is its structure line alone, an Unclassified one's the degree word with the nearest type's shape`, () => {
      const id = view.identity;
      const value = cellText(cells[0], 'value').join(' ');
      expect(value).toBe(id.archetype.primary === null ? id.nearest : id.combined);
      expect(value).not.toContain('Unclassified');
      const note = cellText(cells[0], 'note').join(' ');
      if (id.archetype.primary === null) {
        const closeness = imageCopy.closeToShape(id.nearest, id.degree);
        expect(note).toBe(closeness);
        expect(closeness).toMatch(/^(Somewhat|Fairly|Very) close to a shape where /);
        expect(note).not.toContain(id.nearest);
      } else {
        const first = imageCopy.typeLine(id.archetype.primary, id.archetype.secondary);
        expect(first.length).toBeGreaterThan(0);
        expect(note).toBe(first);
        expect(note).not.toMatch(/close to/);
      }
      expect(note).not.toMatch(/\d%|next|Next/);
    });

    it(`${repo}: I-1m (diff DF5, DF40, DF47) the Complexity value is the score card's, over the relation in words and the metro name`, () => {
      const c = view.identity.complexity;
      // DF40: the value is the G with the stations and lines it counted, as on the screen card (DF22).
      expect(cellText(cells[3], 'value').join(' ')).toBe(imageCopy.score(c.g, c.parts.S, c.parts.L));
      const note = cellText(cells[3], 'note').join(' ');
      expect(note).toMatch(/^((As complex as|A bit simpler than|A bit more complex than) the |Simpler than the Hong Kong MTR$|More complex than the New York City Subway$)/);
      expect(note).not.toMatch(/[=≤≥<>]/);
      expect(note).toBe(imageCopy.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation)));
    });

    it(`${repo}: I-1n the Complexity cell holds the nearest city's drawing (DF4), no strip, no bar`, () => {
      const b = cells[3];
      const drawings = [...b.matchAll(/<g class="city" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)" data-city="([\w-]+)">/g)];
      expect(drawings.map((d) => d[4])).toEqual([view.identity.complexity.nearest]);
      expect(b).not.toMatch(/strip-card|strip-mark|class="pic"/);
    });
  }
});

// ---- diff DF11: the Korean poster and map image (image language 한국어) ----

describe('DF11 Korean image text (image language 한국어)', () => {
  const ko = imageCopies.ko;
  for (const repo of FIXTURE_REPOS) {
    const view = VIEWS.get(repo)!;
    const svg = defaultPoster(view, 'ko');
    const texts = textsOf(svg);
    const W = POSTER_SIZE.width;
    const area = rectOf(/<rect class="poster-map-area"[^>]*\/>/.exec(svg)![0]);
    const cells = cellBlocks(svg);

    it(`${repo}: a Korean screen downloads the Korean poster: head, band, cells and source in Korean (no scan line, diff DF45)`, () => {
      const col = leftColumn(texts, W);
      expect(col.slice(0, 2).map((t) => t.text)).toEqual([repo, ko.stats(view.draw.result.reduced.report.files, view.draw.result.reduced.report.stations, view.draw.result.reduced.report.lines)]);
      expect(texts.find((t) => t.cls === 'hd-branch')!.text).toBe(`(${loadFixture(repo).meta.ref})`);
      expect(texts.find((t) => t.cls === 'hd-date')!.text).toBe('2026-12-19');
      expect(texts.find((t) => t.text === ko.brand)).toBeDefined();
      expect(texts.find((t) => t.text === ko.slogan)).toBeDefined();
      expect(texts.filter((t) => t.text === ko.legend).map((t) => t.y > area[1] + area[3])).toEqual([true]);
      expect(cells.map((b) => cellText(b, 'slot')[0])).toEqual(['유형', '도시 구성', '규모', '복잡도']);
      expect(cellText(cells[1], 'note').join(' ')).toBe(ko.urbanLine(view.identity.urban));
      expect(cellText(cells[2], 'note').join(' ')).toBe(ko.scaleLine(view.identity.scale));
      // DF40: the score over the sign line, the city named alone (DF38).
      const c = view.identity.complexity;
      expect(cellText(cells[3], 'value').join(' ')).toBe(ko.score(c.g, c.parts.S, c.parts.L));
      expect(cellText(cells[3], 'note').join(' ')).toBe(ko.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation)));
      expect(cellText(cells[3], 'note').join(' ')).not.toContain('지하철');
      expect(texts.find((t) => t.cls === 'scan')).toBeUndefined();
      expect(texts.find((t) => t.cls === 'source')!.text).toBe(ko.metroSource);
    });

    it(`${repo}: no copy text runs past the poster padding or its cell, and no two text lines overlap`, () => {
      const copyTexts = texts.filter((t) => !t.cls.startsWith('lb'));
      for (const t of copyTexts) expect([t.left >= 0, t.right <= W], `${t.cls} ${t.text}`).toEqual([true, true]);
      cells.forEach((b, i) => {
        const r = rectOf(/^data-slot="\w+">\n(<rect [^>]*\/>)/.exec(b)![1]);
        const inCell = copyTexts.filter((t) => t.y > r[1] && t.y < r[1] + r[3] && t.left >= r[0] && t.left < r[0] + r[2]);
        expect(inCell.length, `cell ${i}`).toBeGreaterThanOrEqual(3);
        for (const t of inCell) expect(t.right, `cell ${i} ${t.text}`).toBeLessThanOrEqual(r[0] + r[2]);
        const ys = inCell.map((t) => t.y).sort((p, q) => p - q);
        for (let k = 1; k < ys.length; k++) expect(ys[k] - ys[k - 1], `cell ${i}`).toBeGreaterThan(10);
      });
    });
  }
});

// ---- the IdentityResult contract (SYSTEM §1, §4-5 v3, §4-10; decision ledger RC22) ----

describe('IdentityResult carries the degree word and ComplexityResult (RC22)', () => {
  /**
   * The fixtures' places on the strip, measured at the DF30 build (G on the network without drawing budgets). Before
   * DF30 (SYSTEM §4-6 지은 것(S22)) vite sat at 0.572 and hono at 0.635; ky and express sit below the budgets and stay.
   */
  const PLACES: Record<string, number> = { 'sindresorhus/ky': 0.154, 'vitejs/vite': 0.623, 'honojs/hono': 0.827, 'expressjs/express': 0 };

  it('viewOf sets the degree from the similarity and G from the uncapped network with the strip G', () => {
    for (const repo of FIXTURE_REPOS) {
      const id = VIEWS.get(repo)!.identity;
      expect(id.degree, repo).toBe(degreeOf(id.similarity));
      expect(id.complexity, repo).toEqual(repositoryComplexity(createEngine(), loadFixture(repo), STRIP_G));
      expect(id.complexity.position, repo).toBeCloseTo(PLACES[repo], 3);
    }
  });

  it('the map settings change neither G nor the sentence (SYSTEM §4-10 invariant)', () => {
    for (const repo of FIXTURE_REPOS) {
      const raw = loadFixture(repo);
      const few = viewFor(raw, withConfig({ selection: { maxStations: 12 }, clustering: { maxLines: 3 } }));
      const base = VIEWS.get(repo)!;
      expect(few.draw.result.network.stations.length).toBeLessThan(base.draw.result.network.stations.length + 1);
      expect(few.identity.complexity, repo).toEqual(base.identity.complexity);
    }
  });
});
