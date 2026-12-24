// Texts of the SC2 identity card (IA SC2.6 to SC2.9, Figma 아이덴티티 카드 173:4505): items of a name, a value and
// gloss lines, from the M4 result. v3 (S29): no numbers in the type, city and scale items (PRD R13 to R15, AC3-1).
// Ledger diff DF22: the complexity score is a card of its own like the poster's Complexity cell (the G with the
// stations and lines it counted as its value, diff DF40, the sign line under it), and the comparison with real metros
// over a row of four city drawings around this repository's map (R16, R19, R20, AC3-2, diff DF4) is a fifth,
// full-width card under the 2×2 grid.
import type { ScreenCopy } from '../design/copy';
import { CITY_ROWS, cityG, complexitySign, type CityId, type CityRow, type IdentityResult } from '../identity';

/** The four grid cards, then the comparison card under them (DF22). */
export type CardSlot = 'type' | 'urban' | 'scale' | 'complexity' | 'comparison';

export interface CardItem {
  slot: CardSlot;
  name: string;
  value: string;
  glosses: string[];
}

/** The type the type item's picture shows: the type, or the nearest type when none fits (DF6), as the value names. */
export const typePicture = (id: IdentityResult): string => id.archetype.primary ?? id.nearest;

/**
 * Type, city, scale, complexity and comparison, in screen order (DF22). `_repo` (`owner/name`) is no longer read:
 * since DF4 the comparison heading says 「이 저장소는」 (This repository).
 * The type item's value is a type name, the nearest one when none fits (DF6). Its lines follow the poster Type cell's
 * rule (diff DF25, DF28, DF39): a classified type has one line, its structure sentence (COPY §6), since a closeness
 * line would repeat the value; when none fits, one line too, the nearest type's shape with a degree word (조금, 꽤,
 * 상당히) and without the type's name, which the value already says, and no similarity percent. DF39 dropped the
 * unique-shape line (DF7), which read against the value. There is no next-type line (DF7).
 * The complexity item is the poster's Complexity cell on screen (DF22): its value is the G as a whole number with the
 * stations and lines of the network G counted (DF40, `parts` S and L), and its gloss the sign line against the
 * nearest metro (`complexitySign`, diff DF5). The comparison item's value is the heading against the nearest city; it
 * has no gloss, and the view draws its row of drawings and source line.
 */
export function identityCard(id: IdentityResult, c: ScreenCopy, _repo?: string): CardItem[] {
  const primary = id.archetype.primary;
  const typeGlosses = primary ? [c.identity.typeGloss(primary, id.archetype.secondary)] : [c.identity.closeToShape(id.nearest, id.degree)];
  const cx = id.complexity;
  return [
    { slot: 'type', name: c.identity.type, value: primary ? id.combined : id.nearest, glosses: typeGlosses.filter(Boolean) },
    { slot: 'urban', name: c.identity.urban, value: id.urban, glosses: [c.identity.urbanGloss(id.urban)].filter(Boolean) },
    { slot: 'scale', name: c.identity.scale, value: id.scale, glosses: [c.identity.scaleGloss(id.scale)].filter(Boolean) },
    { slot: 'complexity', name: c.identity.complexity, value: c.identity.score(cx.g, cx.parts.S, cx.parts.L), glosses: [c.identity.sign(cx.nearest, complexitySign(cx.g, cityG(cx.nearest), cx.relation))] },
    { slot: 'comparison', name: c.identity.complexity, value: c.identity.compare(cx.nearest, cx.relation), glosses: [] },
  ];
}

/** DF4: the comparison cities of the complexity row, simplest first, split at this repository's map. */
export interface ComplexityRow {
  /** Left of the map: cities whose G is at most the repository's. */
  simpler: CityId[];
  /** Right of the map: cities whose G is above it. */
  more: CityId[];
}

/**
 * The four comparison cities nearest the repository's G in G order: two simpler on the left and two more complex on
 * the right, and at the ends of the range the other side gives the rest, so the row always holds four (one simpler
 * city: 1 and 3; under the simplest city: 0 and 4; over the most complex: 4 and 0). A G equal to a city's counts as
 * simpler, as `stripBefore` counts; a G that is not a number stands before every city.
 */
export function complexityRow(g: number, rows: readonly CityRow[] = CITY_ROWS): ComplexityRow {
  const sorted = [...rows].sort((a, b) => a.g - b.g);
  const at = sorted.filter((r) => r.g <= g).length;
  const start = Math.max(0, Math.min(at - 2, sorted.length - 4));
  const four = sorted.slice(start, start + 4);
  return { simpler: four.filter((r) => r.g <= g).map((r) => r.id), more: four.filter((r) => !(r.g <= g)).map((r) => r.id) };
}

/**
 * How many strip cards stand left of the repository's mark (Figma 153:1876 puts the mark between two cards): the
 * cards whose G is at most the repository's G (`stripG` in strip order, simplest first). Under the first card's G
 * the mark stands before every card, at or over the last card's G after every card. The poster's continuous
 * `position` falls between the same two cards' centres up to the cards' small spacing error (SYSTEM §4-6 v3).
 */
export function stripBefore(g: number, stripG: readonly number[]): number {
  return stripG.filter((cardG) => cardG <= g).length;
}
