// Texts of the SC2 identity card (IA SC2.6 to SC2.9, Figma 아이덴티티 카드 173:4505): four items, each a name, a
// value and gloss lines, from the M4 result. v3 (S29): no numbers in the type, city and scale items (PRD R13 to R15,
// AC3-1); the complexity item is the comparison with real metros over the strip of made-up maps (R16, R19, R20, AC3-2).
import type { ScreenCopy } from '../design/copy';
import type { IdentityResult } from '../identity';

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
 * Type, city, scale and complexity, in that order. `repo` is `owner/name`, the subject of the comparison sentence.
 * The type item's value is a type name, the nearest one when none fits (DF6). Its first line is the type's Korean
 * gloss (COPY §6), or the unique-shape sentence when none fits (DF7); the second names the nearest type with a degree
 * word (조금, 꽤, 상당히) and no similarity percent. There is no next-type line (DF7). The complexity
 * item's value is the comparison sentence; its strip, caption and source line are drawn by the view.
 */
export function identityCard(id: IdentityResult, c: ScreenCopy, repo: string): CardItem[] {
  const primary = id.archetype.primary;
  const typeGlosses = [primary ? c.identity.typeGloss(primary, id.archetype.secondary) : c.identity.unique, c.identity.closeTo(id.nearest, id.degree)];
  return [
    { slot: 'type', name: c.identity.type, value: primary ? id.combined : id.nearest, glosses: typeGlosses.filter(Boolean) },
    { slot: 'urban', name: c.identity.urban, value: id.urban, glosses: [c.identity.urbanGloss(id.urban)].filter(Boolean) },
    { slot: 'scale', name: c.identity.scale, value: id.scale, glosses: [c.identity.scaleGloss(id.scale)].filter(Boolean) },
    { slot: 'complexity', name: c.identity.complexity, value: c.identity.compare(repo, id.complexity.nearest, id.complexity.relation), glosses: [] },
  ];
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
