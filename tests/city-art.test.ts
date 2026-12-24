// DF4 (ledger diff DF4 over PRD R16, R19, R20, R30, AC3-2): the 15 city drawings (M9 `src/design/city-art.ts`), the
// screen card's complexity heading and row of four cities, the complexity card's G and sign line since diff DF22
// (M8 `src/ui/card.ts`), and the drawing of the
// nearest city in the poster's Complexity cell (M5 `src/render/poster.ts`). The DOM of the row is read by
// tests/browser/s29.slow.ts.
import { describe, expect, it } from 'vitest';
import { CITY_ART, CITY_SKETCHES, cityArt, cityArtContent, cityInterchanges, cityTemplate, cityTermini, type CityLine, type Pt } from '../src/design/city-art';
import { CITY_IDS, screenCopy, type CityId, type MetroRelation } from '../src/design/copy';
import { tokens } from '../src/design/tokens';
import { CITY_ROWS, type IdentityResult } from '../src/identity';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { renderArt } from '../src/render/poster';
import type { CollectStats, CollectedSources } from '../src/source/github';
import { complexityRow, identityCard } from '../src/ui/card';
import type { Collection } from '../src/ui/collect';
import { artInput, artOptions, initialState, mapConfig, openDialog, shareLink, viewOf, type MapView } from '../src/ui/state';
import { loadFixture } from './fixtures';

const { ko, en } = screenCopy;

// ---- the row: four cities nearest the repository's G around its own map ----

describe('DF4 complexity row: the four cities nearest the G, simpler left, more complex right', () => {
  const g = (id: CityId) => CITY_ROWS.find((r) => r.id === id)!.g;
  const cases: [string, number, CityId[], CityId[]][] = [
    ['middle (between Moscow and Barcelona)', 34, ['mexico-city', 'moscow'], ['barcelona', 'chicago']],
    ['near Hong Kong (one city simpler)', 20, ['hong-kong'], ['osaka', 'beijing', 'mexico-city']],
    ['below Hong Kong', 10, [], ['hong-kong', 'osaka', 'beijing', 'mexico-city']],
    ['near New York (one city more complex)', 80, ['tokyo', 'seoul', 'paris'], ['new-york']],
    ['above New York', 150, ['tokyo', 'seoul', 'paris', 'new-york'], []],
    ['at Osaka exactly (an equal G counts as simpler)', g('osaka'), ['hong-kong', 'osaka'], ['beijing', 'mexico-city']],
    ['G 0', 0, [], ['hong-kong', 'osaka', 'beijing', 'mexico-city']],
    ['G not a number', Number.NaN, [], ['hong-kong', 'osaka', 'beijing', 'mexico-city']],
  ];
  for (const [name, value, simpler, more] of cases)
    it(name, () => {
      expect(complexityRow(value)).toEqual({ simpler, more });
    });

  it('always gives four distinct cities in ascending G, every one on its side of the repository', () => {
    for (let x = 1; x < 200; x *= 1.07) {
      const row = complexityRow(x);
      const ids = [...row.simpler, ...row.more];
      expect(new Set(ids).size, String(x)).toBe(4);
      const gs = ids.map(g);
      expect([...gs].sort((a, b) => a - b), String(x)).toEqual(gs);
      for (const id of row.simpler) expect(g(id), `${x} ${id}`).toBeLessThanOrEqual(x);
      for (const id of row.more) expect(g(id), `${x} ${id}`).toBeGreaterThan(x);
    }
  });
});

// ---- the heading and the G line, both screen languages ----

