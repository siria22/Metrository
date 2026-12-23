import { graphStructure } from './metrics';
import { identify, structureOf } from '../identity';
import { placementFor } from '../identity/archetypes';
import { DEFAULT_CONFIG, type MetroConfig } from '../ir/config';
import type { RawGraph } from '../ir/types';
import { normalizePath } from '../ir/util';
import { aggregateModules } from './aggregate';
import { clusterCities } from './cluster';
import type { MetroResult } from './generate';
import { layoutNetwork } from './layout';
import { buildNetwork } from './network';
import { preprocess } from './preprocess';
import { reduceDependencies } from './reduce';
import { mapFrame, renderSvg, type MapFrame } from '../render/render';
import { applyPreset, presetOf } from './preset';
import { graphCentrality, scoreFiles } from './score';
import { selectStations } from './select';
import type { WarmStart } from './warm';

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

/** Stages up to scoring: everything station selection reads. */
export type EngineScope = Pick<MetroResult, 'clean' | 'centrality' | 'structure' | 'modules' | 'clustered' | 'scored'>;
/** Stages up to the metro network: enough to count stations and measure NCS, without layout. */
export type EnginePlan = EngineScope & Pick<MetroResult, 'selected' | 'reduced' | 'network'>;

export interface Engine {
  /** `warm`: a growth snapshot's continuation from its neighbour (SYSTEM §4-7); the main map passes none. */
  run(raw: RawGraph, config: MetroConfig, warm?: WarmStart): MetroResult;
  /** Runs preprocess through score with the same stage cache. Never throws a selection error. */
  scope(raw: RawGraph, config: MetroConfig): EngineScope;
  /** Runs preprocess through network with the same stage cache. */
  plan(raw: RawGraph, config: MetroConfig): EnginePlan;
  /** How many times each stage actually ran (cache hits do not count). */
  readonly counts: Record<StageName, number>;
}

const zero = () => Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<StageName, number>;

export interface EngineOptions {
  /**
   * Map image frames (diff DF9): each run's image keeps the size of the repository's default-line map, enlarged by
   * `FRAME_MARGIN`. Default on; the growth series turns it off, so snapshots keep their own size.
   */
  frames?: boolean;
}

/** Frames kept per engine, most recent last; older ones are made again when needed. */
const FRAME_CACHE = 16;

/**
 * Runs the pipeline and remembers each stage's last result under a key made of its input keys and
 * its own config section (input doc §36). A changed setting reruns only that stage and what follows.
 */
