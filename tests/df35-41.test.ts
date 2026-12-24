// v3 rows DF35 to DF41 (docs/v3-screen-polish/ledger/diff.md, Sirius 2026-12-24): the rules and strings measured in
// Node. The screen itself (the gap in px, the card and poster values at 360, 768 and 1440 without overflow, the sun and
// moon buttons' widths and names) is measured on the real page by tests/browser/df35-41.slow.ts.
//  - DF35: the comparison sentence stands at least one spacing step further from its row of drawings.
//  - DF36: the Complexity card, the poster Complexity cell and the example cards draw the nearest city in the
//    Identity picture style: tile background, picture inks, picture line width and station marks.
//  - DF37: water is a pale blue in the day and night themes and in the picture style, under the lines in weight.
//  - DF38: Korean names a comparison metro by its city alone.
//  - DF39: an Unclassified type has one line, the closeness with the nearest type's shape and no type name.
//  - DF40: the complexity value is the G with the stations and lines it counted.
//  - DF41: the day theme takes the picture background, its lines keep 3:1, its buttons are a sun and a moon.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CITY_ART, CITY_SKETCHES, cityArt, cityInterchanges, cityPicture, cityTemplate, cityTermini } from '../src/design/city-art';
import { CITY_IDS, imageCopies, screenCopy, type CityId } from '../src/design/copy';
import { textAdvance } from '../src/design/font';
import { PICTURE_INTERCHANGE, PICTURE_LINE_WIDTH, PICTURE_STATION, PICTURE_TILE } from '../src/design/pictures';
import { tokens } from '../src/design/tokens';
import { cityG, complexitySign, type IdentityResult } from '../src/identity';
import { ARCHETYPES } from '../src/identity/archetypes';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { POSTER_CITY_UNIT, cellTexts, renderArt, scoreUnits, typeCell } from '../src/render/poster';
import type { CollectStats, CollectedSources } from '../src/source/github';
import { identityCard } from '../src/ui/card';
import type { Collection } from '../src/ui/collect';
import { exampleCards } from '../src/ui/examples';
import { EXAMPLE_MAPS } from '../src/design/examples';
import { artInput, artOptions, initialState, mapConfig, openDialog, shareLink, viewOf, type MapView } from '../src/ui/state';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const ko = screenCopy.ko;
const en = screenCopy.en;
const CSS = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const engine = createEngine();
const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };

function viewFor(raw: RawGraph): MapView {
  const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: raw.meta.ref, isPrivate: false }, sources: {} as CollectedSources };
  return viewOf(collection, drawMap(engine, raw, mapConfig()));
}
const VIEWS = new Map(FIXTURE_REPOS.map((r) => [r, viewFor(loadFixture(r))]));

// ---- colour arithmetic (WCAG 2 relative luminance, as tests/notation.test.ts) ----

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
/** Hue in degrees, NaN for a grey. */
const hue = (h: string) => {
  const [r, g, b] = rgb(h);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return Number.NaN;
  const raw = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (raw * 60 + 360) % 360;
};

/** A minimal IdentityResult for the card: one city, one relation, the parts of a network. */
function idWith(over: Partial<IdentityResult>, parts = { S: 80, L: 12, K: 20, E: 90, P: 1, C: 11 }): IdentityResult {
  return {
    archetype: { primary: null, secondary: null },
    combined: 'Unclassified',
    nearest: 'Grid City',
    second: 'Hub City',
    weak: false,
    similarity: 40,
    urban: 'Single City',
    scale: 'Town',
    ncs: 30,
    degree: 'somewhat',
    complexity: { g: 22, parts, nearest: 'osaka', relation: 'like', position: 0.5 },
    ...over,
  } as IdentityResult;
}

// ---- DF35 ----

