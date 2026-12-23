// One map from a graph already in memory: preset values, tree checks, automatic compression
// (SYSTEM §4-4) and the zero-station error (PRD R3). Nothing here collects; a preset switch reruns
// only engine stages over the same RawGraph.
import type { MetroConfig } from '../ir/config';
import type { RawGraph } from '../ir/types';
import type { Engine, EnginePlan } from './engine';
import type { MetroResult } from './generate';
import type { MapFrame } from '../render/render';
import { representationMetrics } from './metrics';
import { applyPreset, compressPreset, presetOf, type PresetValues } from './preset';
import { EMPTY_TREE, resolveTree, TreeCheckError, type TreeResolution, type TreeSelection } from './tree';

export interface CompressionNote {
  applied: boolean;
  /** Values the map was asked for. */
  from: PresetValues;
  /** Values the map was drawn with; equal to `from` when nothing was compressed. */
  to: PresetValues;
  /** NCS of the map drawn with `from`. */
  ncsBefore: number;
}

/** Why a map would have no station: no file of a supported language in scope, or every file excluded. */
export type EmptyMapCause = 'no-source' | 'all-excluded';

export class EmptyMapError extends Error {
  constructor(public code: EmptyMapCause) {
    super(code);
    this.name = 'EmptyMapError';
  }
}

export interface MapDraw {
  result: MetroResult;
  compression: CompressionNote;
  tree: TreeResolution;
  /**
   * The config the map was drawn with: compressed values and the pinned and excluded files of the tree.
   * For reading. Passed back in, its folder representatives would count as file includes; pass the
   * tree separately instead.
   */
  config: MetroConfig;
  /**
   * The repository's map image frame after this draw (diff DF18): the one the map was drawn in, or, for a map drawn
   * without a frame (Linear Town), the basis it was given. The next draw of the same repository passes it back.
   */
  frameBasis: MapFrame | null;
}

interface Settled {
  config: MetroConfig;
  tree: TreeResolution;
  plan: EnginePlan;
}

function settle(engine: Engine, raw: RawGraph, config: MetroConfig, tree: TreeSelection): Settled {
  const resolution = resolveTree(engine, raw, config, tree);
  const cfg: MetroConfig = { ...config, selection: { ...config.selection, pinned: resolution.pinned, excluded: resolution.excluded } };
  const plan = engine.plan(raw, cfg);
  if (plan.network.stations.length === 0) throw new EmptyMapError(plan.clean.files.length === 0 ? 'no-source' : 'all-excluded');
  return { config: cfg, tree: resolution, plan };
}

/**
 * Draws one map. The preset values come in through `config` (maxLines, maxCities, maxStations).
 * With `config.compression.auto` on and the map's NCS above the threshold, all three values are cut
 * to the ratio and the map is drawn once more; that happens once per call and never again on the
 * result. Throws TreeCheckError when the checks do not fit the cap, EmptyMapError for a map
 * without stations. `basis` is the repository's frame so far (the previous draw's `frameBasis`, diff DF18); a new
 * repository passes none, and its first map sets the frame.
 */
export function drawMap(engine: Engine, raw: RawGraph, config: MetroConfig, tree: TreeSelection = EMPTY_TREE, basis: MapFrame | null = null): MapDraw {
  const asked = applyPreset(config, presetOf(config));
  const from = presetOf(asked);
  const first = settle(engine, raw, asked, tree);
  const ncsBefore = representationMetrics(first.plan.network).ncs;

  let chosen = first;
  if (config.compression.auto && ncsBefore > config.compression.threshold) {
    try {
      chosen = settle(engine, raw, applyPreset(config, compressPreset(from, config.compression.ratio)), tree);
    } catch (e) {
      // The user's checks win over compression: keep the map drawn with the asked values.
      if (!(e instanceof TreeCheckError || e instanceof EmptyMapError)) throw e;
    }
  }
  const to = presetOf(chosen.config);
  const result = engine.run(raw, chosen.config, undefined, basis);
  return {
    result,
    compression: { applied: chosen !== first, from, to, ncsBefore },
    tree: chosen.tree,
    config: chosen.config,
    frameBasis: result.frame ?? basis,
  };
}
