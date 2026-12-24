// v3 morning review rows DF17, DF21, DF22 and DF23 (docs/v3-screen-polish/ledger/diff.md):
//  - DF17: the first screen's example has four small cards under the map, in the screen language, with values from
//    the real rules where a hand-drawn map allows them.
//  - DF21: no Identity picture draws a pale city area; Intercity Network keeps its dashed rail.
//  - DF22: the identity card is a 2×2 grid from 1024px with the comparison card under it.
//  - DF23 (revises DF17): no map image head over the example; a list of the example's lines (colour and folder name)
//    stands at the map's left only where the width the map leaves holds it, and never shrinks the map.
//  - DF24 (revises DF23): the list sits in the paper's bottom-left corner; the map stays centred unless that brings it
//    within LIST_GAP of the list, and then moves right only that far.
// The DOM, the heights at 1280 and 360, the list at 1840 and the swap with the example are measured by
// tests/browser/s26.slow.ts, the identity card by tests/browser/s29.slow.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CITY_IDS, imageCopies } from '../src/design/copy';
import { EXAMPLE_LINE_COLORS, EXAMPLE_MAPS, EXAMPLE_SAMPLES, EXAMPLE_VIEW } from '../src/design/examples';
import { identityPictures, type Picture } from '../src/design/pictures';
import { tokens } from '../src/design/tokens';
import { cityG, complexitySign } from '../src/identity';
import { cellTexts } from '../src/render/poster';
import { THEMES, lineColor } from '../src/render/render';
import { LIST_GAP, LIST_PAD, exampleCards, exampleIdentity, exampleLineRows, listPlace } from '../src/ui/examples';
import { pictureSvg } from '../src/ui/picture';

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const css = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('DF23: the map alone on the paper, its lines listed beside it where there is room', () => {
  it('lists the lines of each example in its own order, named by the folder names of its sample, in the colours the map draws', () => {
    for (const ex of EXAMPLE_MAPS) {
      const rows = exampleLineRows(ex);
      const sample = EXAMPLE_SAMPLES[ex.id];
      expect(rows.map((r) => r.id)).toEqual(ex.lines.map((l) => l.id));
      expect(rows.map((r) => r.name)).toEqual(ex.lines.map((l) => sample.lineNames[l.id]));
      expect(rows.map((r) => r.color)).toEqual(ex.lines.map((l) => lineColor(EXAMPLE_LINE_COLORS[l.id], THEMES.paper)));
      // Folder names, the same in both screen languages: the list has no screen copy.
      for (const r of rows) expect(HANGUL.test(r.name), r.name).toBe(false);
    }
    // Each example's list differs, so the list visibly changes with the example.
    expect(new Set(EXAMPLE_MAPS.map((ex) => exampleLineRows(ex).map((r) => r.name).join(','))).size).toBe(3);
  });

  it('keeps a sample for every example with every line named', () => {
    for (const ex of EXAMPLE_MAPS) {
      const sample = EXAMPLE_SAMPLES[ex.id];
      expect(sample, ex.id).toBeDefined();
      expect(Object.keys(sample.lineNames).sort()).toEqual(ex.lines.map((l) => l.id).sort());
    }
  });

  const INSET = 6;
  const scaleOf = (w: number, h: number) => Math.min(w / EXAMPLE_VIEW.width, h / EXAMPLE_VIEW.height);

  it('hides the list where the map fills the width: 360 (slot 324×260) and a narrow 1024 slot', () => {
    expect(listPlace(324, 260, INSET, 110).show).toBe(false);
    expect(listPlace(400, 420, INSET, 110).show).toBe(false);
    // Not measured yet (no layout): hidden.
    expect(listPlace(1116, 411, INSET, 0).show).toBe(false);
  });

  // DF24: the map box once the layer's left inset grows by `shift` (the SVG fits the map in the layer and centres it).
  const mapLeftOf = (w: number, h: number, shift: number) => {
    const map = EXAMPLE_VIEW.width * scaleOf(w - 2 * INSET, h - 2 * INSET);
    return INSET + shift + (w - 2 * INSET - shift - map) / 2;
  };

  it('DF24: puts the list in the bottom-left corner; at 1840 (1116×411) the map stays centred, at 1440 (716×411) it moves right to clear the list', () => {
    const wide = listPlace(1116, 411, INSET, 110);
    expect(wide).toEqual({ show: true, left: LIST_PAD, bottom: LIST_PAD, shift: 0 });
    const map = EXAMPLE_VIEW.width * scaleOf(716 - 2 * INSET, 411 - 2 * INSET);
    const mid = listPlace(716, 411, INSET, 110);
    expect(mid.show).toBe(true);
    expect([mid.left, mid.bottom]).toEqual([LIST_PAD, LIST_PAD]);
    // Centred, the map would start at (716 − map) / 2 ≈ 108, inside the list (16 to 126): it moves to 126 + 8.
    expect((716 - map) / 2).toBeLessThan(LIST_PAD + 110 + LIST_GAP);
    expect(mapLeftOf(716, 411, mid.shift)).toBeCloseTo(LIST_PAD + 110 + LIST_GAP, 6);
  });

  it('shows the list exactly when it fits, never shrinks the map, centres the map unless that brings it within LIST_GAP of the list, then moves it only that far', () => {
    let hidden = 0;
    let centred = 0;
    let moved = 0;
    for (let w = 200; w <= 1600; w += 7)
      for (const h of [260, 300, 411, 520])
        for (const list of [60, 110, 180]) {
          const at = listPlace(w, h, INSET, list);
          const full = scaleOf(w - 2 * INSET, h - 2 * INSET);
          const map = EXAMPLE_VIEW.width * full;
          const fits = (w - list - LIST_GAP - map) / 2 >= LIST_PAD;
          expect(at.show, `${w}×${h} list ${list}`).toBe(fits);
          if (!at.show) {
            hidden++;
            continue;
          }
          expect([at.left, at.bottom]).toEqual([LIST_PAD, LIST_PAD]);
          // The map in the room the shift leaves keeps its full-width scale.
          expect(scaleOf(w - 2 * INSET - at.shift, h - 2 * INSET)).toBeCloseTo(full, 9);
          // The map fills the slot's height whenever the list shows, so the map box reaches below the list's top
          // in the bottom corner: the two share rows and only the left-right distance decides.
          expect((h + EXAMPLE_VIEW.height * full) / 2).toBeGreaterThan(h - LIST_PAD);
          const mapLeft = mapLeftOf(w, h, at.shift);
          const clear = LIST_PAD + list + LIST_GAP;
          if ((w - map) / 2 >= clear) {
            centred++;
            expect(at.shift).toBe(0);
            expect(mapLeft).toBeCloseTo((w - map) / 2, 6);
          } else {
            moved++;
            expect(mapLeft).toBeCloseTo(clear, 6);
          }
          expect(w - (mapLeft + map)).toBeGreaterThanOrEqual(LIST_PAD - 1e-9);
        }
    expect(hidden).toBeGreaterThan(100);
    expect(centred).toBeGreaterThan(50);
    expect(moved).toBeGreaterThan(50);
  });

  it('takes no room from the map: the list lies over the paper in its corner, and the map layer moves over by --example-shift', () => {
    expect(css).toMatch(/\.example-paper \{[^}]*position: relative;/);
    expect(css).toMatch(/\.example-lines \{[^}]*position: absolute;/);
    // DF24: no longer centred on the paper's height (JS sets left and bottom).
    expect(css).not.toMatch(/\.example-lines \{[^}]*(top|transform):/);
    expect(css).toMatch(/\.example-layer \{[^}]*left: calc\(var\(--space-2\) \+ var\(--example-shift, 0px\)\);/);
    // One grid cell for the three lists: the list keeps the largest list's size while the examples change.
    expect(css).toMatch(/\.example-line-set \{[^}]*grid-area: 1 \/ 1;/);
    expect(css).not.toMatch(/example-head/);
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
        // DF28: the examples are classified, so the type card has one note (its structure sentence) like the others.
        expect(id.archetype.primary).not.toBeNull();
        cards.forEach((c) => expect(c.text.notes).toHaveLength(1));
        expect(cards[0].text.notes).toEqual([copy.typeLine(id.archetype.primary!, id.archetype.secondary ?? null)]);
        const c = id.complexity;
        // DF40 with DF22: the poster cell's value is the score card's, the sign line its one note.
        expect(cards[3].text.value).toBe(copy.score(c.g, c.parts.S, c.parts.L));
        expect(cards[3].text.notes).toEqual([copy.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation))]);
        expect(cards[3].picture).toContain(`data-city="${c.nearest}"`);
        for (const card of cards.slice(0, 3)) expect(card.picture.startsWith('<svg')).toBe(true);
      }
    });

  it('says 「"홍콩"보다 단순함」 (DF38, DF47) and 「Simpler than the Hong Kong MTR」 under the score (DF40) for the examples, simpler than every comparison city', () => {
    expect(exampleCards(EXAMPLE_MAPS[0], 'ko')[3].text).toEqual({ slot: '복잡도', value: '7: 역 14개, 노선 5개', notes: ['"홍콩"보다 단순함'] });
    expect(exampleCards(EXAMPLE_MAPS[0], 'en')[3].text).toEqual({ slot: 'Complexity', value: '7: 14 stations, 5 lines', notes: ['Simpler than the Hong Kong MTR'] });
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
  it('is one column under 1024px and two from 1024px, rows stretching both cards', () => {
    expect(css).toMatch(/\.id-grid \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\);/);
    const wide = css.slice(css.indexOf('@media (min-width: 1024px)'));
    expect(wide).toMatch(/\.id-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    expect(css).not.toMatch(/\.id-grid \{[^}]*align-items/);
  });
});
