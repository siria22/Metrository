// S13: nearest type, similarity (formula A), weak match, Metropolitan Area thresholds, and the poster Type cell.
// SYSTEM §1 IdentityResult, §4-5; PRD R17, R36, AC4-1; OPEN YT-4, W2 (v1-metro-poc MC2); RISKS K6, E4.
import { describe, expect, it } from 'vitest';
import { imageCopy } from '../src/design/copy';
import { identityResult } from '../src/identity';
import {
  ARCHETYPES,
  classifyArchetype,
  DEFAULT_METROPOLITAN,
  nearestMatch,
  similarityOf,
  urbanStructure,
  WEAK_SIMILARITY,
  type Prototype,
} from '../src/identity/archetypes';
import { rawFingerprint } from '../src/identity/calibrate';
import { PROTOTYPES, UNCLASSIFIED_DISTANCE } from '../src/identity/prototypes';
import { DEFAULT_CONFIG, withConfig } from '../src/ir/config';
import { generate, type MetroResult } from '../src/pipeline/generate';
import { complexityReport, representationMetrics } from '../src/pipeline/metrics';
import { renderArt, type ArtOptions } from '../src/render/poster';
import { loadFixture } from './fixtures';

const settings = { prototypes: PROTOTYPES, weights: {}, secondaryRatio: 1.2, unclassifiedDistance: UNCLASSIFIED_DISTANCE };

/** RISKS §4 E4 table: nearest and second type, and formula A similarity rounded to a whole percent. */
const E4 = {
  'sindresorhus/ky': { nearest: 'Modular Metropolis', second: 'Loop Network', similarity: 17 },
  'honojs/hono': { nearest: 'Grid City', second: 'Modular Metropolis', similarity: 43 },
  'expressjs/express': { nearest: 'Branching City', second: 'Linear Town', similarity: 63 },
  'vitejs/vite': { nearest: 'Modular Metropolis', second: 'Loop Network', similarity: 8 },
} as const;
type Repo = keyof typeof E4;
const REPOS = Object.keys(E4) as Repo[];
const RESULTS = new Map<Repo, MetroResult>(REPOS.map((r) => [r, generate(loadFixture(r), withConfig({}))]));