describe('DF35: the comparison sentence stands further from its row of drawings', () => {
  it('adds space/4 less the column gap under the sentence, so the gap is space/4 (two steps over space/2) at every width', () => {
    const rule = /\.id-complexity > \.id-value \{([^}]*)\}/.exec(CSS);
    expect(rule, '.id-complexity > .id-value rule').not.toBeNull();
    expect(rule![1]).toMatch(/margin-bottom: calc\(var\(--space-4\) - var\(--space-2\)\)/);
    // The column gap itself stays space/2 (the row and the source line keep 8px), and no media query undoes the rule.
    expect(/\.id-complexity \{[^}]*gap: var\(--space-2\);/.exec(CSS)).not.toBeNull();
    expect(CSS.match(/\.id-complexity > \.id-value/g)).toHaveLength(1);
    expect(tokens.light['space/4']).toBeGreaterThan(tokens.light['space/2-5']);
    expect(tokens.dark['space/4']).toBeGreaterThan(tokens.dark['space/2-5']);
  });
});

// ---- DF36 and DF37 ----

const identity = tokens.palette.identity;
const PICTURE_COLOURS = new Set([identity.tile, identity.water, identity.rail, identity.station, identity.stationStroke, ...Object.values(identity.lines)]);
const fills = (svg: string) => [...svg.matchAll(/(?:fill|stroke)="(#[0-9A-F]{6})"/g)].map((m) => m[1]);
const attrs = (svg: string, tag: string, name: string) => [...svg.matchAll(new RegExp(`<${tag} [^>]*\\s${name}="([\\d.]+)"`, 'g'))].map((m) => Number(m[1]));

describe('DF36: the Complexity slot draws the nearest city in the Identity picture style', () => {
  const UNITS = { card: CITY_ART.width / PICTURE_TILE.width, poster: POSTER_CITY_UNIT, example: CITY_ART.height / PICTURE_TILE.height };

  it('uses only the picture colours, the tile background without rounded corners, and keeps data-city', () => {
    for (const id of CITY_IDS) {
      const svg = cityPicture(id, UNITS.card);
      expect(fills(svg).every((c) => PICTURE_COLOURS.has(c)), `${id} ${fills(svg).filter((c) => !PICTURE_COLOURS.has(c))}`).toBe(true);
      expect(svg).toMatch(new RegExp(`^<svg [^>]*data-city="${id}"`));
      expect(svg).toContain(`<rect width="${CITY_ART.width}" height="${CITY_ART.height}" fill="${identity.tile}"/>`);
      expect(svg).not.toMatch(/rx=/);
      // No map theme colour that the pictures do not share (the day background is the tile colour since DF41).
      for (const theme of [tokens.palette.map.paper, tokens.palette.map.night])
        for (const c of [theme.ink, theme.muted, theme.city]) expect(fills(svg), `${id} ${c}`).not.toContain(c);
    }
  });

  it('draws lines and marks as wide on screen as the pictures beside it, at the card, the poster and the example units', () => {
    for (const [where, unit] of Object.entries(UNITS)) {
      for (const id of CITY_IDS) {
        const svg = cityPicture(id, unit);
        const s = CITY_SKETCHES[id];
        const lines = attrs(svg, 'path', 'stroke-width').slice(s.water.filter((w) => !w.area).length);
        expect(lines, `${where} ${id}`).toHaveLength(s.lines.length);
        for (const w of lines) expect(w, `${where} ${id} line`).toBeCloseTo(PICTURE_LINE_WIDTH * unit, 2);
        const radii = attrs(svg, 'circle', 'r');
        const inter = cityInterchanges(s).length;
        expect(radii.length, `${where} ${id} marks`).toBe(inter + cityTermini(s).length);
        radii.slice(0, inter).forEach((r) => expect(r).toBeCloseTo(PICTURE_INTERCHANGE.r * unit, 2));
        radii.slice(inter).forEach((r) => expect(r).toBeCloseTo(PICTURE_STATION.r * unit, 2));
      }
    }
    // The units are what the places draw: the card shows tile and city 128px wide, the example cards 56px high.
    expect(UNITS.card).toBeCloseTo(0.825, 6);
    expect(UNITS.example).toBeCloseTo(0.6, 6);
  });

  it('keeps the comparison row in the map theme colours (cityArt)', () => {
    expect(cityArt('seoul', 'paper')).toContain(tokens.palette.map.paper.bg);
    expect(cityArt('seoul', 'night')).toContain(tokens.palette.map.night.bg);
    expect(cityArt('seoul', 'night')).not.toContain(identity.tile);
  });

  it('the poster Complexity cell draws the picture-style city in both map themes', () => {
    const view = VIEWS.get('vitejs/vite')!;
    for (const theme of ['paper', 'night'] as const) {
      const dialog = { ...openDialog({ ...initialState('en'), screen: 'map', view }).dialog!, theme };
      const svg = renderArt(artInput(view), artOptions({ ...dialog, lastCommit: { date: '2026-12-19' } }, shareLink(view, PAGE)));
      const cell = svg.slice(svg.indexOf('<g class="cell" data-slot="complexity">'));
      const city = cityPicture(view.identity.complexity.nearest, POSTER_CITY_UNIT);
      expect(cell, theme).toContain(city);
      expect(svg.split(city).length - 1, theme).toBe(1);
      expect(svg, theme).not.toContain(cityArt(view.identity.complexity.nearest, theme));
    }
  });

  it('the example cards draw the picture-style city too', () => {
    for (const ex of EXAMPLE_MAPS) {
      const card = exampleCards(ex, 'ko')[3];
      expect(card.picture).toBe(cityPicture((card.picture.match(/data-city="([\w-]+)"/)![1]) as CityId, CITY_ART.height / PICTURE_TILE.height));
    }
  });
});

