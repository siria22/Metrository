// v3 morning review row DF26 (docs/v3-screen-polish/ledger/diff.md, OPEN W4): the poster Type cell never breaks a
// line inside a type name; it breaks before the name instead, in both image languages. Since DF25 the closeness line
// of an Unclassified repository carries the nearest type's shape, and the cell broke at every space that fills the
// width, so 「노선들이 허브 하나에 몰린 Hub / City에 조금 가까워요」. Every type name the cell writes is checked: the six
// types as the nearest one (Unclassified and classified, three degree words) and the two names of the mixed form
// 「X에 Y 성격이 섞인 구조예요」, on the real poster code (no network).
import { describe, expect, it } from 'vitest';
import { STRIP_G } from '../src/design/strip';
import { imageCopies, type Locale } from '../src/design/copy';
import { textAdvance } from '../src/design/font';
import { complexityOf, identityResult, type Degree } from '../src/identity';
import { ARCHETYPES, combinedName } from '../src/identity/archetypes';
import { withConfig } from '../src/ir/config';
import { generate, type MetroResult } from '../src/pipeline/generate';
import { renderArt, typeCell, type ArtOptions, type PosterIdentity } from '../src/render/poster';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const LANGS: Locale[] = ['ko', 'en'];
const DEGREES: Degree[] = ['somewhat', 'fairly', 'very'];
const art = (lang: Locale): ArtOptions => ({ theme: 'paper', aspect: 'auto', poster: true, shareLink: 'https://example.github.io/metrository/?repo=honojs/hono', lastCommit: { date: '2026-12-19T08:12:00Z' }, lang });

/** Poster units per Figma unit (the 384-wide frame drawn 1200 wide) and the cell padding (Figma 6). */
const K = 1200 / 384;
const CELL_PAD = 6 * K;
/** Note size of the cells (Figma Poster/Note 8) and the Type cell's text width, as the brief gives it (371.9 at 25). */
const NOTE_SIZE = 8 * K;
const TEXT_W = 371.875;

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

interface TypeCellLines {
  value: string[];
  notes: { text: string; size: number }[];
  /** Room for text from the text's x to the cell's right padding. */
  room: number;
}