describe('DF4 complexity heading, DF22 complexity card (Korean and English)', () => {
  const idWith = (gValue: number, nearest: CityId, relation: MetroRelation) =>
    ({
      archetype: { primary: null, secondary: null, distances: {} },
      combined: 'Unclassified',
      nearest: 'Grid City',
      second: 'Hub City',
      similarity: 30,
      weak: false,
      degree: 'somewhat',
      urban: 'Single City',
      scale: 'Town',
      // DF40: the card counts the stations and lines G was counted on.
      complexity: { g: gValue, parts: { S: 80, L: 12 }, nearest, relation, position: 0 },
    }) as unknown as IdentityResult;
  const item = (id: IdentityResult, c = ko) => identityCard(id, c, 'owner/name')[4];
  /** Diff DF22: the G and its sign line moved to the complexity card, the fourth of the grid. */
  const score = (id: IdentityResult, c = ko) => identityCard(id, c, 'owner/name')[3];

  it('writes 「이 저장소는 "도시"만큼 복잡해요」 in Korean (DF38), and 「복잡도」 with the G, its counts (DF40) and the sign line on the card before it', () => {
    expect(item(idWith(25.4, 'osaka', 'like'))).toEqual({ slot: 'comparison', name: '복잡도', value: '이 저장소는 "오사카"만큼 복잡해요', glosses: [] });
    expect(item(idWith(7.676, 'hong-kong', 'simpler'))).toEqual({ slot: 'comparison', name: '복잡도', value: '이 저장소는 홍콩보다 단순해요', glosses: [] });
    expect(item(idWith(123.5, 'new-york', 'more'))).toEqual({ slot: 'comparison', name: '복잡도', value: '이 저장소는 뉴욕보다 복잡해요', glosses: [] });
    // Osaka's G is 25.35: within 5% the sign is `=`, below it `≤`, above it `≥` (diff DF5).
    expect(score(idWith(25.4, 'osaka', 'like'))).toEqual({ slot: 'complexity', name: '복잡도', value: '25: 역 80개, 노선 12개', glosses: ['= 오사카'] });
    expect(score(idWith(22, 'osaka', 'like'))).toEqual({ slot: 'complexity', name: '복잡도', value: '22: 역 80개, 노선 12개', glosses: ['≤ 오사카'] });
    expect(score(idWith(27, 'osaka', 'like'))).toEqual({ slot: 'complexity', name: '복잡도', value: '27: 역 80개, 노선 12개', glosses: ['≥ 오사카'] });
    expect(score(idWith(7.676, 'hong-kong', 'simpler'))).toEqual({ slot: 'complexity', name: '복잡도', value: '8: 역 80개, 노선 12개', glosses: ['< 홍콩'] });
    expect(score(idWith(123.5, 'new-york', 'more'))).toEqual({ slot: 'complexity', name: '복잡도', value: '124: 역 80개, 노선 12개', glosses: ['> 뉴욕'] });
  });

  it('writes the same in English', () => {
    expect(item(idWith(25.4, 'osaka', 'like'), en)).toEqual({ slot: 'comparison', name: 'Complexity', value: 'This repository is as complex as the Osaka Metro', glosses: [] });
    expect(item(idWith(7.676, 'hong-kong', 'simpler'), en).value).toBe('This repository is simpler than the Hong Kong MTR');
    expect(item(idWith(123.5, 'new-york', 'more'), en).value).toBe('This repository is more complex than the New York City Subway');
    expect(score(idWith(25.4, 'osaka', 'like'), en)).toEqual({ slot: 'complexity', name: 'Complexity', value: '25: 80 stations, 12 lines', glosses: ['= Osaka Metro'] });
    expect(score(idWith(1234.4, 'new-york', 'more'), en)).toEqual({ slot: 'complexity', name: 'Complexity', value: '1,234: 80 stations, 12 lines', glosses: ['> New York City Subway'] });
  });

  it('names every city under its drawing and gives the mark under the map a spoken name', () => {
    for (const c of [ko, en]) {
      expect(Object.keys(c.identity.cities).sort()).toEqual([...CITY_IDS].sort());
      expect(new Set(Object.values(c.identity.cities)).size).toBe(15);
      expect(c.identity.hereMark).toBe('▲');
    }
    expect([ko.identity.cities.seoul, ko.identity.cities['mexico-city'], en.identity.cities['mexico-city'], ko.identity.here, en.identity.here]).toEqual(['서울', '멕시코시티', 'Mexico City', '이 저장소', 'This repository']);
    expect(ko.identity.metroSource).toBe(
      '비교 자료: Gallotti, Porter & Barthelemy (2016), Science Advances 2:e1500445, Table S1, CC BY-NC 4.0. 논문이 밝힌 자료 시점은 2009년이라 지금 노선망과 다를 수 있어요.',
    );
    expect(en.identity.metroSource).toBe(
      "Comparison data: Gallotti, Porter & Barthelemy (2016), Science Advances 2:e1500445, Table S1, CC BY-NC 4.0. The paper dates the data to 2009, so today's networks may differ.",
    );
  });
});

