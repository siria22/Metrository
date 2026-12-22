// S20: the degree word of the Type cell and its bounds. PRD R14, AC3-1 (input to S29); SYSTEM §4-5 v3; OPEN YT-16.
import { describe, expect, it } from 'vitest';
import { DEGREE_FROM, DEGREES, degreeOf } from '../src/identity';
import { similarityOf } from '../src/identity/archetypes';
import { UNCLASSIFIED_DISTANCE } from '../src/identity/prototypes';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { loadFixture } from './fixtures';

describe('degree word bounds (OPEN YT-16)', () => {
  it('is somewhat below 50, fairly from 50 to 74, very from 75', () => {
    expect([0, 49, 50, 74, 75, 100].map(degreeOf)).toEqual(['somewhat', 'somewhat', 'fairly', 'fairly', 'very', 'very']);
    expect(DEGREE_FROM).toEqual({ fairly: 50, very: 75 });
  });

  it('gives one of the three words to every similarity 0 to 100, never stepping back', () => {
    let last = 0;
    for (let s = 0; s <= 100; s++) {
      const rank = DEGREES.indexOf(degreeOf(s));
      expect(rank, String(s)).toBeGreaterThanOrEqual(last);
      last = rank;
    }
    expect(last).toBe(2);
  });
});

describe('the three unclassified fixtures of AC3-1 against the bounds (YT-16 review)', () => {
  // ky 17, hono 43, vite 8 (RISKS v2 E4). An unclassified repository sits beyond the unclassified distance,
  // so its similarity is below 50 but for rounding at the very edge: it reads somewhat.
  const FIXTURES = { 'sindresorhus/ky': 17, 'honojs/hono': 43, 'vitejs/vite': 8 } as const;

  for (const [repo, similarity] of Object.entries(FIXTURES)) {
    it(`${repo}: unclassified, similarity ${similarity}, somewhat`, () => {
      const id = generate(loadFixture(repo), withConfig({})).identity;
      expect([id.archetype.primary, id.similarity, degreeOf(id.similarity)]).toEqual([null, similarity, 'somewhat']);
    });
  }

  it('reads somewhat for any distance past the unclassified distance, except the rounding edge (up to 1.01 times it) that reads fairly', () => {
    const d = UNCLASSIFIED_DISTANCE;
    expect(degreeOf(similarityOf(d * 1.02, d))).toBe('somewhat');
    expect(degreeOf(similarityOf(d + 1e-6, d))).toBe('fairly');
    expect(degreeOf(similarityOf(d * 0.5, d))).toBe('very');
  });
});
