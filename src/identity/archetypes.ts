// Network Archetype, Urban Structure and Network Scale (input doc §25, §27).
import type { Fingerprint, Trait } from './fingerprint';
import { ARCHETYPE_TRAITS } from './fingerprint';

export const ARCHETYPES = ['Hub City', 'Linear Town', 'Loop Network', 'Grid City', 'Modular Metropolis', 'Branching City'] as const;
export type Archetype = (typeof ARCHETYPES)[number];
export type UrbanStructure = 'Single City' | 'Metropolitan Area' | 'Intercity Network' | 'Archipelago';
export type NetworkScale = 'Village' | 'Town' | 'City' | 'Metropolis';

export type Prototype = Record<Trait, number>;

export interface ArchetypeResult {
  /** null = Unclassified. */
  primary: Archetype | null;
  secondary: Archetype | null;
  /** Weighted Euclidean distance to each prototype, nearest first. */
  distances: { archetype: Archetype; distance: number }[];
}

export interface ClassifierSettings {
  prototypes: Record<Archetype, Prototype>;
  weights: Partial<Record<Trait, number>>;
  /** Second type is named when its distance is within this ratio of the first. */
  secondaryRatio: number;
  /** Beyond this distance to every prototype the repository is Unclassified. */
  unclassifiedDistance: number;
}

export function distance(x: Fingerprint, p: Prototype, weights: Partial<Record<Trait, number>>): number {
  let s = 0;
  for (const t of ARCHETYPE_TRAITS) s += (weights[t] ?? 1) * (x[t] - p[t]) ** 2;
  return Math.sqrt(s);
}

/** Prototype classification (§27.2, §27.3). Distances are not probabilities and say nothing about quality. */
export function classifyArchetype(x: Fingerprint, cfg: ClassifierSettings): ArchetypeResult {
  const distances = ARCHETYPES.map((a) => ({ archetype: a, distance: distance(x, cfg.prototypes[a], cfg.weights) })).sort(
    (a, b) => a.distance - b.distance || ARCHETYPES.indexOf(a.archetype) - ARCHETYPES.indexOf(b.archetype),
  );
  const [first, second] = distances;
  if (first.distance > cfg.unclassifiedDistance) return { primary: null, secondary: null, distances };
  const secondary = second.distance <= cfg.secondaryRatio * first.distance && second.distance <= cfg.unclassifiedDistance ? second.archetype : null;
  return { primary: first.archetype, secondary, distances };
}

/** Below this similarity (0-100) the nearest type is a weak match and the card names the second type too (OPEN YT-4, provisional). */
export const WEAK_SIMILARITY = 30;

/**
 * Formula A of RISKS K6 (SYSTEM §4-5): max(0, 100 × (1 − d / (2 × unclassified distance))), rounded to a whole
 * percent as the card shows it (COPY §4). 100 at distance 0, 50 at the unclassified distance, 0 at twice that.
 */
export function similarityOf(distance: number, unclassifiedDistance: number): number {
  return Math.round(Math.max(0, 100 * (1 - distance / (2 * unclassifiedDistance))));
}

/** The nearest type of a repository, Unclassified or not (PRD R17): never empty, as the Identity card needs it. */
export interface NearestMatch {
  nearest: Archetype;
  /** The type after the nearest; the card names it on a weak match. */
  second: Archetype;
  /** Distance to the nearest type. */
  distance: number;
  /** Formula A similarity to the nearest type, a whole percent 0-100. */
  similarity: number;
  /** Similarity below the weak threshold. Only an Unclassified repository can be weak (similarity 50 or more is classified). */
  weak: boolean;
}

/** Nearest and second type from the sorted distances of `classifyArchetype`. */
export function nearestMatch(distances: ArchetypeResult['distances'], unclassifiedDistance: number, weakSimilarity = WEAK_SIMILARITY): NearestMatch {
  const [first, second] = distances;
  const similarity = similarityOf(first.distance, unclassifiedDistance);
  return { nearest: first.archetype, second: second.archetype, distance: first.distance, similarity, weak: similarity < weakSimilarity };
}

