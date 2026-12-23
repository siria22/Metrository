// v3 morning review row DF27 (docs/v3-screen-polish/ledger/diff.md, OPEN W5): the screen identity card and the
// first-screen example cards never break a line inside a type name; the line breaks before the name instead, in both
// screen languages, as the poster's Type cell does (DF26). The copy strings stay as they are: at render time each type
// name of a line becomes a `span.keep` (src/ui/keep.ts) that the style sheet keeps on one line. The browser side is
// measured by s29.slow.ts (card) and s26.slow.ts (examples); here, every type line those cards can write is cut into
// runs that join back to the line and keep exactly its type names, and the slow tests' line checker
// (tests/browser/lines.ts) is held to the line sets measured in headless Chrome before and after the change.
import { describe, expect, it } from 'vitest';
import { screenCopy, type Closeness, type Locale } from '../src/design/copy';
import { EXAMPLE_MAPS } from '../src/design/examples';
import { ARCHETYPES } from '../src/identity/archetypes';
import { exampleCards } from '../src/ui/examples';
import { keepRuns } from '../src/ui/keep';
import { nameCount, overflow, splitNames } from './browser/lines';

const LANGS: Locale[] = ['ko', 'en'];
const DEGREES: Closeness[] = ['somewhat', 'fairly', 'very'];

/** Every line the screen card's type item can write in one language (DF25 forms less DF28's closeness line, both names of the mixed form). */
function typeLines(lang: Locale): string[] {
  const c = screenCopy[lang].identity;
  const lines = [c.unique];
  for (const t of ARCHETYPES) {
    lines.push(c.typeGloss(t, null));
    for (const d of DEGREES) lines.push(c.closeToShape(t, d));
    for (const s of ARCHETYPES) if (s !== t) lines.push(c.typeGloss(t, s));
  }
  return lines;
}

/** The type names of a line in the order they occur. */
const namesIn = (line: string) =>
  ARCHETYPES.flatMap((name) => [...line.matchAll(new RegExp(name, 'g'))].map((m) => ({ at: m.index!, name })))
    .sort((a, b) => a.at - b.at)
    .map((m) => m.name);

/** Runs of a line, checked: they join back, the kept ones are its type names, the rest hold no type name. */
function checkLine(line: string): number {
  const runs = keepRuns(line);
  expect(runs.map((r) => r.text).join(''), line).toBe(line);
  expect(runs.filter((r) => r.keep).map((r) => r.text), line).toEqual(namesIn(line));
  for (const r of runs.filter((run) => !run.keep)) expect(nameCount(r.text, ARCHETYPES), `${line}: plain run 「${r.text}」`).toBe(0);
  return runs.filter((r) => r.keep).length;
}

describe('DF27: type names kept whole in the card lines', () => {
  for (const lang of LANGS) {
    it(`${lang}: every type item line of the screen card keeps each type name as one run`, () => {
      const lines = typeLines(lang);
      // 1 unique line, 6 structure sentences, 6 × 3 closeness lines with the shape (DF28: no plain one), 6 × 5 mixed forms.
      expect(lines).toHaveLength(1 + 6 + 18 + 30);
      const kept = lines.map(checkLine);
      // One name in each closeness line, two in each mixed form, none in the unique line and the structure sentences.
      expect(kept.reduce((a, b) => a + b, 0)).toBe(18 + 30 * 2);
      expect(kept.filter((k) => k === 2)).toHaveLength(30);
    });

    it(`${lang}: the example cards' notes keep their type names`, () => {
      for (const ex of EXAMPLE_MAPS) {
        // DF28: the examples are classified, so the one note is the structure sentence, which names no type.
        const notes = exampleCards(ex, lang)[0].text.notes;
        expect(notes.map(checkLine), ex.id).toEqual([0]);
      }
    });
  }

  it('cuts at the earliest phrase, the longer of two at one place, and leaves a line without one whole', () => {
    expect(keepRuns('')).toEqual([{ text: '', keep: false }]);
    expect(keepRuns('이 저장소는 독특한 모습을 띠고 있어요')).toEqual([{ text: '이 저장소는 독특한 모습을 띠고 있어요', keep: false }]);
    expect(keepRuns('Grid City에 Hub City 성격이 섞인 구조예요')).toEqual([
      { text: 'Grid City', keep: true },
      { text: '에 ', keep: false },
      { text: 'Hub City', keep: true },
      { text: ' 성격이 섞인 구조예요', keep: false },
    ]);
    expect(keepRuns('a Grid City b', ['Grid', 'Grid City'])).toEqual([
      { text: 'a ', keep: false },
      { text: 'Grid City', keep: true },
      { text: ' b', keep: false },
    ]);
  });
});

describe('DF27: the slow tests line checker', () => {
  // Line sets read in headless Chrome over the real app (fake GitHub of s18-fake.ts), before the change.
  const before: [string, string[], string][] = [
    ['honojs/hono ko 360', ['연결이 고르게 퍼진 Grid ', 'City에 조금 가까워요'], 'Grid City'],
    ['sindresorhus/ky ko 1440', ['단단히 묶인 부분 여러 개로 나뉜 Modular ', 'Metropolis에 조금 가까워요'], 'Modular Metropolis'],
    ['sindresorhus/ky en 1280', ['Somewhat close to Modular ', 'Metropolis, where stations form ', 'several close-knit groups'], 'Modular Metropolis'],
    ['example Loop Network en 360', ['Somewhat close to Loop ', 'Network'], 'Loop Network'],
  ];
  for (const [name, lines, cut] of before) it(`sees the split of ${name}`, () => expect(splitNames(lines, ARCHETYPES)).toEqual([cut]));

  // The same lines after the change: the break moved before the name.
  const after: [string, string[]][] = [
    ['honojs/hono ko 360', ['연결이 고르게 퍼진 ', 'Grid City에 조금 가까워요']],
    ['sindresorhus/ky ko 1440', ['단단히 묶인 부분 여러 개로 나뉜 ', 'Modular Metropolis에 조금 가까워요']],
    ['sindresorhus/ky en 1280', ['Somewhat close to ', 'Modular Metropolis, where stations ', 'form several close-knit groups']],
    ['example Loop Network en 360', ['Somewhat close to ', 'Loop Network']],
    // No fixture reads the mixed form; a set the checker must pass, written by hand.
    ['mixed form', ['Grid City에 Hub City ', '성격이 섞인 구조예요']],
  ];
  for (const [name, lines] of after) it(`passes ${name} after the change`, () => expect(splitNames(lines, ARCHETYPES)).toEqual([]));

  it('counts names and measures overflow past the box', () => {
    expect(nameCount('Grid City에 Hub City 성격이 섞인 구조예요', ARCHETYPES)).toBe(2);
    expect(overflow({ textRight: 345.2, boxRight: 335 })).toBe(10.2);
    expect(overflow({ textRight: 335.4, boxRight: 335 })).toBe(0);
  });
});
