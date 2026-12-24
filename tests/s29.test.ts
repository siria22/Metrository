// S29: the screen identity card (M8 `src/ui/card.ts`) over the M4 result (PRD AC3-1, AC3-2 screen part, OPEN YT-16, YT-24).
// The DOM side (no bar, the row of four cities around this repository's map, widths) is measured by
// tests/browser/s29.slow.ts. DF4 replaced the strip on screen; `stripBefore` stays and is still measured here.
import { describe, expect, it } from 'vitest';
import { CITY_IDS, screenCopy } from '../src/design/copy';
import { STRIP_G } from '../src/design/strip';
import { CITY_ROWS, DEGREE_FROM, degreeOf, stripPosition, type IdentityResult } from '../src/identity';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import type { CollectStats, CollectedSources } from '../src/source/github';
import { complexityRow, identityCard, stripBefore } from '../src/ui/card';
import type { Collection } from '../src/ui/collect';
import { mapConfig, viewOf, type MapView } from '../src/ui/state';
import { loadFixture } from './fixtures';

const engine = createEngine();
const collectionOf = (raw: RawGraph): Collection => ({ raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources });
const viewFor = (repo: string): MapView => {
  const raw = loadFixture(repo);
  return viewOf(collectionOf(raw), drawMap(engine, raw, mapConfig()));
};

/** The three unclassified fixtures of AC3-1. */
const UNCLASSIFIED = ['sindresorhus/ky', 'honojs/hono', 'vitejs/vite'] as const;
const views = new Map(UNCLASSIFIED.map((r) => [r, viewFor(r)]));
const DEGREE_WORDS = ['조금', '꽤', '상당히'];

describe('AC3-1: type, city and scale cells of the unclassified fixtures (Korean screen)', () => {
  const ko = screenCopy.ko;
  for (const repo of UNCLASSIFIED) {
    it(`${repo}: nearest type with one degree word, D5 sentences, no number`, () => {
      const view = views.get(repo)!;
      const id = view.identity;
      expect(id.archetype.primary).toBeNull();
      const [type, urban, scale, complexity] = identityCard(id, ko, repo);
      expect(ko.identity.title).toBe('아이덴티티 카드');
      expect([type.name, urban.name, scale.name, complexity.name]).toEqual(['유형', '도시 구성', '규모', '복잡도']);
      // DF6: the value is the nearest type; DF25: the closeness line says the nearest type's shape; DF39: that line
      // alone, without the unique-shape sentence and without the type name, which the value already says.
      expect(type.value).toBe(id.nearest);
      expect(type.glosses).toHaveLength(1);
      const closeness = type.glosses[0];
      expect(closeness.endsWith(` 모양에 ${ko.identity.closeness[degreeOf(id.similarity)]} 가까워요`)).toBe(true);
      expect(closeness).not.toContain(id.nearest);
      expect(DEGREE_WORDS.filter((w) => closeness.includes(` ${w} `))).toHaveLength(1);
      expect(closeness).toBe(ko.identity.closeToShape(id.nearest, degreeOf(id.similarity)));
      // D5: one sentence per value, the same one the copy file holds for that value.
      expect(urban.glosses).toEqual([ko.identity.urbanGloss(id.urban)]);
      expect(scale.glosses).toEqual([ko.identity.scaleGloss(id.scale)]);
      for (const g of [...urban.glosses, ...scale.glosses]) expect(g).toMatch(/요$/);
      // No percent and no digit in the three cells (the v2 「유사도 n%」 and 「파일 300개 미만」 forms).
      for (const item of [type, urban, scale]) for (const text of [item.name, item.value, ...item.glosses]) expect(text).not.toMatch(/[%0-9]/);
    });
  }
});

describe('OPEN YT-16: degree-word boundaries against the three fixtures', () => {
  it('keeps 50 and 75; the fixtures sit under 50 and read 조금', () => {
    expect(DEGREE_FROM).toEqual({ fairly: 50, very: 75 });
    const seen = UNCLASSIFIED.map((r) => [r, views.get(r)!.identity.similarity, views.get(r)!.identity.degree] as const);
    console.log('S29 YT-16 similarity:', seen.map(([r, s, d]) => `${r} ${s} ${d}`).join(', '));
    for (const [, similarity, degree] of seen) {
      expect(similarity).toBeLessThan(DEGREE_FROM.fairly);
      expect(degree).toBe('somewhat');
    }
  });
});

