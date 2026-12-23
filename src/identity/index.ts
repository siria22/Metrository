// Repository identity: fingerprint, archetype, urban structure and scale, kept apart as §25 asks.
import { representationMetrics, type StructuralMetrics } from '../pipeline/metrics';
import type { IdentityConfig } from '../ir/config';
import type { CleanGraph, ClusteredGraph, MetroNetwork } from '../ir/types';
import { pairKey } from '../ir/util';
import {
  classifyArchetype,
  combinedName,
  nearestMatch,
  networkScale,
  urbanStructure,
  type ArchetypeResult,
  type NearestMatch,
  type NetworkScale,
  type UrbanStructure,
} from './archetypes';
import type { ComplexityResult } from './complexity';
import { degreeOf, type Degree } from './degree';
import { fingerprint, type Fingerprint } from './fingerprint';
import { PROTOTYPES } from './prototypes';

// v3 (SYSTEM §4-5, §4-10): the degree word of the Type cell, and the comparison score G against real metros.
export { CITY_ROWS, CITY_SOURCES, type CityId, type CityRow, type CitySource, type CitySourceId } from './cities';
export {
  cityG,
  cityRelation,
  complexitySign,
  SAME_G,
  type ComplexitySign,
  complexityOf,
  complexityParts,
  nearestCity,
  repositoryComplexity,
  stripPosition,
  uncappedConfig,
  uncappedNetwork,
  type CityRelation,
  type ComplexityResult,
  type CountedNetwork,
  type NetworkPlanner,
} from './complexity';
export { DEGREE_FROM, DEGREES, degreeOf, type Degree } from './degree';
export { gScore, type ComplexityParts } from './gscore';

/** Graph-only part: does not change with lines, stations or layout. */
export interface StructureResult {
  metrics: StructuralMetrics;
  fingerprint: Fingerprint;
}

/**
 * What M4 computes from the graph and the cities. `archetype.primary` stays null for Unclassified (the layout
 * placement reads it); `nearest`, `second`, `distance`, `similarity` and `weak` are set for every repository.
 */
export interface RepositoryIdentity extends NearestMatch {
  fingerprint: Fingerprint;
  archetype: ArchetypeResult;
  /** "The Modular Hub", a single archetype name, or "Unclassified". */
  combined: string;
  urban: UrbanStructure;
  scale: NetworkScale;
}

/**
 * SYSTEM §1 IdentityResult: the identity plus the complexity score of the drawn network, and (v3) the degree word of
 * the Type cell and the repository's G against real metros. All the Identity card and the poster cells show.
 */
export interface IdentityResult extends RepositoryIdentity {
  /** Network complexity score (NCS) of the drawn network, 0-100. */
  ncs: number;
  /** How close the nearest type is, from `similarity` (SYSTEM §4-5 v3). */
  degree: Degree;
  /** G of the uncapped network (diff DF30), its nearest city and relation, and its place on the strip (SYSTEM §4-10). */
  complexity: ComplexityResult;
}

/**
 * The IdentityResult of one engine run (`MetroResult` fits the first argument). `complexity` is counted apart, on
 * the uncapped network with the strip's G (`repositoryComplexity`, diff DF30), because the drawn map's settings and
 * drawing budgets must not change it.
 */
export function identityResult(res: { identity: RepositoryIdentity; network: MetroNetwork }, complexity: ComplexityResult): IdentityResult {
  return { ...res.identity, ncs: representationMetrics(res.network).ncs, degree: degreeOf(res.identity.similarity), complexity };
}

export function structureOf(clean: CleanGraph, metrics: StructuralMetrics): StructureResult {
  const idx = new Map(clean.files.map((f, i) => [f.id, i]));
  const pairs = clean.edges.map((e) => [idx.get(e.source)!, idx.get(e.target)!] as [number, number]);
  return { metrics, fingerprint: fingerprint(clean.files.length, pairs, metrics, clean.files.length + clean.isolated.length) };
}

export function identify(clean: CleanGraph, structure: StructureResult, clustered: ClusteredGraph, cfg: IdentityConfig): RepositoryIdentity {
  const archetype = classifyArchetype(structure.fingerprint, {
    prototypes: PROTOTYPES,
    weights: cfg.weights,
    secondaryRatio: cfg.secondaryRatio,
    unclassifiedDistance: cfg.unclassifiedDistance,
  });
  const cityOf = new Map(clustered.lines.map((l) => [l.id, l.city]));
  const pairs = new Map<string, [string, string]>();
  let intercity = 0;
  for (const e of clean.edges) {
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la === lb) continue;
    if (cityOf.get(la) !== cityOf.get(lb)) intercity++;
    else pairs.set(pairKey(la, lb), [la, lb]);
  }
  return {
    fingerprint: structure.fingerprint,
    archetype,
    combined: combinedName(archetype),
    ...nearestMatch(archetype.distances, cfg.unclassifiedDistance, cfg.weakSimilarity),
    urban: urbanStructure(
      clustered.cities.length,
      intercity,
      [...pairs.values()],
      clustered.lines.map((l) => l.id),
      cfg.metropolitan,
    ),
    scale: networkScale(clean.files.length + clean.isolated.length),
  };
}
