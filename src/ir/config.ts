export interface PreprocessConfig {
  excludeSegments: string[];
  includeTests: boolean;
  includeGenerated: boolean;
  /** benchmarks, examples, docs and similar folders. Kept anyway when dropping them would leave almost nothing. */
  includeAuxiliary: boolean;
  includeConfig: boolean;
  includeIsolated: boolean;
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
}

export interface ScoringConfig {
  pagerankDamping: number;
  pagerankIterations: number;
  weights: { pagerank: number; fanIn: number; fanOut: number; loc: number };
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

export interface LayoutConfig {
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
}

export const DEFAULT_CONFIG: MetroConfig = {
  preprocess: {
    excludeSegments: [],
    includeTests: false,
    includeGenerated: false,
    includeAuxiliary: false,
    includeConfig: false,
    includeIsolated: true,
  },
  aggregation: { depth: 'auto', minModules: 4, maxModuleShare: 0.3 },
  clustering: { maxLines: 12, minLineFiles: 2, seed: 7 },
  scoring: {
    pagerankDamping: 0.85,
    pagerankIterations: 60,
    weights: { pagerank: 0.3, fanIn: 0.3, fanOut: 0.15, loc: 0.25 },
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
  layout: { cell: 44, targetEdgeCells: 2, forceIterations: 350, optimizePasses: 8, seed: 11 },
  render: { theme: 'paper', showLabels: true, showLegend: true },
};

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

export function withConfig(partial: DeepPartial<MetroConfig> = {}): MetroConfig {
  const out = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, Record<string, unknown>>;
  for (const [k, v] of Object.entries(partial)) {
    if (v && typeof v === 'object') out[k] = { ...out[k], ...(v as Record<string, unknown>) };
  }
  return out as unknown as MetroConfig;
}
