import { DEFAULT_METROPOLITAN, WEAK_SIMILARITY, type MetropolitanThresholds } from '../identity/archetypes';
import { UNCLASSIFIED_DISTANCE } from '../identity/prototypes';

export interface PreprocessConfig {
  excludeSegments: string[];
  includeTests: boolean;
  includeGenerated: boolean;
  /** benchmarks, examples, docs and similar folders. Kept anyway when dropping them would leave almost nothing. */
  includeAuxiliary: boolean;
  includeConfig: boolean;
  /**
   * Isolated-element policy (input doc D-07, Sirius 2026-12-21): connected groups smaller than this
   * are left out unless they hold a pinned file. 1 keeps everything.
   */
  minComponentFiles: number;
}

export interface AggregationConfig {
  /** 'auto' picks the shallowest directory depth that yields enough modules. */
  depth: 'auto' | number;
  minModules: number;
  /** A module holding more than this share of all files is split one directory level deeper. */
  maxModuleShare: number;
}

export interface ClusteringConfig {
  maxLines: number;
  minLineFiles: number;
  seed: number;
  /** 'merge': modules join one by one, smallest first. 'louvain': modularity communities first, then the same capping. */
  method: 'merge' | 'louvain';
  /** Most cities a map may hold (input doc §28); never more than maxLines. */
  maxCities: number;
}

export interface ScoringConfig {
  pagerankDamping: number;
  pagerankIterations: number;
  /** Station importance: graph-only metrics, independent of lines. */
  weights: { pagerank: number; fanIn: number; fanOut: number; loc: number; betweenness: number };
  /** Transfer importance: needs the lines (and cities). */
  transferWeights: { cross: number; lines: number; ratio: number; cities: number };
  betweennessExactLimit: number;
  betweennessSamples: number;
}

export interface SelectionConfig {
  maxStations: number;
  minStationsPerLine: number;
  pinned: string[];
  excluded: string[];
  maxTransferPairs: number;
}

export interface ReductionConfig {
  maxIndirectHops: number;
  maxVisitedPerSource: number;
}

export interface NetworkConfig {
  maxLinesPerStation: number;
}

/** Initial placement before the force model (input doc §25.2 배치 후보). 'auto' follows the archetype. */
export type LayoutStrategy = 'auto' | 'radial' | 'linear' | 'loop' | 'grid' | 'regions' | 'tree';

export interface LayoutConfig {
  strategy: LayoutStrategy;
  cell: number;
  targetEdgeCells: number;
  forceIterations: number;
  optimizePasses: number;
  seed: number;
}

export interface RenderConfig {
  theme: 'paper' | 'night';
  showLabels: boolean;
  showLegend: boolean;
}

export interface IdentityConfig {
  /** Per-trait weights of the archetype distance; a missing trait weighs 1. */
  weights: Partial<Record<'centralization' | 'modularity' | 'cyclicity' | 'hierarchy' | 'connectivity' | 'uniformity', number>>;
  /** A second archetype is named when it is within this ratio of the nearest one. */
  secondaryRatio: number;
  /** Farther than this from every prototype means Unclassified (calibrated). */
  unclassifiedDistance: number;
  /** Similarity (0-100) below which the nearest type is a weak match (OPEN YT-4). */
  weakSimilarity: number;
  /** Metropolitan Area thresholds of one city (v1-metro-poc MC2, OPEN W2). */
  metropolitan: MetropolitanThresholds;
}

/**
 * Automatic structure compression (SYSTEM §4-4, OPEN YT-2): when the map drawn with the preset values
 * scores above `threshold` NCS, maxLines, maxCities and maxStations are cut to `ratio` and the map is
 * drawn again. Only the automatic first draw sets `auto`; a value the user changes turns it off.
 */
export interface CompressionConfig {
  auto: boolean;
  threshold: number;
  ratio: number;
}

export interface MetroConfig {
  preprocess: PreprocessConfig;
  aggregation: AggregationConfig;
  clustering: ClusteringConfig;
  scoring: ScoringConfig;
  selection: SelectionConfig;
  reduction: ReductionConfig;
  network: NetworkConfig;
  layout: LayoutConfig;
  render: RenderConfig;
  identity: IdentityConfig;
  compression: CompressionConfig;
}

export const DEFAULT_CONFIG: MetroConfig = {
  preprocess: {
    excludeSegments: [],
    includeTests: false,
    includeGenerated: false,
    includeAuxiliary: false,
    includeConfig: false,
    minComponentFiles: 3,
  },
  aggregation: { depth: 'auto', minModules: 4, maxModuleShare: 0.3 },
  clustering: { maxLines: 12, minLineFiles: 2, seed: 7, method: 'louvain', maxCities: 6 },
  scoring: {
    pagerankDamping: 0.85,
    pagerankIterations: 60,
    weights: { pagerank: 0.25, fanIn: 0.25, fanOut: 0.1, loc: 0.2, betweenness: 0.2 },
    transferWeights: { cross: 0.4, lines: 0.25, ratio: 0.15, cities: 0.2 },
    betweennessExactLimit: 1200,
    betweennessSamples: 256,
  },
  selection: {
    maxStations: 80,
    minStationsPerLine: 2,
    pinned: [],
    excluded: [],
    maxTransferPairs: 40,
  },
  reduction: { maxIndirectHops: 3, maxVisitedPerSource: 4000 },
  network: { maxLinesPerStation: 4 },
  layout: { strategy: 'auto', cell: 44, targetEdgeCells: 2, forceIterations: 350, optimizePasses: 8, seed: 11 },
  render: { theme: 'paper', showLabels: true, showLegend: true },
  identity: { weights: {}, secondaryRatio: 1.2, unclassifiedDistance: UNCLASSIFIED_DISTANCE, weakSimilarity: WEAK_SIMILARITY, metropolitan: { ...DEFAULT_METROPOLITAN } },
  compression: { auto: true, threshold: 60, ratio: 0.6 },
};

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

export function withConfig(partial: DeepPartial<MetroConfig> = {}): MetroConfig {
  const out = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, Record<string, unknown>>;
  for (const [k, v] of Object.entries(partial)) {
    if (!v || typeof v !== 'object') continue;
    const merged: Record<string, unknown> = { ...out[k] };
    for (const [kk, vv] of Object.entries(v as Record<string, unknown>)) {
      const prev = merged[kk];
      merged[kk] = vv && typeof vv === 'object' && !Array.isArray(vv) && prev && typeof prev === 'object' ? { ...(prev as object), ...(vv as object) } : vv;
    }
    out[k] = merged;
  }
  return out as unknown as MetroConfig;
}
