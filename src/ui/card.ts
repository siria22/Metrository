// Texts of the SC2 Identity card (IA SC2.7): four items, each a name, a value and gloss lines, from the M4 result.
import type { ScreenCopy } from '../design/copy';
import type { IdentityResult } from '../identity';

export type CardSlot = 'type' | 'urban' | 'scale' | 'complexity';

export interface CardItem {
  slot: CardSlot;
  name: string;
  value: string;
  glosses: string[];
}

/**
 * Type, city, scale and complexity, in that order. An unclassified type shows 「미분류」 with the nearest type
 * and its similarity, and on a weak match the next type (PRD AC4-1, SYSTEM §4-5, OPEN W6).
 */
export function identityCard(id: IdentityResult, c: ScreenCopy): CardItem[] {
  const primary = id.archetype.primary;
  const typeGlosses = primary
    ? [c.identity.typeGloss(primary, id.archetype.secondary)]
    : [c.identity.nearest(id.nearest, id.similarity), ...(id.weak ? [c.identity.weak(id.second)] : [])];
  return [
    { slot: 'type', name: c.identity.type, value: primary ? id.combined : c.identity.unclassified, glosses: typeGlosses.filter(Boolean) },
    { slot: 'urban', name: c.identity.urban, value: id.urban, glosses: [c.identity.urbanGloss(id.urban)].filter(Boolean) },
    { slot: 'scale', name: c.identity.scale, value: id.scale, glosses: [c.identity.scaleGloss(id.scale)].filter(Boolean) },
    { slot: 'complexity', name: c.identity.complexity, value: c.identity.complexityValue(id.ncs), glosses: [] },
  ];
}
