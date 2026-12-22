// The comparison score G (PRD R17, SYSTEM §4-10): one formula for a repository's network and for a real metro.

/**
 * What G is made of (SYSTEM §1 ComplexityResult.parts). S stations, L lines, K line pairs joined by a
 * transfer, E pairs of distinct stations next to each other on a line, P connected components, C = E − S + P.
 */
export interface ComplexityParts {
  S: number;
  L: number;
  K: number;
  E: number;
  P: number;
  C: number;
}

/** G = (S × L × (1 + K) × (1 + C))^¼. A network with no station or no line scores 0. */
export function gScore(p: Pick<ComplexityParts, 'S' | 'L' | 'K' | 'C'>): number {
  return Math.pow(p.S * p.L * (1 + p.K) * (1 + p.C), 1 / 4);
}