describe('DF37: water reads as water, a pale blue under the lines', () => {
  const places = [
    ['day', tokens.palette.map.paper.water, tokens.palette.map.paper.bg, tokens.palette.lines],
    ['night', tokens.palette.map.night.water, tokens.palette.map.night.bg, tokens.palette.nightLines],
    ['picture', identity.water, identity.tile, Object.values(identity.lines)],
  ] as const;

  it('is blue, distinct from its background and weaker against it than the weakest line', () => {
    for (const [name, water, bg, lines] of places) {
      const h = hue(water);
      expect(h, `${name} hue ${h}`).toBeGreaterThanOrEqual(195);
      expect(h, `${name} hue ${h}`).toBeLessThanOrEqual(225);
      expect(contrast(water, bg), `${name} against its background`).toBeGreaterThanOrEqual(1.15);
      // The map lines hold 3:1, so on the maps water stays under half of that; the pictures' amber holds only 1.68:1.
      const weakest = Math.min(...lines.map((l) => contrast(l, bg)));
      expect(contrast(water, bg), `${name} under the lines (${weakest.toFixed(2)})`).toBeLessThan(name === 'picture' ? weakest : weakest / 2);
    }
  });

  it('draws every water band and area in the water slot, never the city area colour, in both themes', () => {
    for (const id of CITY_IDS) {
      const t = cityTemplate(id);
      const water = CITY_SKETCHES[id].water.length;
      expect(t.match(/\{water\}/g)?.length ?? 0, id).toBe(water);
      expect(t, id).not.toContain('{city}');
      for (const theme of ['paper', 'night'] as const) {
        const art = cityArt(id, theme);
        expect(art.split(`"${tokens.palette.map[theme].water}"`).length - 1, `${id} ${theme}`).toBe(water);
      }
      expect(cityPicture(id, 1).split(`"${identity.water}"`).length - 1, `${id} picture`).toBe(water);
    }
    // Hong Kong's harbour keeps its band: same shape, same place, same width.
    expect(cityTemplate('hong-kong')).toContain('<path d="M0 42L132 42" fill="none" stroke="{water}" stroke-width="6" stroke-linejoin="round"/>');
  });
});

// ---- DF38 ----

