// v3 morning review rows DF17, DF21 and DF22 (docs/v3-screen-polish/ledger/diff.md):
//  - DF17: the first screen's example has the map image head above the map and four small cards under it, in the
//    screen language, with values from the real rules where a hand-drawn map allows them.
//  - DF21: no Identity picture draws a pale city area; Intercity Network keeps its dashed rail.
//  - DF22: the identity card is a 2×2 grid from 1024px with the comparison card under it.
// The DOM, the heights at 1440, 1840 and 360 and the swap with the example are measured by tests/browser/s26.slow.ts
// and tests/browser/s29.slow.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CITY_IDS, imageCopies } from '../src/design/copy';
import { EXAMPLE_MAPS, EXAMPLE_OWNER, EXAMPLE_SAMPLES } from '../src/design/examples';
import { identityPictures, type Picture } from '../src/design/pictures';
import { tokens } from '../src/design/tokens';
import { cityG, complexitySign } from '../src/identity';
import { cellTexts } from '../src/render/poster';
import { exampleCards, exampleHeadSvg, exampleIdentity, exampleNetwork } from '../src/ui/examples';
import { pictureSvg } from '../src/ui/picture';

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const texts = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => unescape(m[1]));

describe('DF17: the map image head over the example', () => {
  for (const ex of EXAMPLE_MAPS)
    for (const locale of ['ko', 'en'] as const) {
      it(`${ex.id} (${locale}): rules, sample repository, branch, stats, legend of its lines, brand and English slogan`, () => {
        const copy = imageCopies[locale];
        const sample = EXAMPLE_SAMPLES[ex.id];
        const svg = exampleHeadSvg(ex, locale, 640);
        const t = texts(svg);
        expect(svg.match(/class="hd-rule"/g)).toHaveLength(2);
        expect(t).toContain(`${EXAMPLE_OWNER}/${sample.name}`);
        expect(t).toContain(sample.branch);
        expect(t).toContain(copy.stats(sample.files, ex.stations.length, ex.lines.length));
        expect(t).toContain(copy.legend);
        expect(t).toContain('Metrository');
        expect(t).toContain('Every repository has its own world.');
        // One legend row per line of the example, each named by the sample's folder name.
        expect([...svg.matchAll(/<g class="lg" data-line="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(ex.lines.map((l) => l.id).sort());
        for (const l of ex.lines) expect(t).toContain(sample.lineNames[l.id]);
        // The head words follow the screen language (diff DF13); the slogan stays English in both (DF14).
        expect(t.some((x) => HANGUL.test(x))).toBe(locale === 'ko');
      });
    }

  it('is drawn at the slot width, or at the narrowest width the head needs and scaled down with the slot', () => {
    const width = (svg: string) => Number(/viewBox="0 0 (\d+) /.exec(svg)![1]);
    const ex = EXAMPLE_MAPS[0];
    expect(width(exampleHeadSvg(ex, 'ko', 1048))).toBe(1048);
    const narrow = width(exampleHeadSvg(ex, 'ko', 312));
    expect(narrow).toBeGreaterThan(312);
    expect(width(exampleHeadSvg(ex, 'ko', narrow))).toBe(narrow);
  });

  it('gives the three heads one box at every width, so the map under them keeps its size while the examples change', () => {
    for (const locale of ['ko', 'en'] as const)
      for (const w of [312, 648, 1048]) {
        const boxes = EXAMPLE_MAPS.map((ex) => /viewBox="([^"]+)"/.exec(exampleHeadSvg(ex, locale, w))![1]);
        expect(new Set(boxes).size, `${locale} ${w}: ${boxes}`).toBe(1);
      }
  });

  it('keeps a sample for every example: owner user as in the repository field placeholder, every line named', () => {
    expect(EXAMPLE_OWNER).toBe('user');
    for (const ex of EXAMPLE_MAPS) {
      const sample = EXAMPLE_SAMPLES[ex.id];
      expect(sample, ex.id).toBeDefined();
      expect(Object.keys(sample.lineNames).sort()).toEqual(ex.lines.map((l) => l.id).sort());
      for (const name of Object.values(sample.lineNames)) expect(HANGUL.test(name)).toBe(false);
      const net = exampleNetwork(ex);
      expect(net.meta).toMatchObject({ owner: 'user', name: sample.name, ref: sample.branch });
      expect(net.stations.filter((s) => s.interchange).map((s) => s.id).sort()).toEqual(
        ex.stations.filter((s) => ex.lines.filter((l) => l.stations.includes(s.id)).length > 1).map((s) => s.id).sort(),
      );
    }
  });
});

describe('DF17: four cards under the example, as the poster cells', () => {
  it('reads complexity, city and scale from the real rules on each example, the type from its sample', () => {
    const got = EXAMPLE_MAPS.map((ex) => {
      const id = exampleIdentity(ex);
      return [ex.id, id.combined, id.urban, id.scale, id.complexity.nearest, id.complexity.relation, Math.round(id.complexity.g)];
    });
    expect(got).toEqual([
      ['server', 'Hub City', 'Single City', 'Town', 'hong-kong', 'simpler', 7],
      ['bundler', 'Grid City', 'Single City', 'City', 'hong-kong', 'simpler', 6],
      ['fetcher', 'Loop Network', 'Single City', 'Village', 'hong-kong', 'simpler', 7],
    ]);
  });

  for (const locale of ['ko', 'en'] as const)
    it(`writes the poster cell texts in ${locale}, one note each, with the pictures the poster draws`, () => {
      const copy = imageCopies[locale];
      for (const ex of EXAMPLE_MAPS) {
        const cards = exampleCards(ex, locale);
        const id = exampleIdentity(ex);
        expect(cards.map((c) => c.slot)).toEqual(['type', 'urban', 'scale', 'complexity']);
        expect(cards.map((c) => c.text)).toEqual(cellTexts(id, copy));
        expect(cards.map((c) => c.text.slot)).toEqual([copy.slots.type, copy.slots.urban, copy.slots.scale, copy.slots.complexity]);
        for (const c of cards) expect(c.text.notes).toHaveLength(1);
        const c = id.complexity;
        expect(cards[3].text.value).toBe(copy.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation)));
        expect(cards[3].picture).toContain(`data-city="${c.nearest}"`);
        for (const card of cards.slice(0, 3)) expect(card.picture.startsWith('<svg')).toBe(true);
      }
    });

  it('says 「< 홍콩 지하철」 and 「< Hong Kong MTR」 for the examples, simpler than every comparison city', () => {
    expect(exampleCards(EXAMPLE_MAPS[0], 'ko')[3].text.value).toBe('< 홍콩 지하철');
    expect(exampleCards(EXAMPLE_MAPS[0], 'en')[3].text.value).toBe('< Hong Kong MTR');
    expect(CITY_IDS).toContain('hong-kong');
  });
});

describe('DF21: Identity pictures draw lines and stations only', () => {
  const all = Object.values(identityPictures).flatMap((table) => Object.entries(table as Record<string, Picture>));

  it('has no city area in any of the 15 pictures, on screen or on the poster', () => {
    expect(all).toHaveLength(15);
    for (const [name, pic] of all) {
      expect(Object.keys(pic).sort(), name).toEqual(['lines', 'rails', 'stations']);
      expect(pictureSvg(pic), name).not.toContain(tokens.palette.identity.region);
    }
  });

  it('keeps the dashed intercity rail, and only there', () => {
    for (const [name, pic] of all) expect(pic.rails.length > 0, name).toBe(name === 'Intercity Network');
    expect(pictureSvg(identityPictures.urban['Intercity Network'])).toContain('stroke-dasharray');
  });
});

describe('DF22: the identity card grid', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('is one column under 1024px and two from 1024px, rows stretching both cards', () => {
    expect(css).toMatch(/\.id-grid \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\);/);
    const wide = css.slice(css.indexOf('@media (min-width: 1024px)'));
    expect(wide).toMatch(/\.id-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    expect(css).not.toMatch(/\.id-grid \{[^}]*align-items/);
  });
});