export function createEngine(options: EngineOptions = {}): Engine {
  const frames = options.frames ?? true;
  const frameCache = new Map<string, MapFrame>();
  const memo = new Map<string, { key: string; value: unknown }>();
  const counts = zero();
  const timings = zero();
  const rawIds = new WeakMap<RawGraph, number>();
  let nextRaw = 1;
  const warmIds = new WeakMap<WarmStart, number>();
  let nextWarm = 1;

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

  const j = JSON.stringify;

  // `slot` prefixes the slots of the stages a line count changes (cluster on), so a frame's default-line run (diff DF9)
  // keeps its own results and leaves the drawn map's cache warm; the stages before clustering share theirs.
  const front = (raw: RawGraph, config: MetroConfig, warm?: WarmStart, slot = '') => {
    if (!rawIds.has(raw)) rawIds.set(raw, nextRaw++);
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
    if (warm && !warmIds.has(warm)) warmIds.set(warm, nextWarm++);
    // A warm start changes cities, then selection and layout: everything from clustering on.
    const kCluster = `${kAgg}|${j(config.clustering)}${warm ? `|warm:${warmIds.get(warm)}` : ''}`;
    const clustered = stage('cluster', `${slot}cluster`, kCluster, () => clusterCities(modules, clean, config.clustering, warm?.cities));
    const kScore = `${kCluster}|${kCentral}|${j(sc)}`;
    const scored = stage('score', `${slot}score`, kScore, () => scoreFiles(clean, clustered, sc, centrality));
    return { kStructure, kCluster, kScore, clean, centrality, structure, modules, clustered, scored };
  };

  const middle = (f: ReturnType<typeof front>, config: MetroConfig, warm?: WarmStart, slot = '') => {
    const { clean, modules, clustered, scored } = f;
    const kSelect = `${f.kScore}|${j(config.selection)}`;
    const selected = stage('select', `${slot}select`, kSelect, () => selectStations(clean, clustered, scored, config.selection, warm && new Set(warm.selected)));
    const kReduce = `${kSelect}|${j(config.reduction)}`;
    const reduced = stage('reduce', `${slot}reduce`, kReduce, () => reduceDependencies(clean, modules, clustered, selected, config.reduction));
    const kNet = `${kReduce}|${j(config.network)}`;
    const network = stage('network', `${slot}network`, kNet, () => buildNetwork(clean, clustered, scored, selected, reduced, config.network));
    return { kNet, selected, reduced, network };
  };

  const scope = (raw: RawGraph, config: MetroConfig): EngineScope => {
    const { clean, centrality, structure, modules, clustered, scored } = front(raw, config);
    return { clean, centrality, structure: structure.metrics, modules, clustered, scored };
  };

  const plan = (raw: RawGraph, config: MetroConfig): EnginePlan => {
    const f = front(raw, config);
    const { selected, reduced, network } = middle(f, config);
    return { ...scope(raw, config), selected, reduced, network };
  };

  /**
   * The map image frame of a run (diff DF9): made from the layout the same settings give at the default line count
   * (and the default city cap), once per repository and those settings, and kept in `frameCache`. The run's own
   * layout serves when its line count is the default; otherwise the default-line layout runs once more in its own
   * slots. Linear Town keeps the image at its drawing's size (null), and so does a settings mix that cannot draw.
   */
  const frameOf = (raw: RawGraph, config: MetroConfig, layoutCfg: MetroConfig['layout'], own: () => MapFrame): MapFrame | null => {
    if (!frames || layoutCfg.strategy === 'linear') return null;
    const d = DEFAULT_CONFIG.clustering;
    const fcfg = applyPreset(config, { ...presetOf(config), maxLines: d.maxLines, maxCities: d.maxCities });
    const { render, compression: _compression, ...stages } = fcfg;
    const key = `${rawIds.get(raw)}|${j(stages)}|${j(layoutCfg)}|${render.showLabels}|${render.showLegend}`;
    const hit = frameCache.get(key);
    if (hit) return hit;
    const same = j(presetOf(fcfg)) === j(presetOf(config));
    let frame: MapFrame;
    try {
      if (same) frame = own();
      else {
        const f = front(raw, fcfg, undefined, 'frame:');
        const { kNet, reduced, network } = middle(f, fcfg, undefined, 'frame:');
        const kLayout = `${kNet}|${j(layoutCfg)}|${render.showLabels}`;
        const layout = stage('layout', 'frame:layout', kLayout, () => layoutNetwork(network, layoutCfg, render.showLabels));
        frame = mapFrame(layout, render, reduced.report);
      }
    } catch {
      return null;
    }
    frameCache.set(key, frame);
    if (frameCache.size > FRAME_CACHE) frameCache.delete(frameCache.keys().next().value!);
    return frame;
  };

  const run = (raw: RawGraph, config: MetroConfig, warm?: WarmStart): MetroResult => {
    const f = front(raw, config, warm);
    const { kStructure, kCluster, clean, centrality, structure, modules, clustered, scored } = f;
    const { kNet, selected, reduced, network } = middle(f, config, warm);
    const kIdentity = `${kStructure}|${kCluster}|${j(config.identity)}`;
    const identity = stage('identity', 'identity', kIdentity, () => identify(clean, structure, clustered, config.identity));
    // 'auto' takes the archetype's placement; the resolved choice is part of the key.
    const layoutCfg = config.layout.strategy === 'auto' ? { ...config.layout, strategy: placementFor(identity.archetype.primary) } : config.layout;
    const kLayout = `${kNet}|${j(layoutCfg)}|${config.render.showLabels}`;
    const layout = stage('layout', 'layout', kLayout, () => layoutNetwork(network, layoutCfg, config.render.showLabels, warm?.positions));
    // A growth snapshot (warm start) keeps its own size; so do the stage timings of the drawn map.
    const kept = { ...timings };
    const frame = warm ? null : frameOf(raw, config, layoutCfg, () => mapFrame(layout, config.render, reduced.report));
    Object.assign(timings, kept);
    const kRender = `${kLayout}|${j(config.render)}|${frame ? `${frame.width}x${frame.height}` : '-'}`;
    const svg = stage('render', 'render', kRender, () => renderSvg(layout, config.render, reduced.report, { frame }));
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
      frame,
      svg,
      timings: { ...timings },
    };
  };

  return { run, scope, plan, counts };
}