describe('DF38: Korean names a comparison metro by its city alone', () => {
  it('writes the comparison sentence, the sign line and the poster sign with the bare city name', () => {
    expect(ko.identity.compare('osaka', 'like')).toBe('이 저장소는 "오사카"만큼 복잡해요');
    expect(ko.identity.compare('hong-kong', 'simpler')).toBe('이 저장소는 홍콩보다 단순해요');
    expect(ko.identity.compare('new-york', 'more')).toBe('이 저장소는 뉴욕보다 복잡해요');
    expect(ko.identity.sign('osaka', '≤')).toBe('≤ 오사카');
    expect(imageCopies.ko.compare('osaka', '≤')).toBe('≤ 오사카');
    for (const id of CITY_IDS) {
      expect(ko.identity.metros[id], id).toBe(ko.identity.cities[id]);
      expect(ko.identity.metros[id], id).not.toContain('지하철');
    }
  });

  it('keeps the English metro names', () => {
    expect(en.identity.compare('osaka', 'like')).toBe('This repository is as complex as the Osaka Metro');
    expect(en.identity.sign('hong-kong', '<')).toBe('< Hong Kong MTR');
    expect(imageCopies.en.compare('osaka', '=')).toBe('= Osaka Metro');
  });
});

// ---- DF39 ----

describe('DF39: an Unclassified type has one line, the closeness with the nearest type\'s shape', () => {
  it('writes 「연결이 고르게 퍼진 모양에 조금 가까워요」 and its English, no type name, one degree word', () => {
    const [type] = identityCard(idWith({}), ko);
    expect([type.value, ...type.glosses]).toEqual(['Grid City', '연결이 고르게 퍼진 모양에 조금 가까워요']);
    const [typeEn] = identityCard(idWith({}), en);
    expect([typeEn.value, ...typeEn.glosses]).toEqual(['Grid City', 'Somewhat close to a shape where connections spread evenly']);
    for (const name of ARCHETYPES)
      for (const degree of ['somewhat', 'fairly', 'very'] as const)
        for (const lang of [ko, en]) {
          const line = lang.identity.closeToShape(name, degree);
          expect(ARCHETYPES.some((a) => line.includes(a)), `${name} ${degree}: ${line}`).toBe(false);
          expect(line).not.toMatch(/[.!?%]$/);
        }
    expect(ko.identity.closeToShape('Hub City', 'very')).toBe('노선들이 허브 하나에 몰린 모양에 상당히 가까워요');
    expect(en.identity.closeToShape('Linear Town', 'fairly')).toBe('Fairly close to a shape where stations run in one long chain');
  });

  it('drops the unique-shape line from the screen and the poster, and its keys', () => {
    for (const lang of ['ko', 'en'] as const) {
      expect(Object.keys(screenCopy[lang].identity)).not.toContain('unique');
      expect(Object.keys(imageCopies[lang])).not.toContain('uniqueShape');
    }
    const cell = typeCell(idWith({}), imageCopies.ko);
    expect(cell).toEqual({ slot: '유형', value: 'Grid City', notes: ['연결이 고르게 퍼진 모양에 조금 가까워요'] });
  });

  it('keeps a classified type as DF28 has it: the structure sentence alone', () => {
    const classified = idWith({ archetype: { primary: 'Hub City', secondary: null } as IdentityResult['archetype'], combined: 'Hub City', nearest: 'Hub City' });
    expect(identityCard(classified, ko)[0].glosses).toEqual(['노선들이 허브 하나에 몰린 구조예요']);
    expect(typeCell(classified, imageCopies.en).notes).toEqual(['Lines gather at one hub']);
  });

  it('the three Unclassified fixtures read one type line on screen and on the poster', () => {
    for (const repo of ['sindresorhus/ky', 'honojs/hono', 'vitejs/vite']) {
      const id = VIEWS.get(repo)!.identity;
      expect(id.archetype.primary, repo).toBeNull();
      for (const lang of ['ko', 'en'] as const) {
        expect(identityCard(id, screenCopy[lang])[0].glosses, `${repo} ${lang}`).toEqual([screenCopy[lang].identity.closeToShape(id.nearest, id.degree)]);
        expect(cellTexts(id, imageCopies[lang])[0].notes, `${repo} ${lang}`).toEqual([imageCopies[lang].closeToShape(id.nearest, id.degree)]);
      }
    }
  });
});

// ---- DF40 ----

