import type { MetroConfig } from '../ir/config';
import type {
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
import { aggregateModules } from './aggregate';
import { clusterModules } from './cluster';
import { layoutNetwork } from './layout';
import { buildNetwork } from './network';
import { preprocess } from './preprocess';
import { reduceDependencies } from './reduce';
import { renderSvg } from './render';
import { scoreFiles } from './score';
import { selectStations } from './select';

export interface MetroResult {
  clean: CleanGraph;
  modules: ModuleGraph;
  clustered: ClusteredGraph;
  scored: ScoredGraph;
  selected: SelectedGraph;
  reduced: ReducedGraph;
  network: MetroNetwork;
  layout: MetroLayout;
  svg: string;
}

/** Runs every stage after preprocessing. Each stage only reads earlier results. */
export function generateFromClean(clean: CleanGraph, config: MetroConfig): MetroResult {
  const modules = aggregateModules(clean, config.aggregation);
  const clustered = clusterModules(modules, config.clustering);
  const scored = scoreFiles(clean, clustered, config.scoring);
  const selected = selectStations(clean, clustered, scored, config.selection);
  const reduced = reduceDependencies(clean, modules, clustered, selected, config.reduction);
  const network = buildNetwork(clean, clustered, scored, selected, reduced, config.network);
  const layout = layoutNetwork(network, config.layout, config.render.showLabels);
  const svg = renderSvg(layout, config.render, reduced.report);
  return { clean, modules, clustered, scored, selected, reduced, network, layout, svg };
}

export function generate(raw: RawGraph, config: MetroConfig): MetroResult {
  return generateFromClean(preprocess(raw, config.preprocess), config);
}
