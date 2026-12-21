import { graphStructure } from '../analyze/metrics';
import { identify, structureOf } from '../identity';
import { placementFor } from '../identity/archetypes';
import type { MetroConfig } from '../ir/config';
import type { RawGraph } from '../ir/types';
import { normalizePath } from '../ir/util';
import { aggregateModules } from './aggregate';
import { clusterCities } from './cluster';
import type { MetroResult } from './generate';
import { layoutNetwork } from './layout';
import { buildNetwork } from './network';
import { preprocess } from './preprocess';
import { reduceDependencies } from './reduce';
import { renderSvg } from './render';
import { graphCentrality, scoreFiles } from './score';
import { selectStations } from './select';

export type StageName =
  | 'preprocess'
  | 'centrality'
  | 'structure'
  | 'aggregate'
  | 'cluster'
  | 'score'
  | 'select'
  | 'reduce'
  | 'network'
  | 'identity'
  | 'layout'
  | 'render';

export const STAGES: StageName[] = [
  'preprocess',
  'centrality',
  'structure',
  'aggregate',
  'cluster',
  'score',
  'select',
  'reduce',
  'network',
  'identity',
  'layout',
  'render',
];

export interface Engine {
  run(raw: RawGraph, config: MetroConfig): MetroResult;
  /** How many times each stage actually ran (cache hits do not count). */
  readonly counts: Record<StageName, number>;
}

const zero = () => Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<StageName, number>;

/**
 * Runs the pipeline and remembers each stage's last result under a key made of its input keys and
 * its own config section (input doc §36). A changed setting reruns only that stage and what follows.
 */
export function createEngine(): Engine {
  const memo = new Map<string, { key: string; value: unknown }>();
  const counts = zero();
  const timings = zero();
  const rawIds = new WeakMap<RawGraph, number>();
  let nextRaw = 1;

  const stage = <T>(name: StageName, slot: string, key: string, fn: () => T): T => {
    const hit = memo.get(slot);
    if (hit && hit.key === key) return hit.value as T;
    const t0 = performance.now();
    const value = fn();
    timings[name] = performance.now() - t0;
    counts[name]++;
    memo.set(slot, { key, value });
    return value;
  };

  const run = (raw: RawGraph, config: MetroConfig): MetroResult => {
    if (!rawIds.has(raw)) rawIds.set(raw, nextRaw++);
    const j = JSON.stringify;
    const k0 = `${rawIds.get(raw)}|${j(config.preprocess)}`;
    const base = stage('preprocess', 'preprocess', k0, () => preprocess(raw, config.preprocess));
    // A pinned file in a dropped small group brings its group back; other pins never touch this stage.
    const isolated = new Set(base.isolated);
    const keep = config.selection.pinned.map((p) => normalizePath(p.trim())).filter((p) => isolated.has(p)).sort();
    const kc = keep.length ? `${k0}|keep:${j(keep)}` : k0;
    const clean = keep.length ? stage('preprocess', 'preprocess-keep', kc, () => preprocess(raw, config.preprocess, keep)) : base;

    const sc = config.scoring;
    const kCentral = `${kc}|${j([sc.pagerankDamping, sc.pagerankIterations, sc.betweennessExactLimit, sc.betweennessSamples])}`;
    const centrality = stage('centrality', 'centrality', kCentral, () => graphCentrality(clean, sc));
    const kStructure = `${kc}|structure`;
    const structure = stage('structure', 'structure', kStructure, () => structureOf(clean, graphStructure(clean)));
    const kAgg = `${kc}|${j(config.aggregation)}`;
    const modules = stage('aggregate', 'aggregate', kAgg, () => aggregateModules(clean, config.aggregation));
    const kCluster = `${kAgg}|${j(config.clustering)}`;
    const clustered = stage('cluster', 'cluster', kCluster, () => clusterCities(modules, clean, config.clustering));
    const kScore = `${kCluster}|${kCentral}|${j(sc)}`;
    const scored = stage('score', 'score', kScore, () => scoreFiles(clean, clustered, sc, centrality));
    const kSelect = `${kScore}|${j(config.selection)}`;
    const selected = stage('select', 'select', kSelect, () => selectStations(clean, clustered, scored, config.selection));
    const kReduce = `${kSelect}|${j(config.reduction)}`;
    const reduced = stage('reduce', 'reduce', kReduce, () => reduceDependencies(clean, modules, clustered, selected, config.reduction));
    const kNet = `${kReduce}|${j(config.network)}`;
    const network = stage('network', 'network', kNet, () => buildNetwork(clean, clustered, scored, selected, reduced, config.network));
    const kIdentity = `${kStructure}|${kCluster}|${j(config.identity)}`;
    const identity = stage('identity', 'identity', kIdentity, () => identify(clean, structure, clustered, config.identity));
    // 'auto' takes the archetype's placement; the resolved choice is part of the key.
    const layoutCfg = config.layout.strategy === 'auto' ? { ...config.layout, strategy: placementFor(identity.archetype.primary) } : config.layout;
    const kLayout = `${kNet}|${j(layoutCfg)}|${config.render.showLabels}`;
    const layout = stage('layout', 'layout', kLayout, () => layoutNetwork(network, layoutCfg, config.render.showLabels));
    const kRender = `${kLayout}|${kIdentity}|${j(config.render)}`;
    const svg = stage('render', 'render', kRender, () => renderSvg(layout, config.render, reduced.report, identity));
    return {
      clean,
      centrality,
      structure: structure.metrics,
      modules,
      clustered,
      scored,
      selected,
      reduced,
      network,
      identity,
      layout,
      svg,
      timings: { ...timings },
    };
  };

  return { run, counts };
}