describe('DF40: the complexity value is the G with the stations and lines it counted', () => {
  it('writes 「22: 역 80개, 노선 12개」 and 「22: 80 stations, 12 lines」 on the card, counts as COPY §4', () => {
    const card = identityCard(idWith({}), ko)[3];
    expect(card).toEqual({ slot: 'complexity', name: '복잡도', value: '22: 역 80개, 노선 12개', glosses: ['≤ 오사카'] });
    expect(identityCard(idWith({}), en)[3].value).toBe('22: 80 stations, 12 lines');
    const one = idWith({ complexity: { g: 1.4, parts: { S: 1, L: 1, K: 0, E: 0, P: 1, C: 0 }, nearest: 'hong-kong', relation: 'simpler', position: 0 } });
    expect(identityCard(one, en)[3].value).toBe('1: 1 station, 1 line');
    expect(identityCard(one, ko)[3].value).toBe('1: 역 1개, 노선 1개');
    const big = idWith({ complexity: { g: 1234.5, parts: { S: 4321, L: 15, K: 0, E: 0, P: 1, C: 0 }, nearest: 'new-york', relation: 'more', position: 1 } });
    expect(identityCard(big, ko)[3].value).toBe('1,235: 역 4,321개, 노선 15개');
    expect(identityCard(big, en)[3].value).toBe('1,235: 4,321 stations, 15 lines');
  });

  it('counts the network G was counted on (the uncapped network of DF30), for each fixture', () => {
    for (const repo of FIXTURE_REPOS) {
      const cx = VIEWS.get(repo)!.identity.complexity;
      expect(identityCard(VIEWS.get(repo)!.identity, ko)[3].value, repo).toBe(`${Math.round(cx.g)}: 역 ${cx.parts.S.toLocaleString('en')}개, 노선 ${cx.parts.L}개`);
    }
  });

  it('the poster Complexity cell is the score card: the same value over the sign line (diff DF22)', () => {
    for (const repo of FIXTURE_REPOS) {
      const id = VIEWS.get(repo)!.identity;
      const c = id.complexity;
      const sign = complexitySign(c.g, cityG(c.nearest), c.relation);
      for (const lang of ['ko', 'en'] as const) {
        const cell = cellTexts(id, imageCopies[lang])[3];
        expect(cell.value, `${repo} ${lang}`).toBe(identityCard(id, screenCopy[lang])[3].value);
        expect(cell.notes, `${repo} ${lang}`).toEqual([imageCopies[lang].compare(c.nearest, sign)]);
      }
    }
    expect(Object.keys(imageCopies.en)).not.toContain('measuredAgainst');
  });

  it('breaks the value only between its units (the G, each count with its noun), never inside a count and its noun', () => {
    expect(scoreUnits('22: 역 80개, 노선 12개')).toEqual(['22:', '역 80개,', '노선 12개']);
    expect(scoreUnits('1,235: 4,321 stations, 15 lines')).toEqual(['1,235:', '4,321 stations,', '15 lines']);
    for (const s of ['22: 역 80개, 노선 12개', '1: 1 station, 1 line']) expect(scoreUnits(s).join(' ')).toBe(s);
    expect(/\.phrase \{[^}]*display: inline-block;[^}]*max-width: 100%;/.exec(CSS)).not.toBeNull();
  });

  it('fits the poster cell at the value size, breaking only between phrases, up to four-digit counts', () => {
    const view = VIEWS.get('vitejs/vite')!;
    const dialog = openDialog({ ...initialState('en'), screen: 'map', view }).dialog!;
    const CASES = [
      view.identity.complexity,
      { ...view.identity.complexity, g: 1234.5, parts: { ...view.identity.complexity.parts, S: 4321, L: 15 } },
      { ...view.identity.complexity, g: 9999, parts: { ...view.identity.complexity.parts, S: 9999, L: 1 } },
    ];
    for (const complexity of CASES)
      for (const lang of ['ko', 'en'] as const) {
        const identity = { ...view.identity, complexity };
        const svg = renderArt({ ...artInput(view), identity }, artOptions({ ...dialog, lang, lastCommit: { date: '2026-12-19' } }, shareLink(view, PAGE)));
        const block = svg.split('<g class="cell" ').find((b) => b.startsWith('data-slot="complexity"'))!;
        const [cx, cy, cw, ch] = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(block)!.slice(1).map(Number);
        const texts = [...block.matchAll(/<text class="(value|note)" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"( font-weight="700")?[^>]*>([^<]*)<\/text>/g)];
        const what = `${lang} ${complexity.parts.S}`;
        for (const m of texts) {
          const [x, y, size] = [Number(m[2]), Number(m[3]), Number(m[4])];
          const t = m[6].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
          expect(y - size, `${what} ${t}`).toBeGreaterThanOrEqual(cy);
          expect(y + size * 0.3, `${what} ${t}`).toBeLessThanOrEqual(cy + ch);
          expect(x + textAdvance(t, size, !!m[5]), `${what} ${t}`).toBeLessThanOrEqual(cx + cw + 0.1);
        }
        const value = texts.filter((m) => m[1] === 'value');
        const want = imageCopies[lang].score(complexity.g, complexity.parts.S, complexity.parts.L);
        expect(value.map((m) => m[6]).join(' '), what).toBe(want);
        // Each line is whole units, and the value keeps one size (not shrunk to fit a broken unit).
        const units = scoreUnits(want);
        const joins = units.flatMap((_, i) => units.map((__, j) => units.slice(i, j + 1).join(' '))).filter(Boolean);
        for (const m of value) expect(joins, `${what} ${m[6]}`).toContain(m[6]);
        expect(new Set(value.map((m) => m[4])).size, what).toBe(1);
      }
  });
});

// ---- DF41 ----

describe('DF41: the day theme', () => {
  const day = tokens.palette.map.paper;

  it('takes the Identity picture background, color/bg/primary/subtle', () => {
    expect(day.bg).toBe(tokens.light['color/bg/primary/subtle']);
    expect(day.bg).toBe('#F1EFFF');
    expect(day.bg).toBe(identity.tile);
  });

  it('moves the city area to a shade of the new background, at the old paper step', () => {
    const step = contrast(day.city, day.bg);
    expect(step).toBeGreaterThanOrEqual(1.08);
    expect(step).toBeLessThanOrEqual(1.15);
    expect(Math.abs(hue(day.city) - hue(day.bg))).toBeLessThanOrEqual(8);
    expect(luminance(day.city)).toBeLessThan(luminance(day.bg));
  });

  it('keeps all twelve line colours at 3:1 or more on it', () => {
    for (const c of tokens.palette.lines) expect(contrast(c, day.bg), c).toBeGreaterThanOrEqual(3);
  });

  it('names the theme buttons 낮 테마 and 밤 테마 (Day theme, Night theme); the ids stay paper and night', () => {
    expect(ko.controls.themes).toEqual({ paper: '낮 테마', night: '밤 테마' });
    expect(en.controls.themes).toEqual({ paper: 'Day theme', night: 'Night theme' });
  });

  it('draws the sun and the moon as UI icons: 18-unit viewBox, 1.8 strokes, round caps', () => {
    for (const name of ['sun', 'moon']) {
      const file = fileURLToPath(new URL(`../src/ui/assets/${name}.svg`, import.meta.url));
      expect(existsSync(file), name).toBe(true);
      const svg = readFileSync(file, 'utf8');
      expect(svg, name).toMatch(/viewBox="0 0 18 18"/);
      const paths = [...svg.matchAll(/<path [^>]*>/g)].map((m) => m[0]);
      expect(paths.length, name).toBeGreaterThan(0);
      for (const p of paths) {
        expect(p, name).toMatch(/stroke-width="1.8"/);
        expect(p, name).toMatch(/stroke-linecap="round"/);
        expect(p, name).toMatch(/stroke="#[0-9A-F]{6}"/);
      }
      expect(svg, name).toMatch(/fill="none"/);
    }
  });

  it('gives an icon choice the same box and the text colour', () => {
    const rule = /\.segment button\.segment-icon \.icon \{([^}]*)\}/.exec(CSS);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/width: 18px;/);
    expect(rule![1]).toMatch(/height: 18px;/);
    expect(rule![1]).toMatch(/background: currentColor;/);
  });
});
