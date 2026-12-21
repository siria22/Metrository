import type { StructuralMetrics } from '../analyze/metrics';
import type { RepositoryIdentity } from '../identity';
import type { MetroConfig } from '../ir/config';
import type {
  Centrality,
  CleanGraph,
  ClusteredGraph,
  MetroLayout,
  MetroNetwork,
  ModuleGraph,
  RawGraph,
  ReducedGraph,
  ScoredGraph,
  SelectedGraph,
} from '../ir/types';
import { createEngine, type StageName } from './engine';

export interface MetroResult {
  clean: CleanGraph;
  centrality: Centrality;
  /** Structural complexity of the clean graph (§23). */
  structure: StructuralMetrics;
  modules: ModuleGraph;
  clustered: ClusteredGraph;
  scored: ScoredGraph;
  selected: SelectedGraph;
  reduced: ReducedGraph;
  network: MetroNetwork;
  identity: RepositoryIdentity;
  layout: MetroLayout;
  svg: string;
  /** Milliseconds of each stage's latest computation. */
  timings: Record<StageName, number>;
}

/** Runs every stage once, without a cache shared across calls. */
export function generate(raw: RawGraph, config: MetroConfig): MetroResult {
  return createEngine().run(raw, config);
}
