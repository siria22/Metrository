// S33: AC8-1 over the whole copy file (PRD AC8-1, R15, R32, R34). The denominator is every Korean and English
// screen string `src/design/copy.ts` can produce: plain strings and each copy function called with its samples
// (tests/copy-samples.ts). The fifth expectation, copycheck.py errors 0, is a Python run outside Vitest.
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { leaves, texts } from './copy-samples';

const KO = texts(screenCopy.ko);
const EN = texts(screenCopy.en);

/** AC8-1 first line: no 합니다체 ending in Korean copy. */
const FORMAL = /(습니다|합니다|됩니다)/;
/** AC8-1 second line: the Korean phrases R34 replaces. */
const OLD_KO = ['Identity 카드', '아래에 토큰을', '와 맞는', '를 포함하려면'];
/** AC8-1 third line: the English wording R34 replaces. */
const OLD_EN = ['Default excludes', 'whatever the screen language'];
/** AC8-1 fourth line: city layout and scale values (OPEN D5). */
const URBAN = ['Single City', 'Metropolitan Area', 'Intercity Network', 'Archipelago'];
const SCALE = ['Village', 'Town', 'City', 'Metropolis'];

describe('AC8-1 screen copy rules over every Korean and English string', () => {
  it('counts the denominator: both languages produce the same number of strings', () => {
    expect(KO.length).toBe(EN.length);
    expect(KO.length).toBeGreaterThan(200);
    console.log(`S33 AC8-1 denominator: ko ${KO.length}, en ${EN.length}, total ${KO.length + EN.length}`);
  });

  it('has no 합니다체 ending in any Korean string', () => {
    expect(KO.filter(([, s]) => FORMAL.test(s))).toEqual([]);
  });

  it('has none of the old Korean phrases in any Korean string', () => {
    expect(KO.filter(([, s]) => OLD_KO.some((o) => s.includes(o)))).toEqual([]);
  });

  it('writes the two English fixes and none of the old English wording', () => {
    expect(EN.filter(([, s]) => OLD_EN.some((o) => s.includes(o)))).toEqual([]);
    expect(EN.some(([, s]) => s.includes('Default exclusions'))).toBe(true);
    // The image-language sentence went with diff DF11 (the dialog picks the image language).
    expect(EN.some(([, s]) => s.includes('regardless of the screen language'))).toBe(false);
  });

  it('gives every string path in both languages, and no empty string in either', () => {
    const paths = (rows: [string, string][]) => rows.map(([p]) => p);
    expect(paths(EN)).toEqual(paths(KO));
    expect([...KO, ...EN].filter(([, s]) => s.trim() === '')).toEqual([]);
  });

  it('writes a sentence for every city layout and scale value in both languages', () => {
    for (const lang of [screenCopy.ko, screenCopy.en]) {
      for (const u of URBAN) expect(lang.identity.urbanGloss(u), u).not.toBe('');
      for (const v of SCALE) expect(lang.identity.scaleGloss(v), v).not.toBe('');
    }
  });

  it('writes every token-guide step and note in both languages', () => {
    const guide = (lang: typeof screenCopy.ko) => leaves(lang.tokenGuide).map(([p]) => p);
    expect(guide(screenCopy.en)).toEqual(guide(screenCopy.ko));
    expect(screenCopy.ko.tokenGuide.steps.length).toBe(7);
    expect(screenCopy.en.tokenGuide.steps.length).toBe(7);
    expect(screenCopy.en.tokenGuide.notes.length).toBe(screenCopy.ko.tokenGuide.notes.length);
  });
});
