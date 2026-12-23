// S20: the comparison score G, the 15 comparison metros, the nearest city and relation, the strip position.
// PRD R17, R18, R19, AC3-2 (S20 part); SYSTEM §1 CityRow, ComplexityResult, §4-10; RISKS K3, K4, E1; OPEN YT-18; diff DF30.
import { describe, expect, it } from 'vitest';
import { presetById } from '../src/design/presets';
import {
  CITY_ROWS,
  CITY_SOURCES,
  cityG,
  cityRelation,
  complexityOf,
  complexitySign,
  complexityParts,
  gScore,
  nearestCity,
  SAME_G,
  repositoryComplexity,
  stripPosition,
  uncappedConfig,
  type CountedNetwork,
} from '../src/identity';
import { withConfig } from '../src/ir/config';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { generate } from '../src/pipeline/generate';
import { applyPreset } from '../src/pipeline/preset';
import { loadFixture } from './fixtures';

/** The formula written out again, apart from the code under test (PRD R17). */
const formula = (S: number, L: number, K: number, C: number) => (S * L * (1 + K) * (1 + C)) ** 0.25;
const three = (x: number) => x.toFixed(3);

const net = (lines: string[][], transfers: [string, string][] = []): CountedNetwork => ({
  stations: [...new Set(lines.flat())].map((id) => ({ id })),
  lines: lines.map((stations, i) => ({ id: `L${i}`, stations })),
  transfers: transfers.map(([a, b]) => ({ a, b })),
});
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** r row lines and c column lines over an r × c grid of stations; each row meets each column once. */
const grid = (r: number, c: number, tail = 0) => {
  const at = (i: number, j: number) => `${i}:${j}`;
  const rows = range(r).map((i) => range(c).map((j) => at(i, j)));
  rows[0].push(...range(tail).map((t) => `tail${t}`));
  return net([...rows, ...range(c).map((j) => range(r).map((i) => at(i, j)))]);
};

/** The YT-17 targets of the strip of imaginary maps; S22 measures the real cards. */
const STRIP = [5, 10, 20, 40, 80];

/** RISKS K3: Table S1 Nodes, Edges, N, K_tot and G to one decimal, in the order of the RISKS list. */
const TABLE_S1 = [
  ['new-york', 433, 497, 22, 161, 100.5],
  ['paris', 299, 355, 16, 78, 68.4],
  ['seoul', 420, 466, 12, 35, 54.3],
  ['tokyo', 217, 262, 13, 56, 52.4],
  ['london', 266, 308, 11, 48, 50.1],
  ['berlin', 170, 282, 10, 29, 49.1],
  ['madrid', 209, 240, 12, 38, 42.4],
  ['shanghai', 239, 264, 11, 35, 40.0],
  ['chicago', 167, 222, 8, 25, 37.5],
  ['barcelona', 139, 165, 11, 37, 35.7],
  ['moscow', 134, 156, 11, 35, 33.6],
  ['mexico-city', 147, 164, 11, 31, 31.5],
  ['beijing', 163, 176, 13, 21, 28.9],
  ['osaka', 108, 123, 9, 24, 25.4],
  ['hong-kong', 84, 87, 10, 12, 15.3],
] as const;

describe('the 15 comparison metros (R18, SYSTEM §1 CityRow, RISKS K3)', () => {
  it('holds Table S1 Nodes, Edges, N and K_tot of the 15 cities, under the keys M9 names them by', () => {
    expect(CITY_ROWS.map((r) => [r.id, r.stations, r.edges, r.lines, r.ktot])).toEqual(TABLE_S1.map((t) => t.slice(0, 5)));
  });

  it('gives every city a source and a data year: Gallotti et al. (2016) Table S1, data of 2009', () => {
    expect(CITY_ROWS).toHaveLength(15);
    for (const r of CITY_ROWS) {
      const source = CITY_SOURCES[r.source];
      expect(source, r.id).toBeDefined();
      expect(r.dataYear, r.id).toBe(2009);
      expect(source.dataYear).toBe(r.dataYear);
    }
    expect(CITY_SOURCES['gallotti-2016']).toMatchObject({
      authors: 'Gallotti, Porter & Barthelemy',
      year: 2016,
      venue: 'Science Advances 2:e1500445',
      table: 'Table S1',
      license: 'CC BY-NC 4.0',
    });
  });

  it('counts each city G with the repository formula, one component so C = edges − stations + 1', () => {
    for (const [id, S, E, L, K, g1] of TABLE_S1) {
      const r = CITY_ROWS.find((c) => c.id === id)!;
      expect(three(r.g), id).toBe(three(formula(S, L, K, E - S + 1)));
      expect(r.g.toFixed(1), id).toBe(g1.toFixed(1));
    }
  });

  it('has 15 different G, Hong Kong the simplest and New York the most complex', () => {
    expect(new Set(CITY_ROWS.map((r) => r.g.toFixed(1))).size).toBe(15);
    const sorted = [...CITY_ROWS].sort((a, b) => a.g - b.g);
    expect([sorted[0].id, sorted[14].id]).toEqual(['hong-kong', 'new-york']);
  });

  it('is frozen: no screen can change a city', () => {
    expect(Object.isFrozen(CITY_ROWS)).toBe(true);
    expect(CITY_ROWS.every((r) => Object.isFrozen(r))).toBe(true);
  });
});

