// Stage-by-stage data model. Every stage returns a new value; nothing is mutated in place.

export type FileId = string;
export type ModuleId = string;
export type LineId = string;
export type StationId = string;

export type EdgeKind = 'import' | 'reexport' | 'require' | 'dynamic';

export interface RepositoryMetadata {
  owner: string;
  name: string;
  ref: string;
  treeSha: string;
}

export interface FileNode {
  id: FileId;
  loc: number;
}

export interface DependencyEdge {
  id: string;
  source: FileId;
  target: FileId;
  kind: EdgeKind;
  weight: number;
}

/** Output of a language analyzer. Paths use forward slashes, relative to the repository root. */
export interface RawGraph {
  meta: RepositoryMetadata;
  files: FileNode[];
  edges: DependencyEdge[];
  /** Workspace package roots (directories that hold their own package.json), repo root excluded. */
  packages: string[];
}

export interface CleanEdge {
  id: string;
  source: FileId;
  target: FileId;
  kinds: EdgeKind[];
  weight: number;
  rawIds: string[];
}

export interface CleanGraph {
  meta: RepositoryMetadata;
  files: FileNode[];
  edges: CleanEdge[];
  packages: string[];
  removed: { files: number; edges: number };
}

export interface ModuleNode {
  id: ModuleId;
  name: string;
  files: FileId[];
  loc: number;
}

export interface ModuleEdge {
  a: ModuleId;
  b: ModuleId;
  edges: number;
  pairs: number;
  bidirectional: boolean;
  weight: number;
}

export interface ModuleGraph {
  modules: ModuleNode[];
  edges: ModuleEdge[];
  fileModule: Record<FileId, ModuleId>;
  strategy: string;
}

export interface Line {
  id: LineId;
  index: number;
  name: string;
  /** Modules the name does not cover (0 when the name is their common folder). */
  nameExtra: number;
  modules: ModuleId[];
  files: FileId[];
  city: string;
}

export interface City {
  id: string;
  lines: LineId[];
}

export interface ClusteredGraph {
  lines: Line[];
  cities: City[];
  fileLine: Record<FileId, LineId>;
  moduleLine: Record<ModuleId, LineId>;
}

export interface FileScore {
  file: FileId;
  fanIn: number;
  fanOut: number;
  pagerank: number;
  loc: number;
  crossIn: number;
  crossOut: number;
  linesTouched: number;
  station: number;
  transfer: number;
}

export interface ScoredGraph {
  scores: Record<FileId, FileScore>;
}

export type SelectReason = 'pinned' | 'transfer' | 'minimum' | 'importance';

export interface SelectedGraph {
  selected: FileId[];
  byLine: Record<LineId, FileId[]>;
  reasons: Record<FileId, SelectReason>;
  excluded: FileId[];
  budget: Record<LineId, number>;
}

export interface ReducedEdge {
  id: string;
  source: FileId;
  target: FileId;
  kind: 'direct' | 'indirect';
  via: FileId[];
  provenance: string[];
  weight: number;
}

export interface ReductionReport {
  files: number;
  stations: number;
  modules: number;
  lines: number;
  cities: number;
  edges: number;
  directKept: number;
  indirectAdded: number;
  interLinePairs: number;
  interLinePairsKept: number;
}

export interface ReducedGraph {
  stations: FileId[];
  edges: ReducedEdge[];
  report: ReductionReport;
}

export type SegmentKind = 'membership' | 'direct' | 'indirect';

export interface Station {
  id: StationId;
  file: FileId;
  label: string;
  homeLine: LineId;
  lines: LineId[];
  interchange: boolean;
  score: number;
  loc: number;
}

export interface Segment {
  line: LineId;
  a: StationId;
  b: StationId;
  kind: SegmentKind;
  provenance: string[];
}

export interface MetroLine {
  id: LineId;
  index: number;
  name: string;
  nameExtra: number;
  stations: StationId[];
  segments: Segment[];
}

export interface TransferLink {
  a: StationId;
  b: StationId;
  provenance: string[];
}

export interface MetroNetwork {
  meta: RepositoryMetadata;
  cities: City[];
  lines: MetroLine[];
  stations: Station[];
  transfers: TransferLink[];
}

export interface Point {
  x: number;
  y: number;
}

export interface RoutedEdge {
  a: StationId;
  b: StationId;
  lines: LineId[];
  transfer: boolean;
  /** Grid-space polyline from a to b. Every piece is horizontal, vertical or 45 degrees. */
  grid: Point[];
}

export interface LabelBox {
  station: StationId;
  x: number;
  y: number;
  width: number;
  height: number;
  anchor: 'start' | 'middle' | 'end';
  textX: number;
  textY: number;
}

export interface MetroLayout {
  network: MetroNetwork;
  cell: number;
  positions: Record<StationId, Point>;
  edges: RoutedEdge[];
  labels: LabelBox[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}