// ---- the 15 drawings ----

/** Tags only, every one closed, one `<svg>` root: enough to know a browser parses the string as the SVG it reads. */
function wellFormed(svg: string): boolean {
  const stack: string[] = [];
  let pos = 0;
  for (const m of svg.matchAll(/<(\/?)([a-z]+)((?:\s+[a-zA-Z:-]+="[^"<>]*")*)\s*(\/?)>/g)) {
    if (m.index !== pos) return false;
    pos = m.index + m[0].length;
    const [, close, tag, , self] = m;
    if (stack.length === 0 && (close || tag !== 'svg' || m.index !== 0)) return false;
    if (close) {
      if (stack.pop() !== tag) return false;
    } else if (!self) stack.push(tag);
  }
  return pos === svg.length && stack.length === 0;
}

const colours = (svg: string) => [...svg.matchAll(/\b(?:fill|stroke)="([^"]*)"/g)].map((m) => m[1]).filter((v) => v !== 'none');
const segmentsOf = (l: CityLine): [Pt, Pt][] => {
  const segs: [Pt, Pt][] = l.pts.slice(1).map((p, i) => [l.pts[i], p]);
  if (l.loop) segs.push([l.pts[l.pts.length - 1], l.pts[0]]);
  return segs;
};
const onSegment = (p: Pt, [a, b]: [Pt, Pt]) => {
  const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const within = Math.min(a[0], b[0]) - 0.01 <= p[0] && p[0] <= Math.max(a[0], b[0]) + 0.01 && Math.min(a[1], b[1]) - 0.01 <= p[1] && p[1] <= Math.max(a[1], b[1]) + 0.01;
  return within && Math.abs(cross) / len < 0.01;
};

describe('DF4 city drawings: one per comparison city, our map style, theme colours only', () => {
  const themes = {
    paper: new Set([...Object.values(tokens.palette.map.paper), ...tokens.palette.lines]),
    night: new Set([...Object.values(tokens.palette.map.night), ...tokens.palette.nightLines]),
  } as const;

  it('draws all 15 city ids, each different', () => {
    expect(Object.keys(CITY_SKETCHES).sort()).toEqual([...CITY_IDS].sort());
    expect(new Set(CITY_IDS.map((id) => cityTemplate(id))).size).toBe(15);
  });

  for (const id of CITY_IDS) {
    it(`${id}: parses as one 132 x 72 SVG with no text, in the paper and the night theme's colours only`, () => {
      for (const theme of ['paper', 'night'] as const) {
        const svg = cityArt(id, theme);
        expect(wellFormed(svg), `${id} ${theme}`).toBe(true);
        expect(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${CITY_ART.width}" height="${CITY_ART.height}" viewBox="0 0 132 72"`)).toBe(true);
        expect(svg).not.toMatch(/<text|[{}]/);
        const used = colours(svg);
        expect(used.length).toBeGreaterThan(5);
        for (const c of used) expect(themes[theme].has(c), `${id} ${theme} ${c}`).toBe(true);
        expect(svg).toContain(`fill="${tokens.palette.map[theme].bg}"`);
      }
    });

    it(`${id}: runs every line at 0, 45 or 90 degrees inside the drawing, rings each meeting of two lines`, () => {
      const s = CITY_SKETCHES[id];
      expect(s.lines.length).toBeGreaterThanOrEqual(5);
      for (const l of s.lines) {
        for (const [a, b] of segmentsOf(l)) {
          const dx = Math.abs(b[0] - a[0]);
          const dy = Math.abs(b[1] - a[1]);
          expect(dx === 0 || dy === 0 || dx === dy, `${id} ${l.ink} ${a} ${b}`).toBe(true);
          expect(dx + dy).toBeGreaterThan(0);
        }
        for (const [x, y] of l.pts) expect(x >= 4 && x <= CITY_ART.width - 4 && y >= 4 && y <= CITY_ART.height - 4, `${id} ${l.ink} ${x},${y}`).toBe(true);
      }
      const inter = cityInterchanges(s);
      expect(inter.length).toBeGreaterThan(0);
      for (const p of inter) expect(s.lines.filter((l) => segmentsOf(l).some((seg) => onSegment(p, seg))).length, `${id} ${p}`).toBeGreaterThanOrEqual(2);
      const svg = cityTemplate(id);
      expect(svg.split('<circle ').length - 1).toBe(inter.length + cityTermini(s, inter).length);
    });
  }
});

// ---- the poster's Complexity cell ----

describe('DF4 poster Complexity cell: the nearest city drawing in the picture slot, no strip', () => {
  const engine = createEngine();
  const PAGE = { origin: 'https://example.github.io', pathname: '/metrository/' };
  const viewFor = (raw: RawGraph): MapView => {
    const collection: Collection = { raw, stats: {} as CollectStats, repo: { defaultBranch: raw.meta.ref, isPrivate: false }, sources: {} as CollectedSources };
    return viewOf(collection, drawMap(engine, raw, mapConfig()));
  };
  const poster = (view: MapView, theme: 'paper' | 'night') => {
    const dialog = openDialog({ ...initialState('ko'), screen: 'map', view }).dialog!;
    return renderArt(artInput(view), artOptions({ ...dialog, theme, lastCommit: { date: '2026-12-19T08:12:00Z' } }, shareLink(view, PAGE)));
  };
  const cell = (svg: string) => {
    const from = svg.indexOf('<g class="cell" data-slot="complexity">');
    return svg.slice(from, svg.indexOf('</g>\n</g>', from));
  };

  for (const repo of ['vitejs/vite', 'sindresorhus/ky']) {
    const view = viewFor(loadFixture(repo));
    const nearest = view.identity.complexity.nearest;
    for (const theme of ['paper', 'night'] as const) {
      it(`${repo} ${theme}: holds ${nearest}'s drawing once, left of the text and inside the cell`, () => {
        const block = cell(poster(view, theme));
        // DF42 (over DF36): the comparison row's day drawing, the same in both map themes.
        expect(block).toContain(cityArtContent(nearest, 'paper'));
        if (theme === 'night') expect(block).not.toContain(cityArtContent(nearest, 'night'));
        expect(block).not.toContain('<svg');
        expect(block.split('data-city="').length - 1).toBe(1);
        expect(block).not.toMatch(/strip-card|strip-mark/);
        const [, x, y, k] = /<g class="city" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)" data-city="[\w-]+">/.exec(block)!.map(Number);
        const [, cx, cy, cw, ch] = /<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(block)!.map(Number);
        const right = x + CITY_ART.width * k;
        expect(x).toBeGreaterThan(cx);
        expect(y).toBeGreaterThan(cy);
        expect(right).toBeLessThan(cx + cw);
        expect(y + CITY_ART.height * k).toBeLessThan(cy + ch);
        const textX = [...block.matchAll(/<text class="\w+" x="([-\d.]+)"/g)].map((m) => Number(m[1]));
        expect(textX.length).toBeGreaterThan(1);
        for (const t of textX) expect(t).toBeGreaterThan(right);
      });
    }
  }
});
