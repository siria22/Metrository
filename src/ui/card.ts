// Texts of the SC2 identity card (IA SC2.6 to SC2.9, Figma 아이덴티티 카드 173:4505): four items, each a name, a
// value and gloss lines, from the M4 result. v3 (S29): no numbers in the type, city and scale items (PRD R13 to R15,
// AC3-1); the complexity item is the comparison with real metros over a row of four city drawings around this
// repository's map (R16, R19, R20, AC3-2, ledger diff DF4).
import type { ScreenCopy } from '../design/copy';
import { CITY_ROWS, type CityId, type CityRow, type IdentityResult } from '../identity';

export type CardSlot = 'type' | 'urban' | 'scale' | 'complexity';

export interface CardItem {
  slot: CardSlot;
  name: string;
  value: string;
  glosses: string[];
}

/** The type the type item's picture shows: the type, or the nearest type when none fits (DF6), as the value names. */
export const typePicture = (id: IdentityResult): string => id.archetype.primary ?? id.nearest;

/**
 * Type, city, scale and complexity, in that order. `_repo` (`owner/name`) is no longer read: since DF4 the
 * complexity heading says 「이 저장소는」 (This repository).
 * The type item's value is a type name, the nearest one when none fits (DF6). Its first line is the type's Korean
 * gloss (COPY §6), or the unique-shape sentence when none fits (DF7); the second names the nearest type with a degree
 * word (조금, 꽤, 상당히) and no similarity percent. There is no next-type line (DF7). The complexity item's value is
 * the comparison heading and its gloss the G line; its row of drawings and source line are drawn by the view.
 */
export function identityCard(id: IdentityResult, c: ScreenCopy, _repo?: string): CardItem[] {
  const primary = id.archetype.primary;
  const typeGlosses = [primary ? c.identity.typeGloss(primary, id.archetype.secondary) : c.identity.unique, c.identity.closeTo(id.nearest, id.degree)];
  return [
    { slot: 'type', name: c.identity.type, value: primary ? id.combined : id.nearest, glosses: typeGlosses.filter(Boolean) },
    { slot: 'urban', name: c.identity.urban, value: id.urban, glosses: [c.identity.urbanGloss(id.urban)].filter(Boolean) },
    { slot: 'scale', name: c.identity.scale, value: id.scale, glosses: [c.identity.scaleGloss(id.scale)].filter(Boolean) },
    { slot: 'complexity', name: c.identity.complexity, value: c.identity.compare(id.complexity.nearest, id.complexity.relation), glosses: [c.identity.score(id.complexity.g)] },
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
