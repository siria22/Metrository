// Prototype calibration from synthetic families (input doc §29 Phase A). scripts/calibrate.ts writes the result.
import { graphStructure } from '../pipeline/metrics';
import { DEFAULT_CONFIG } from '../ir/config';
import type { CleanGraph, RawGraph } from '../ir/types';
import { preprocess } from '../pipeline/preprocess';
import { family, type FamilyKind } from '../synthetic/graphs';
import { ARCHETYPES, distance, type Archetype, type Prototype } from './archetypes';
import { ARCHETYPE_TRAITS, fingerprint, TRAITS, type Fingerprint } from './fingerprint';

export const FAMILY_ARCHETYPE: Record<FamilyKind, Archetype> = {
  star: 'Hub City',
  path: 'Linear Town',
  cycle: 'Loop Network',
  grid: 'Grid City',
  sbm: 'Modular Metropolis',
  caveman: 'Modular Metropolis',
  tree: 'Branching City',
};

export const CALIBRATION = { seeds: [1, 2, 3], sizes: [150, 400, 1000] };
/** Seeds and sizes never used for calibration. */
export const HOLDOUT = { seeds: [11, 12, 13, 14], sizes: [250, 700, 1800] };

export function cleanFingerprint(clean: CleanGraph): Fingerprint {
  const idx = new Map(clean.files.map((f, i) => [f.id, i]));
  const pairs = clean.edges.map((e) => [idx.get(e.source)!, idx.get(e.target)!] as [number, number]);
  return fingerprint(clean.files.length, pairs, graphStructure(clean), clean.files.length + clean.isolated.length);
}

export function rawFingerprint(raw: RawGraph): Fingerprint {
  return cleanFingerprint(preprocess(raw, DEFAULT_CONFIG.preprocess));
}

export interface Calibration {
  prototypes: Record<Archetype, Prototype>;
  /** Largest distance from a calibration graph to its own prototype. */
  maxOwnDistance: number;
  /** Smallest distance between two prototypes. */
  minPrototypeGap: number;
}

export function calibrate(): Calibration {
  const sums = new Map<Archetype, { fp: Fingerprint; n: number }>();
  const samples: [Archetype, Fingerprint][] = [];
  for (const kind of Object.keys(FAMILY_ARCHETYPE) as FamilyKind[])
    for (const n of CALIBRATION.sizes)
      for (const seed of CALIBRATION.seeds) {
        const a = FAMILY_ARCHETYPE[kind];
        const fp = rawFingerprint(family(kind, n, seed));
        samples.push([a, fp]);
        const acc = sums.get(a) ?? { fp: Object.fromEntries(TRAITS.map((t) => [t, 0])) as Fingerprint, n: 0 };
        for (const t of TRAITS) acc.fp[t] += fp[t];
        acc.n++;
        sums.set(a, acc);
      }
  const prototypes = Object.fromEntries(
    ARCHETYPES.map((a) => {
      const acc = sums.get(a)!;
      return [a, Object.fromEntries(TRAITS.map((t) => [t, Math.round((acc.fp[t] / acc.n) * 10) / 10])) as Prototype];
    }),
  ) as Record<Archetype, Prototype>;
  const maxOwnDistance = Math.max(...samples.map(([a, fp]) => distance(fp, prototypes[a], {})));
  let minPrototypeGap = Infinity;
  for (const a of ARCHETYPES) for (const b of ARCHETYPES) if (a < b) minPrototypeGap = Math.min(minPrototypeGap, distance(prototypes[a], prototypes[b], {}));
  return { prototypes, maxOwnDistance, minPrototypeGap };
}

export { ARCHETYPE_TRAITS };