describe('AC3-2 screen part: the comparison sentence and the mark on the strip', () => {
  const ko = screenCopy.ko;
  const sorted = [...CITY_ROWS].sort((a, b) => a.g - b.g);
  const simplest = sorted[0].id;
  const largest = sorted[sorted.length - 1].id;
  const base = views.get('vitejs/vite')!.identity;
  const withG = (relation: IdentityResult['complexity']['relation'], nearest: (typeof CITY_IDS)[number]): IdentityResult => ({
    ...base,
    complexity: { ...base.complexity, relation, nearest },
  });

  it('writes the three relations with the city names (DF4: 「이 저장소는」)', () => {
    expect(identityCard(withG('simpler', simplest), ko, 'a/b')[4].value).toBe(`이 저장소는 ${ko.identity.metros[simplest]}보다 단순해요`);
    // DF38: the city alone, without 「지하철」.
    expect(identityCard(withG('like', 'osaka'), ko, 'vitejs/vite')[4].value).toBe('이 저장소는 "오사카"만큼 복잡해요');
    expect(identityCard(withG('more', largest), ko, 'a/b')[4].value).toBe(`이 저장소는 ${ko.identity.metros[largest]}보다 복잡해요`);
    expect([simplest, largest]).toEqual(['hong-kong', 'new-york']);
  });

  // diff DF30: G counts the network without drawing budgets, so vite moves from Osaka (24.448, 80 stations) to Beijing
  // (28.120, all 140 files) and hono from Beijing (29.110) to Berlin (49.578); ky and express keep theirs.
  it('puts the vite card text: Beijing, G 28, between cards 3 and 4 of the old strip', () => {
    const vite = views.get('vitejs/vite')!.identity;
    expect(identityCard(vite, ko, 'vitejs/vite')[4].value).toBe('이 저장소는 "베이징"만큼 복잡해요');
    // DF22: the G and its sign line are the complexity card's (the fourth); the comparison card is the fifth. DF40:
    // the value carries the stations and lines G counted; DF38: the city alone.
    expect(identityCard(vite, ko, 'vitejs/vite')[3]).toEqual({ slot: 'complexity', name: '복잡도', value: '28: 역 140개, 노선 11개', glosses: ['= 베이징'] });
    expect(identityCard(vite, ko, 'vitejs/vite')[4].glosses).toEqual([]);
    expect(stripBefore(vite.complexity.g, STRIP_G)).toBe(3);
  });

  it('DF4: rows the four fixtures as their G reads (ky and express under Hong Kong, vite two cities in, hono past Berlin)', () => {
    const express = viewFor('expressjs/express').identity.complexity.g;
    const rows = [views.get('sindresorhus/ky')!, views.get('vitejs/vite')!, views.get('honojs/hono')!].map((v) => complexityRow(v.identity.complexity.g));
    expect([...rows, complexityRow(express)]).toEqual([
      { simpler: [], more: ['hong-kong', 'osaka', 'beijing', 'mexico-city'] },
      { simpler: ['hong-kong', 'osaka'], more: ['beijing', 'mexico-city'] },
      { simpler: ['madrid', 'berlin'], more: ['london', 'tokyo'] },
      { simpler: [], more: ['hong-kong', 'osaka', 'beijing', 'mexico-city'] },
    ]);
  });

  it('places the mark after every card whose G is at most the repository G', () => {
    expect(STRIP_G).toHaveLength(5);
    const [g1, g2, g3, g4, g5] = STRIP_G;
    const cases: [number, number][] = [
      [0, 0],
      [g1 - 0.001, 0],
      [g1, 1],
      [(g1 + g2) / 2, 1],
      [g3, 3],
      [(g3 + g4) / 2, 3],
      [g5 - 0.001, 4],
      [g5, 5],
      [1000, 5],
      [Number.NaN, 0],
    ];
    for (const [g, before] of cases) expect([g, stripBefore(g, STRIP_G)]).toEqual([g, before]);
  });

  it('places the four fixtures as their G reads: ky after card 1, vite after card 3, hono after card 4, express before all', () => {
    const express = viewFor('expressjs/express').identity.complexity.g;
    const got = [views.get('sindresorhus/ky')!, views.get('vitejs/vite')!, views.get('honojs/hono')!].map((v) => stripBefore(v.identity.complexity.g, STRIP_G));
    expect([...got, stripBefore(express, STRIP_G)]).toEqual([1, 3, 4, 0]);
    // The poster's continuous position agrees on the side of each card centre (diff DF30: ky 0.154, vite 0.623, hono 0.827, express 0).
    expect(stripPosition(express, STRIP_G)).toBe(0);
  });
});