const NOUN: Record<Archetype, string> = {
  'Hub City': 'Hub',
  'Linear Town': 'Line',
  'Loop Network': 'Loop',
  'Grid City': 'Grid',
  'Modular Metropolis': 'Metropolis',
  'Branching City': 'Tree',
};
const ADJECTIVE: Record<Archetype, string> = {
  'Hub City': 'Centralized',
  'Linear Town': 'Linear',
  'Loop Network': 'Looping',
  'Grid City': 'Gridded',
  'Modular Metropolis': 'Modular',
  'Branching City': 'Branching',
};

/** Combined identity (§25.2): "The Modular Hub" = secondary adjective + primary noun. */
export function combinedName(r: ArchetypeResult): string {
  if (!r.primary) return 'Unclassified';
  if (!r.secondary) return r.primary;
  return `The ${ADJECTIVE[r.secondary]} ${NOUN[r.primary]}`;
}

export function networkScale(files: number): NetworkScale {
  if (files < 50) return 'Village';
  if (files < 300) return 'Town';
  if (files < 1500) return 'City';
  return 'Metropolis';
}

/** When one city is a Metropolitan Area (v1-metro-poc MC2, OPEN W2): input doc §25.1 names the signs but no numbers. */
export interface MetropolitanThresholds {
  /** Fewest lines of the city. */
  minLines: number;
  /** Share of the other lines the centre line touches, at least. */
  centreShare: number;
  /** Mean lines the other lines touch, at most this share of the centre's count. */
  peripheryRatio: number;
}

/** The v1 values (v1-metro-poc MC2), kept: on the four fixtures they give Single City to ky and express, Metropolitan Area to hono and vite. */
export const DEFAULT_METROPOLITAN: MetropolitanThresholds = Object.freeze({ minLines: 4, centreShare: 0.6, peripheryRatio: 0.5 });

/**
 * Urban Structure (§25.1). Several cities: Archipelago when no rail joins them, else Intercity Network.
 * One city: Metropolitan Area when it has 4 lines or more, one line touches at least 60% of the others,
 * and the other lines touch on average at most half as many lines as that centre (a centre with a
 * periphery, not a mesh where every line meets every other). The three numbers are `metro`.
 */
export function urbanStructure(
  cities: number,
  intercityLinks: number,
  linePairs: [string, string][],
  lines: string[],
  metro: MetropolitanThresholds = DEFAULT_METROPOLITAN,
): UrbanStructure {
  if (cities >= 2) return intercityLinks === 0 ? 'Archipelago' : 'Intercity Network';
  if (lines.length >= metro.minLines) {
    const touched = new Map<string, Set<string>>();
    for (const [a, b] of linePairs) {
      if (!touched.has(a)) touched.set(a, new Set());
      if (!touched.has(b)) touched.set(b, new Set());
      touched.get(a)!.add(b);
      touched.get(b)!.add(a);
    }
    const degree = lines.map((l) => touched.get(l)?.size ?? 0);
    const best = Math.max(0, ...degree);
    const centre = degree.indexOf(best);
    const others = degree.filter((_, i) => i !== centre);
    const mean = others.reduce((s, d) => s + d, 0) / Math.max(1, others.length);
    if (best >= metro.centreShare * (lines.length - 1) && mean <= metro.peripheryRatio * best) return 'Metropolitan Area';
  }
  return 'Single City';
}

/** Initial layout for each archetype (§25.2 배치 후보). Unclassified keeps the radial start. */
export function placementFor(primary: Archetype | null): 'radial' | 'linear' | 'loop' | 'grid' | 'regions' | 'tree' {
  switch (primary) {
    case 'Linear Town':
      return 'linear';
    case 'Loop Network':
      return 'loop';
    case 'Grid City':
      return 'grid';
    case 'Modular Metropolis':
      return 'regions';
    case 'Branching City':
      return 'tree';
    default:
      return 'radial';
  }
}