/** The Type cell's value and note lines as the SVG draws them. */
function typeLines(svg: string): TypeCellLines {
  const block = svg.split('<g class="cell" ').find((b) => b.startsWith('data-slot="type"'))!;
  const rect = /<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/.exec(block)!;
  const texts = [...block.matchAll(/<text class="(value|note)" x="([\d.]+)" y="[\d.]+" font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
  return {
    value: texts.filter((m) => m[1] === 'value').map((m) => unescape(m[4])),
    notes: texts.filter((m) => m[1] === 'note').map((m) => ({ text: unescape(m[4]), size: Number(m[3]) })),
    room: Number(rect[1]) + Number(rect[2]) - CELL_PAD - Number(texts[0][2]),
  };
}

/** The lines split back into the notes they came from (each note wraps on its own). */
function paragraphs(lines: string[], notes: string[]): string[][] {
  const out: string[][] = [];
  let at = 0;
  for (const note of notes) {
    const group: string[] = [];
    while (at < lines.length && group.join(' ') !== note) group.push(lines[at++]);
    out.push(group);
  }
  return out;
}

/** How many times `name` stands in `text`. */
const count = (text: string, name: string) => text.split(name).length - 1;

/** The first unit a line break may not split: a type name with what clings to it (「City에」, 「Town,」), else a word. */
function firstUnit(line: string): string {
  const words = line.split(' ');
  const name = ARCHETYPES.find((n) => line.startsWith(n));
  return words.slice(0, name ? name.split(' ').length : 1).join(' ');
}

const hono: MetroResult = generate(loadFixture('honojs/hono'), withConfig({}));
const honoId = identityResult(hono, complexityOf(hono.network, STRIP_G));
const posterWith = (identity: PosterIdentity, lang: Locale) => renderArt({ layout: hono.layout, report: hono.reduced.report, identity }, art(lang));

/** Every Type cell the poster may draw with `nearest` as the nearest type: Unclassified, classified, mixed. */
function casesFor(nearest: (typeof ARCHETYPES)[number]): { name: string; id: PosterIdentity }[] {
  const cases: { name: string; id: PosterIdentity }[] = [];
  for (const degree of DEGREES) {
    cases.push({ name: `Unclassified ${degree}`, id: { ...honoId, archetype: { primary: null, secondary: null }, combined: 'Unclassified', nearest, degree } });
    cases.push({ name: `classified ${degree}`, id: { ...honoId, archetype: { primary: nearest, secondary: null }, combined: nearest, nearest, degree } });
  }
  for (const second of ARCHETYPES.filter((a) => a !== nearest)) {
    const archetype = { primary: nearest, secondary: second };
    cases.push({ name: `mixed with ${second}`, id: { ...honoId, archetype, combined: combinedName(archetype as never), nearest, degree: 'fairly' } });
  }
  return cases;
}

/** Checks one Type cell; returns its note lines. */
function checkCell(svg: string, id: PosterIdentity, lang: Locale, what: string): string[] {
  const cell = typeLines(svg);
  const notes = typeCell(id, imageCopies[lang]).notes.filter(Boolean);
  const lines = cell.notes.map((n) => n.text);
  // The SVG writes positions to one decimal.
  expect(cell.room, `${what}: text room`).toBeCloseTo(TEXT_W, 1);
  // No text is lost or added: the lines of each note join back into that note.
  const groups = paragraphs(lines, notes);
  expect(groups.map((g) => g.join(' ')), what).toEqual(notes);
  for (const name of ARCHETYPES) {
    // Every type name stands whole in one line, as often as the cell's text writes it.
    expect(lines.reduce((n, l) => n + count(l, name), 0), `${what}: ${name} in ${JSON.stringify(lines)}`).toBe(notes.reduce((n, t) => n + count(t, name), 0));
    expect(cell.value.reduce((n, l) => n + count(l, name), 0), `${what}: value ${name}`).toBe(count(typeCell(id, imageCopies[lang]).value, name));
  }
  for (const n of cell.notes) {
    // Each line fits the cell's text width and so draws at the note size, not shrunk to fit.
    expect(textAdvance(n.text, NOTE_SIZE), `${what}: ${n.text}`).toBeLessThanOrEqual(TEXT_W);
    expect(n.size, `${what}: ${n.text}`).toBe(NOTE_SIZE);
  }
  // A line breaks only where the next unit (a type name with its particle or comma, or a word) would not fit.
  for (const g of groups)
    for (let i = 0; i + 1 < g.length; i++) expect(textAdvance(`${g[i]} ${firstUnit(g[i + 1])}`, NOTE_SIZE), `${what}: ${g[i]} / ${g[i + 1]}`).toBeGreaterThan(TEXT_W);
  return lines;
}

describe('DF26 the poster Type cell keeps a type name on one line, breaking before it', () => {
  for (const lang of LANGS)
    for (const nearest of ARCHETYPES)
      it(`${lang}: nearest ${nearest}, Unclassified and classified at three degrees and mixed with the five others`, () => {
        for (const c of casesFor(nearest)) checkCell(posterWith(c.id, lang), c.id, lang, `${lang} ${nearest} ${c.name}`);
      });

  it('breaks before the name where DF-J saw it split: 「Hub City에」 and 「Linear Town,」 start their line', () => {
    const ko = { ...honoId, archetype: { primary: null, secondary: null }, combined: 'Unclassified', nearest: 'Hub City', degree: 'somewhat' as const };
    expect(typeLines(posterWith(ko, 'ko')).notes.map((n) => n.text)).toEqual(['독특한 모습을 띠고 있어요', '노선들이 허브 하나에 몰린', 'Hub City에 조금 가까워요']);
    const en = { ...ko, nearest: 'Linear Town' };
    expect(typeLines(posterWith(en, 'en')).notes.map((n) => n.text)).toEqual(['A shape all its own', 'Somewhat close to', 'Linear Town, where stations', 'run in one long chain']);
  });

  for (const repo of FIXTURE_REPOS)
    it(`${repo}: the fixture's own Type cell in both image languages`, () => {
      const res = generate(loadFixture(repo), withConfig({}));
      const id = identityResult(res, complexityOf(res.network, STRIP_G));
      for (const lang of LANGS) checkCell(renderArt({ layout: res.layout, report: res.reduced.report, identity: id }, art(lang)), id, lang, `${repo} ${lang}`);
    });
});