describe('S, L, K, E, P, C of a network (SYSTEM §4-10, RISKS K4)', () => {
  it('counts a ring and a crossing as the RISKS E1 falsifiers do', () => {
    const ring = complexityParts(net([['a', 'b', 'c', 'd', 'a']]));
    expect(ring).toEqual({ S: 4, L: 1, K: 0, E: 4, P: 1, C: 1 });
    expect(gScore(ring).toFixed(4)).toBe('1.6818');
    const cross = complexityParts(net([['a', 'x', 'b'], ['c', 'x', 'd']]));
    expect(cross).toEqual({ S: 5, L: 2, K: 1, E: 4, P: 1, C: 0 });
    expect(gScore(cross).toFixed(4)).toBe('2.1147');
  });

  it('counts a pair of neighbours once however many lines run between them, and never a station next to itself', () => {
    expect(complexityParts(net([['a', 'b', 'c'], ['a', 'b', 'd']]))).toEqual({ S: 4, L: 2, K: 1, E: 3, P: 1, C: 0 });
    expect(complexityParts(net([['a', 'a', 'b']]))).toEqual({ S: 2, L: 1, K: 0, E: 1, P: 1, C: 0 });
  });

  it('counts two lines joined by a transfer link as one pair in K, and keeps them two components in P', () => {
    const lines = [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3']];
    expect(complexityParts(net(lines))).toEqual({ S: 6, L: 2, K: 0, E: 4, P: 2, C: 0 });
    const linked = complexityParts(net(lines, [['a2', 'b2']]));
    expect(linked).toEqual({ S: 6, L: 2, K: 1, E: 4, P: 2, C: 0 });
    expect(three(gScore(linked))).toBe(three(formula(6, 2, 1, 0)));
  });

  it('counts a line pair once when it shares a station and has a transfer link too', () => {
    const n = net([['a', 'x', 'b'], ['c', 'x', 'd']], [['a', 'c'], ['b', 'd']]);
    expect(complexityParts(n).K).toBe(1);
  });

  it('leaves intercity rail out of K: only a shared station or a transfer link joins two lines', () => {
    const withRail = { ...net([['a1', 'a2'], ['b1', 'b2']]), intercity: [{ a: 'a2', b: 'b1' }] };
    expect(complexityParts(withRail).K).toBe(0);
  });

  it('keeps G finite on a map of five lines that never meet (RISKS E1 express: P 5, C 0)', () => {
    const lengths = [5, 5, 5, 4, 4];
    const parts = complexityParts(net(lengths.map((n, l) => range(n).map((i) => `${l}-${i}`))));
    expect(parts).toEqual({ S: 23, L: 5, K: 0, E: 18, P: 5, C: 0 });
    const g = gScore(parts);
    expect(Number.isFinite(g)).toBe(true);
    expect(three(g)).toBe(three(formula(23, 5, 0, 0)));
  });

  it('counts a station on no line as a station and a component of its own', () => {
    const n: CountedNetwork = { ...net([['a', 'b']]), stations: [{ id: 'a' }, { id: 'b' }, { id: 'lone' }] };
    expect(complexityParts(n)).toEqual({ S: 3, L: 1, K: 0, E: 1, P: 2, C: 0 });
  });

  it('scores an empty network 0', () => {
    const parts = complexityParts({ stations: [], lines: [], transfers: [] });
    expect(parts).toEqual({ S: 0, L: 0, K: 0, E: 0, P: 0, C: 0 });
    expect(gScore(parts)).toBe(0);
  });

  it('never lets C go negative and gives the same parts in any order, over 300 random networks', () => {
    let seed = 20;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    for (let t = 0; t < 300; t++) {
      const ids = range(2 + Math.floor(rand() * 30)).map((i) => `s${i}`);
      const lines = range(1 + Math.floor(rand() * 6)).map(() => range(1 + Math.floor(rand() * 8)).map(() => pick(ids)));
      const transfers = range(Math.floor(rand() * 4)).map(() => [pick(ids), pick(ids)] as [string, string]);
      const n: CountedNetwork = { ...net(lines, transfers), stations: ids.map((id) => ({ id })) };
      const parts = complexityParts(n);
      expect(parts.C).toBeGreaterThanOrEqual(0);
      expect(parts.C).toBe(parts.E - parts.S + parts.P);
      expect(Number.isFinite(gScore(parts))).toBe(true);
      const shuffled: CountedNetwork = {
        stations: [...n.stations].reverse(),
        lines: [...n.lines].reverse().map((l) => ({ ...l, stations: [...l.stations].reverse() })),
        transfers: [...n.transfers].reverse().map((x) => ({ a: x.b, b: x.a })),
      };
      expect(complexityParts(shuffled)).toEqual(parts);
    }
  });
});

describe('three graphs of known G against the cities (AC3-2)', () => {
  // A crossing, a 5 × 5 grid with an 11-station tail, a 14 × 14 grid; the parts are counted by hand.
  const cases = [
    { name: 'below the simplest city', n: net([['a', 'x', 'b'], ['c', 'x', 'd']]), parts: { S: 5, L: 2, K: 1, E: 4, P: 1, C: 0 }, nearest: 'hong-kong', relation: 'simpler' },
    { name: 'between two cities', n: grid(5, 5, 11), parts: { S: 36, L: 10, K: 25, E: 51, P: 1, C: 16 }, nearest: 'osaka', relation: 'like' },
    { name: 'above the most complex city', n: grid(14, 14), parts: { S: 196, L: 28, K: 196, E: 364, P: 1, C: 169 }, nearest: 'new-york', relation: 'more' },
  ] as const;

  for (const c of cases) {
    it(`${c.name}: G to three decimals, the nearest city and the relation`, () => {
      const r = complexityOf(c.n, STRIP);
      expect(r.parts).toEqual(c.parts);
      const { S, L, K, C } = c.parts;
      expect(three(r.g)).toBe(three(formula(S, L, K, C)));
      expect([r.nearest, r.relation]).toEqual([c.nearest, c.relation]);
    });
  }

  it('picks the nearest city on a log scale, not by plain difference', () => {
    // G 19.972 is 4.69 above Hong Kong (15.29) and 5.38 below Osaka (25.35), but nearer Osaka in log terms.
    const g = complexityOf(grid(5, 5, 11), STRIP).g;
    const hk = CITY_ROWS.find((r) => r.id === 'hong-kong')!.g;
    const osaka = CITY_ROWS.find((r) => r.id === 'osaka')!.g;
    expect(g - hk).toBeLessThan(osaka - g);
    expect(Math.log(osaka / g)).toBeLessThan(Math.log(g / hk));
    expect(nearestCity(g).id).toBe('osaka');
  });
});

describe('relation and nearest city at the edges of the table (R19)', () => {
  const hk = CITY_ROWS.find((r) => r.id === 'hong-kong')!.g;
  const ny = CITY_ROWS.find((r) => r.id === 'new-york')!.g;

  it('is like at the simplest and the most complex city, simpler just below, more just above', () => {
    expect([cityRelation(hk), cityRelation(ny)]).toEqual(['like', 'like']);
    expect([cityRelation(hk - 1e-9), cityRelation(ny + 1e-9)]).toEqual(['simpler', 'more']);
    expect([nearestCity(hk - 1).id, nearestCity(ny + 1).id]).toEqual(['hong-kong', 'new-york']);
  });

  it('puts a network with no station below the simplest city', () => {
    expect([cityRelation(0), nearestCity(0).id]).toEqual(['simpler', 'hong-kong']);
    const r = complexityOf({ stations: [], lines: [], transfers: [] }, STRIP);
    expect([r.g, r.nearest, r.relation, r.position]).toEqual([0, 'hong-kong', 'simpler', 0]);
  });

  it('gives each city itself as the nearest, and breaks an exact log tie toward the simpler city', () => {
    for (const r of CITY_ROWS) expect(nearestCity(r.g).id).toBe(r.id);
    const tie = Math.sqrt(hk * CITY_ROWS.find((r) => r.id === 'osaka')!.g);
    expect(nearestCity(tie).id).toBe('hong-kong');
  });
});

describe('the poster Complexity sign (diff DF5)', () => {
  const sign = (g: number) => complexitySign(g, cityG(nearestCity(g).id), cityRelation(g));
  const seoul = cityG('seoul');
  const hk = cityG('hong-kong');
  const ny = cityG('new-york');

  it('reads G from the table and keeps the margin at 5%', () => {
    expect(SAME_G).toBe(0.05);
    for (const r of CITY_ROWS) expect(cityG(r.id)).toBe(r.g);
    expect(() => cityG('atlantis' as never)).toThrow(RangeError);
  });

  it('is = at a city and at exactly 5% either side, ≤ and ≥ just past 5%', () => {
    for (const r of CITY_ROWS) expect(complexitySign(r.g, r.g, 'like'), r.id).toBe('=');
    expect(complexitySign(seoul * 0.95, seoul, 'like')).toBe('=');
    expect(complexitySign(seoul * 1.05, seoul, 'like')).toBe('=');
    expect(complexitySign(seoul * 0.9499, seoul, 'like')).toBe('≤');
    expect(complexitySign(seoul * 1.0501, seoul, 'like')).toBe('≥');
  });

  it('at both ends of the table: = at Hong Kong and New York, < below Hong Kong and > above New York even within 5%', () => {
    expect([sign(hk), sign(ny)]).toEqual(['=', '=']);
    expect([sign(hk * 1.03), sign(ny * 0.97)]).toEqual(['=', '=']);
    expect([sign(hk * 0.99), sign(0), sign(ny * 1.01), sign(ny * 10)]).toEqual(['<', '<', '>', '>']);
    expect([nearestCity(hk * 0.99).id, nearestCity(ny * 1.01).id]).toEqual(['hong-kong', 'new-york']);
  });

  it('inside the table: a G between two cities and more than 5% off the nearer one gets ≤ or ≥ toward it', () => {
    const rows = [...CITY_ROWS].sort((a, b) => a.g - b.g);
    let seen = 0;
    for (let i = 1; i < rows.length; i++) {
      const mid = Math.sqrt(rows[i - 1].g * rows[i].g);
      const near = cityG(nearestCity(mid).id);
      if (Math.abs(mid - near) <= SAME_G * near) continue;
      seen++;
      expect(sign(mid)).toBe(mid < near ? '≤' : '≥');
    }
    expect(seen).toBeGreaterThan(3);
  });
});

describe('place on the strip of imaginary maps (SYSTEM §4-10, OPEN YT-17)', () => {
  it('runs 0 to 1 on a log scale from the first card to the last', () => {
    expect(stripPosition(5, STRIP)).toBe(0);
    expect(stripPosition(80, STRIP)).toBe(1);
    expect(stripPosition(20, STRIP)).toBeCloseTo(0.5, 12);
    expect(stripPosition(10, STRIP)).toBeCloseTo(0.25, 12);
  });

  it('clips below the first card and above the last, and puts 0 at the start', () => {
    expect([stripPosition(1, STRIP), stripPosition(500, STRIP), stripPosition(0, STRIP)]).toEqual([0, 1, 0]);
  });

  it('refuses a strip that does not rise from a positive first card', () => {
    for (const bad of [[], [5], [80, 5], [0, 80], [5, 5], [Number.NaN, 80], [5, Number.POSITIVE_INFINITY]]) {
      expect(() => stripPosition(10, bad), JSON.stringify(bad)).toThrow(RangeError);
    }
  });
});

describe('G of a repository counts the uncapped network, before compression and settings (RISKS K4, diff DF30)', () => {
  // Measured on the fixtures with K counting transfer links too (SYSTEM §4-10); RISKS E1 counted shared stations only.
  // diff DF30: the four drawing budgets are lifted. ky and express sit below them and keep their G; vite was clipped to
  // 80 stations (24.448, Osaka) and hono to 80 stations and 12 lines (29.110, Beijing).
  const UNCAPPED = {
    'sindresorhus/ky': { g: '7.676', nearest: 'hong-kong', relation: 'simpler' },
    'honojs/hono': { g: '49.578', nearest: 'berlin', relation: 'like' },
    'vitejs/vite': { g: '28.120', nearest: 'beijing', relation: 'like' },
    'expressjs/express': { g: '3.275', nearest: 'hong-kong', relation: 'simpler' },
  } as const;
  /** The rule written out again, apart from the code under test: the engine defaults with the drawing budgets lifted. */
  const LIFTED = withConfig({
    clustering: { maxLines: Number.POSITIVE_INFINITY, maxCities: Number.POSITIVE_INFINITY },
    selection: { maxStations: Number.POSITIVE_INFINITY, maxTransferPairs: Number.POSITIVE_INFINITY },
  });

  for (const [repo, want] of Object.entries(UNCAPPED)) {
    it(`${repo}: G, nearest city and relation of the network without drawing budgets`, () => {
      const raw = loadFixture(repo);
      const r = repositoryComplexity(createEngine(), raw, STRIP);
      expect({ g: three(r.g), nearest: r.nearest, relation: r.relation }).toEqual(want);
      expect(r.parts).toEqual(complexityParts(createEngine().plan(raw, LIFTED).network));
    });
  }

  it('lifts only the four drawing budgets; the structural rules and the default excludes stay', () => {
    const cfg = uncappedConfig();
    const def = withConfig({});
    expect(cfg).toEqual(LIFTED);
    expect([cfg.clustering.maxLines, cfg.clustering.maxCities, cfg.selection.maxStations, cfg.selection.maxTransferPairs]).toEqual(Array(4).fill(Number.POSITIVE_INFINITY));
    expect(cfg.clustering.minLineFiles).toBe(def.clustering.minLineFiles);
    expect(cfg.selection.minStationsPerLine).toBe(def.selection.minStationsPerLine);
    expect(cfg.network).toEqual(def.network);
    expect(cfg.preprocess).toEqual(def.preprocess);
    expect([cfg.selection.pinned, cfg.selection.excluded]).toEqual([[], []]);
  });

  it('vite and hono: every eligible file is a station, and hono keeps more lines than a drawn map may hold', () => {
    for (const repo of ['vitejs/vite', 'honojs/hono']) {
      const raw = loadFixture(repo);
      const plan = createEngine().plan(raw, uncappedConfig());
      const r = repositoryComplexity(createEngine(), raw, STRIP);
      expect(r.parts.S, repo).toBe(plan.clean.files.length);
      expect(r.parts.S, repo).toBeGreaterThan(withConfig({}).selection.maxStations);
    }
    const hono = repositoryComplexity(createEngine(), loadFixture('honojs/hono'), STRIP);
    expect(hono.parts.L).toBeGreaterThan(withConfig({}).clustering.maxLines);
  });

  it('hono: the drawn map is compressed and scores lower, the repository G stays on the uncapped network', () => {
    const raw = loadFixture('honojs/hono');
    const engine = createEngine();
    const drawn = drawMap(engine, raw, applyPreset(withConfig({}), presetById('detailed')));
    expect(drawn.compression.applied).toBe(true);
    const drawnG = gScore(complexityParts(drawn.result.network));
    const r = repositoryComplexity(engine, raw, STRIP);
    expect(drawnG).toBeLessThan(r.g - 1);
    expect(three(r.g)).toBe(UNCAPPED['honojs/hono'].g);
  });

  it('gives the same G and sentence whatever preset, line or station count and tree checks drew the map before', () => {
    const raw = loadFixture('vitejs/vite');
    const fresh = repositoryComplexity(createEngine(), raw, STRIP);
    const engine = createEngine();
    for (const id of ['simple', 'normal', 'detailed'] as const) {
      drawMap(engine, raw, applyPreset(withConfig({}), presetById(id)));
      expect(repositoryComplexity(engine, raw, STRIP)).toEqual(fresh);
    }
    drawMap(engine, raw, withConfig({ clustering: { maxLines: 5 }, selection: { maxStations: 30 }, compression: { auto: false } }));
    expect(repositoryComplexity(engine, raw, STRIP)).toEqual(fresh);
    const someFile = generate(raw, withConfig({})).clean.files[0].id;
    drawMap(engine, raw, withConfig({}), { include: [], exclude: [someFile] });
    expect(repositoryComplexity(engine, raw, STRIP)).toEqual(fresh);
  });
});
