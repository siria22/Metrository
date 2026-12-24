// S13: nearest type, similarity (formula A), weak match, Metropolitan Area thresholds, and the poster Type cell.
// SYSTEM §1 IdentityResult, §4-5; PRD R17, R36, AC4-1; OPEN YT-4, W2 (v1-metro-poc MC2); RISKS K6, E4.
// S23 (v3): the Type cell says the degree word instead of the percent, the Complexity cell the comparison sentence.
// diff DF5, DF6, DF7: the Complexity value is a sign and a metro name; the Type value is always a type name.
import { describe, expect, it } from 'vitest';
import { imageCopies, imageCopy, screenCopy } from '../src/design/copy';
import { pictureFor } from '../src/design/pictures';
import { textAdvance } from '../src/design/font';
import { STRIP_G } from '../src/design/strip';
import { cityG, complexitySign, degreeOf, identityResult, repositoryComplexity } from '../src/identity';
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
import { createEngine } from '../src/pipeline/engine';
import { generate, type MetroResult } from '../src/pipeline/generate';
import { complexityReport, representationMetrics } from '../src/pipeline/metrics';
import { renderArt, typeCell, type ArtOptions } from '../src/render/poster';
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
const ENGINE = createEngine();
const idOf = (repo: Repo) => identityResult(RESULTS.get(repo)!, repositoryComplexity(ENGINE, loadFixture(repo), STRIP_G));
const posterOf = (repo: Repo, lang: 'en' | 'ko' = 'en') => {
  const res = RESULTS.get(repo)!;
  return renderArt({ layout: res.layout, report: res.reduced.report, identity: idOf(repo) }, { ...ART, lang });
};
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Text elements that carry a class (slot, value, note). */
const texts = (svg: string) => [...svg.matchAll(/<text class="[^"]+"[^>]*>([^<]*)<\/text>/g)].map((m) => unescape(m[1]));
/** Each Identity cell's markup, in drawing order: Type, City, Scale, Complexity. */
const cellBlocks = (svg: string) => {
  const from = svg.indexOf('<g class="identity">');
  return svg.slice(from, svg.indexOf('\n</g>\n</g>', from)).split('<g class="cell" ').slice(1);
};
/** Text of each Identity cell by line kind; wrapped value and note lines are joined back with spaces. */
const cells = (svg: string) =>
  cellBlocks(svg).map((b) => {
    const of = (cls: string) => [...b.matchAll(new RegExp(`<text class="${cls}"[^>]*>([^<]*)</text>`, 'g'))].map((m) => unescape(m[1]));
    return { slot: of('slot'), value: of('value').join(' '), notes: of('note').join(' ') };
  });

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

describe('IdentityResult carries the complexity score, the degree word and G (SYSTEM §1, decision ledger RC22)', () => {
  it('ncs is the drawn network score; degree follows the similarity; the Complexity cell says the score over the comparison sign (DF40)', () => {
    for (const repo of REPOS) {
      const res = RESULTS.get(repo)!;
      const id = idOf(repo);
      expect(id.ncs).toBe(representationMetrics(res.network).ncs);
      expect(id.ncs).toBe(complexityReport(res).representation.ncs);
      expect(id.degree).toBe(degreeOf(id.similarity));
      const c = id.complexity;
      // DF40 with DF22: the value is the G with the stations and lines it counted, the sign line is the note.
      const cell = cells(posterOf(repo))[3];
      expect(cell.value).toBe(imageCopy.score(c.g, c.parts.S, c.parts.L));
      expect(cell.notes).toBe(imageCopy.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation)));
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
    it(`${repo}: four cells with values, and the Type cell names the nearest type over the degree word with the nearest type's shape (diff DF6, DF25, DF39)`, () => {
      const id = idOf(repo);
      const svg = posterOf(repo);
      const c = cells(svg);
      expect(c).toHaveLength(4);
      const slots = [imageCopy.slots.type, imageCopy.slots.urban, imageCopy.slots.scale, imageCopy.slots.complexity];
      c.forEach((cell, i) => {
        expect(cell.slot).toEqual([slots[i]]);
        expect(cell.value.trim().length).toBeGreaterThan(0);
        expect(cell.value).not.toBe('-');
      });
      expect(c[0].value).toBe(id.nearest);
      expect(texts(svg)).not.toContain('Unclassified');
      // The degree word replaces the percent (SYSTEM §4-5 v3); no next-type line, weak match or not (diff DF7), and no
      // unique-shape line (diff DF39).
      expect(c[0].notes).toBe(imageCopy.closeToShape(id.nearest, id.degree));
      expect(c[0].notes).not.toContain(id.second);
      expect(texts(svg).filter((t) => /\d%/.test(t))).toEqual([]);
      // The picture is the nearest type's, not the Unclassified one (diff DF6).
      const type = cellBlocks(svg)[0];
      expect(type).toContain(pictureFor('type', id.nearest).lines[0].d);
      expect(type).not.toContain(pictureFor('type', null).lines[0].d);
    });
  }

  it('a classified repository keeps its type name as the value, with its structure sentence alone under it (express, Figma SC5.2, diff DF25, DF28)', () => {
    const id = idOf('expressjs/express');
    const type = cells(posterOf('expressjs/express'))[0];
    expect(id.archetype.primary).toBe('Branching City');
    // DF28: no closeness line under a classified type; the value already names the type.
    expect(type).toEqual({ slot: [imageCopy.slots.type], value: id.combined, notes: 'A hierarchy that splits at every junction' });
    expect(id.weak).toBe(false);
  });

  it('typeCell (diff DF25, DF28, DF39): a classified type names itself with its structure sentence alone; an unclassified one the nearest over the closeness with the nearest type\'s shape, in both languages', () => {
    const archetype = (primary: string | null, secondary: string | null = null) => ({ primary, secondary }) as never;
    const want = {
      ko: [['분기 지점마다 갈라지는 계층 구조예요'], ['Hub City에 Loop Network 성격이 섞인 구조예요'], ['연결이 고르게 퍼진 모양에 조금 가까워요']],
      en: [['A hierarchy that splits at every junction'], ['Hub City with traits of Loop Network'], ['Somewhat close to a shape where connections spread evenly']],
    };
    for (const lang of ['en', 'ko'] as const) {
      const copy = imageCopies[lang];
      const classified = typeCell({ archetype: archetype('Branching City'), combined: 'Branching City', nearest: 'Branching City', degree: 'very' } as never, copy);
      expect(classified).toEqual({ slot: copy.slots.type, value: 'Branching City', notes: want[lang][0] });
      const mixed = typeCell({ archetype: archetype('Hub City', 'Loop Network'), combined: 'The Looping Hub', nearest: 'Hub City', degree: 'fairly' } as never, copy);
      expect(mixed).toEqual({ slot: copy.slots.type, value: 'The Looping Hub', notes: want[lang][1] });
      const open = typeCell({ archetype: archetype(null), combined: 'Unclassified', nearest: 'Grid City', degree: 'somewhat' } as never, copy);
      expect(open).toEqual({ slot: copy.slots.type, value: 'Grid City', notes: want[lang][2] });
      // The same lines as the screen card's type item (identity.typeGloss, identity.closeToShape).
      const screen = screenCopy[lang].identity;
      expect([copy.typeLine('Hub City', 'Loop Network'), copy.closeToShape('Grid City', 'somewhat')]).toEqual([screen.typeGloss('Hub City', 'Loop Network'), screen.closeToShape('Grid City', 'somewhat')]);
    }
    expect('uniqueShape' in imageCopies.en || 'uniqueShape' in imageCopies.ko).toBe(false);
  });

  it('every text line of every cell fits inside its cell box, across and down (textAdvance widths, OPEN YT-10)', () => {
    // Every city layout and scale sentence, both image languages, on the hono poster (diff DF6, DF7, DF11).
    const URBAN = ['Single City', 'Metropolitan Area', 'Intercity Network', 'Archipelago'];
    const SCALE = ['Village', 'Town', 'City', 'Metropolis'];
    const res = RESULTS.get('honojs/hono')!;
    const every = URBAN.flatMap((urban, i) =>
      (['en', 'ko'] as const).map((lang) =>
        renderArt({ layout: res.layout, report: res.reduced.report, identity: { ...idOf('honojs/hono'), urban, scale: SCALE[i] } as never }, { ...ART, lang }),
      ),
    );
    const posters = [...REPOS.flatMap((repo) => [posterOf(repo), posterOf(repo, 'ko')]), ...every];
    for (const [k, svg] of posters.entries()) {
      const repo = `poster ${k}`;
      // The cells end above the source line (diff DF45: no scan line; the source line moved under the cells).
      const scan = /<text class="source" x="[\d.]+" y="([\d.]+)" font-size="([\d.]+)"/.exec(svg)!;
      const bottoms = cellBlocks(svg).map((b) => /^data-slot="\w+">\n<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/.exec(b)!.slice(1).map(Number));
      expect(Math.max(...bottoms.map(([y, hgt]) => y + hgt)), repo).toBeLessThan(Number(scan[1]) - Number(scan[2]));
      for (const block of cellBlocks(svg)) {
        const cell = /^data-slot="\w+">\n<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(block)!.slice(1).map(Number);
        const lines = [...block.matchAll(/<text class="(\w+)" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"( font-weight="700")?[^>]*>([^<]*)<\/text>/g)];
        expect(lines.length).toBeGreaterThanOrEqual(3);
        for (const m of lines) {
          const [x, y, size] = [Number(m[2]), Number(m[3]), Number(m[4])];
          expect(y - size, `${repo} ${m[1]}`).toBeGreaterThanOrEqual(cell[1]);
          expect(y + size * 0.3, `${repo} ${m[1]}`).toBeLessThanOrEqual(cell[1] + cell[3]);
          expect(x + textAdvance(unescape(m[6]), size, !!m[5]), `${repo} ${m[6]}`).toBeLessThanOrEqual(cell[0] + cell[2] + 0.1);
        }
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