const ART: ArtOptions = { theme: 'paper', aspect: 'auto', poster: true, shareLink: 'https://example.github.io/metrository/?repo=a/b', lastCommit: { date: '2026-12-19' } };
const posterOf = (res: MetroResult) => {
  const identity = identityResult(res);
  return renderArt({ layout: res.layout, report: res.reduced.report, identity, ncs: identity.ncs }, ART);
};
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Text elements that carry a class (slot, value, note), so the 0 and 100 ticks of the Complexity picture stay out. */
const texts = (svg: string) => [...svg.matchAll(/<text class="[^"]+"[^>]*>([^<]*)<\/text>/g)].map((m) => unescape(m[1]));
/** Text of each Identity cell, in drawing order: Type, City, Scale, Complexity. */
const cells = (svg: string) => [...svg.matchAll(/<g class="cell">([\s\S]*?)\n<\/g>(?=\n<g class="cell">|\n<\/g>)/g)].map((m) => texts(m[1]));

describe('similarity, formula A (SYSTEM §4-5, RISKS K6 option 1)', () => {
  it('is 100 at distance 0, 50 at the unclassified distance, 0 at twice that and beyond, a whole number', () => {
    expect(similarityOf(0, 48.3)).toBe(100);
    expect(similarityOf(48.3, 48.3)).toBe(50);
    expect(similarityOf(96.6, 48.3)).toBe(0);
    expect(similarityOf(250, 48.3)).toBe(0);
    for (const d of [0, 3.3, 17.9, 48.3, 51.1, 80.6, 96.6, 120]) expect(Number.isInteger(similarityOf(d, 48.3))).toBe(true);
  });

  it('gives the RISKS E4 values on the four fixtures (formula B would give 67, 78, 85, 64)', () => {
    for (const repo of REPOS) {
      const id = RESULTS.get(repo)!.identity;
      expect({ repo, nearest: id.nearest, second: id.second, similarity: id.similarity }).toEqual({ repo, ...E4[repo] });
    }
  });
});

describe('nearest type and weak match (PRD R17, OPEN YT-4)', () => {
  it('every result carries the nearest and second type, the distance and the similarity, even when Unclassified', () => {
    for (const repo of REPOS) {
      const id = RESULTS.get(repo)!.identity;
      const [first, second] = id.archetype.distances;
      expect(id.nearest).toBe(first.archetype);
      expect(id.second).toBe(second.archetype);
      expect(id.distance).toBe(first.distance);
      expect(id.similarity).toBe(similarityOf(first.distance, UNCLASSIFIED_DISTANCE));
      expect(id.similarity).toBeGreaterThanOrEqual(0);
      expect(id.similarity).toBeLessThanOrEqual(100);
      expect(id.weak).toBe(id.similarity < WEAK_SIMILARITY);
      if (id.archetype.primary !== null) expect(id.archetype.primary).toBe(id.nearest);
    }
  });

  it('marks a weak match below 30% and not at 30% (whole-percent similarity)', () => {
    expect(WEAK_SIMILARITY).toBe(30);
    expect(DEFAULT_CONFIG.identity.weakSimilarity).toBe(WEAK_SIMILARITY);
    const at = (d: number) => nearestMatch([{ archetype: 'Grid City', distance: d }, { archetype: 'Hub City', distance: d + 10 }], UNCLASSIFIED_DISTANCE, 30);
    expect(at(67.62)).toMatchObject({ similarity: 30, weak: false });
    expect(at(68.2)).toMatchObject({ similarity: 29, weak: true });
    expect(at(0)).toEqual({ nearest: 'Grid City', second: 'Hub City', distance: 0, similarity: 100, weak: false });
  });

  it('ky and vite are weak matches, hono and express are not (RISKS E4)', () => {
    expect(REPOS.filter((r) => RESULTS.get(r)!.identity.weak)).toEqual(['sindresorhus/ky', 'vitejs/vite']);
  });

  it('takes the weak threshold from the config', () => {
    const res = generate(loadFixture('honojs/hono'), withConfig({ identity: { weakSimilarity: 50 } }));
    expect(res.identity.similarity).toBe(43);
    expect(res.identity.weak).toBe(true);
  });

  it('a planted prototype comes first at distance 0 with similarity 100 (SYSTEM M4)', () => {
    const fp = rawFingerprint(loadFixture('sindresorhus/ky'));
    const planted = { ...PROTOTYPES, 'Hub City': fp as Prototype };
    const r = classifyArchetype(fp, { ...settings, prototypes: planted });
    expect(r.primary).toBe('Hub City');
    const m = nearestMatch(r.distances, UNCLASSIFIED_DISTANCE, WEAK_SIMILARITY);
    expect(m).toMatchObject({ nearest: 'Hub City', distance: 0, similarity: 100, weak: false });
    expect(m.second).not.toBe('Hub City');
    expect(r.distances[1].distance).toBeGreaterThan(0);
  });

  it('is the same for the same input', () => {
    for (const repo of REPOS) expect(generate(loadFixture(repo), withConfig({})).identity).toEqual(RESULTS.get(repo)!.identity);
  });
});

describe('IdentityResult carries the complexity score (SYSTEM §1)', () => {
  it('ncs is the drawn network score the Complexity cell shows', () => {
    for (const repo of REPOS) {
      const res = RESULTS.get(repo)!;
      const id = identityResult(res);
      expect(id.ncs).toBe(representationMetrics(res.network).ncs);
      expect(id.ncs).toBe(complexityReport(res).representation.ncs);
      expect(cells(posterOf(res))[3]).toContain(imageCopy.complexityValue(id.ncs));
    }
  });
});

describe('Metropolitan Area thresholds (v1-metro-poc MC2, OPEN W2, PRD R36)', () => {
  const L6 = ['C', 'L2', 'L3', 'L4', 'L5', 'L6'];
  it('keeps the v1 values: 4 lines or more, centre touches 60% of the others, the others at most half the centre', () => {
    expect(DEFAULT_METROPOLITAN).toEqual({ minLines: 4, centreShare: 0.6, peripheryRatio: 0.5 });
    expect(DEFAULT_CONFIG.identity.metropolitan).toEqual(DEFAULT_METROPOLITAN);
  });

  it('centre share: 3 of 5 other lines is Metropolitan, 2 of 5 is not', () => {
    expect(urbanStructure(1, 0, [['C', 'L2'], ['C', 'L3'], ['C', 'L4']], L6)).toBe('Metropolitan Area');
    expect(urbanStructure(1, 0, [['C', 'L2'], ['C', 'L3']], L6)).toBe('Single City');
  });

  it('periphery: the others touching on average half the centre is Metropolitan, more is not', () => {
    const L5 = ['C', 'L2', 'L3', 'L4', 'L5'];
    const spokes: [string, string][] = [['C', 'L2'], ['C', 'L3'], ['C', 'L4'], ['C', 'L5']];
    expect(urbanStructure(1, 0, [...spokes, ['L2', 'L3'], ['L4', 'L5']], L5)).toBe('Metropolitan Area');
    expect(urbanStructure(1, 0, [...spokes, ['L2', 'L3'], ['L4', 'L5'], ['L2', 'L4']], L5)).toBe('Single City');
  });

  it('minimum lines: a hub of 3 lines is a Single City', () => {
    expect(urbanStructure(1, 0, [['C', 'L2'], ['C', 'L3']], ['C', 'L2', 'L3'])).toBe('Single City');
    expect(urbanStructure(1, 0, [['C', 'L2'], ['C', 'L3']], ['C', 'L2', 'L3'], { ...DEFAULT_METROPOLITAN, minLines: 3 })).toBe('Metropolitan Area');
  });

  it('identify reads the thresholds from the config', () => {
    const def = generate(loadFixture('honojs/hono'), withConfig({}));
    const strict = generate(loadFixture('honojs/hono'), withConfig({ identity: { metropolitan: { minLines: def.clustered.lines.length + 1 } } }));
    expect(def.identity.urban).toBe('Metropolitan Area');
    expect(strict.identity.urban).toBe('Single City');
  });
});

describe('poster Type cell (PRD AC4-1, R23; SYSTEM §4-5)', () => {
  const unclassified = REPOS.filter((r) => RESULTS.get(r)!.identity.archetype.primary === null);

  it('the fixtures judged Unclassified are ky, hono and vite (PRD AC4-1)', () => {
    expect(unclassified).toEqual(['sindresorhus/ky', 'honojs/hono', 'vitejs/vite']);
  });

  for (const repo of ['sindresorhus/ky', 'honojs/hono', 'vitejs/vite'] as Repo[]) {
    it(`${repo}: four cells with values, and the Type cell says Unclassified with the nearest type and a 0-100% similarity`, () => {
      const res = RESULTS.get(repo)!;
      const id = identityResult(res);
      const c = cells(posterOf(res));
      expect(c).toHaveLength(4);
      const slots = [imageCopy.slots.type, imageCopy.slots.urban, imageCopy.slots.scale, imageCopy.slots.complexity];
      c.forEach((cell, i) => {
        expect(cell[0]).toBe(slots[i]);
        expect(cell[1]?.trim().length ?? 0).toBeGreaterThan(0);
        expect(cell[1]).not.toBe('-');
      });
      const type = c[0];
      expect(type[1]).toBe(imageCopy.unclassified);
      const note = type.find((t) => t.includes(id.nearest));
      expect(note).toBeDefined();
      const pct = /(\d+)%/.exec(note!);
      expect(pct).not.toBeNull();
      const n = Number(pct![1]);
      expect(Number.isInteger(n) && n >= 0 && n <= 100).toBe(true);
      expect(n).toBe(id.similarity);
      // Weak match: the cell names the second type too (ROADMAP §3, RISKS E4 우회).
      const weakLine = type.find((t) => t === imageCopy.weakMatch(id.second));
      if (id.weak) expect(weakLine).toBeDefined();
      else expect(weakLine).toBeUndefined();
    });
  }

  it('a classified repository keeps its type name alone in the Type cell (express, Figma SC5.2)', () => {
    const res = RESULTS.get('expressjs/express')!;
    const type = cells(posterOf(res))[0];
    expect(type).toEqual([imageCopy.slots.type, res.identity.combined]);
  });

  it('every note line fits inside its cell box', () => {
    for (const repo of REPOS) {
      const svg = posterOf(RESULTS.get(repo)!);
      const cell = /<g class="cell">\n<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(svg)!.slice(1).map(Number);
      const block = /<g class="cell">([\s\S]*?)\n<\/g>/.exec(svg)![1];
      for (const m of block.matchAll(/<text class="(\w+)" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"/g)) {
        const [y, size] = [Number(m[3]), Number(m[4])];
        expect(y - size, `${repo} ${m[1]}`).toBeGreaterThanOrEqual(cell[1]);
        expect(y + size * 0.3, `${repo} ${m[1]}`).toBeLessThanOrEqual(cell[1] + cell[3]);
      }
    }
  });

  it('names only real archetypes', () => {
    for (const repo of REPOS) {
      const id = RESULTS.get(repo)!.identity;
      expect(ARCHETYPES).toContain(id.nearest);
      expect(ARCHETYPES).toContain(id.second);
    }
  });
});
