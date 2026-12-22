// Stage-by-stage data model. Every stage returns a new value; nothing is mutated in place.

export type FileId = string;
export type ModuleId = string;
export type LineId = string;
export type StationId = string;

/** `wildcard`: one `a.b.*` import linked to every file of the package (OPEN YT-3). */
export type EdgeKind = 'import' | 'reexport' | 'require' | 'dynamic' | 'wildcard';

/** Source language of a file, by analyzer: `js` covers TypeScript and JavaScript. */
export type Lang = 'js' | 'kotlin' | 'java' | 'python' | 'rust';

export interface RepositoryMetadata {
  owner: string;
  name: string;
  ref: string;
  treeSha: string;
}

/** Read from the repository info response of the first collection (SYSTEM §1). */
export interface RepoMeta {
  defaultBranch: string;
  isPrivate: boolean;
}

/** Date of the last commit on the default branch, read once when the download dialog first opens; null when that call fails. */
export type LastCommit = { date: string } | null;

/** One downloaded file: collection (src/source) hands these to language analysis (src/lang). */
export interface SourceFile {
  path: string;
  content: string;
}

/** Everything language analysis needs from collection. */
export interface BuildInput {
  meta: RepositoryMetadata;
  sources: SourceFile[];
  packageJsons: SourceFile[];
}

export interface FileNode {
  id: FileId;
  loc: number;
  lang?: Lang;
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
  /** Files left out because their connected group was too small (D-07). */
  isolated: FileId[];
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
  /** Display name: the package or top folder most of its files share. */
  name: string;
  lines: LineId[];
  files: FileId[];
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
  betweenness: number;
  loc: number;
  crossIn: number;
  crossOut: number;
  linesTouched: number;
  citiesTouched: number;
  /** Share of this file's import weight that crosses its line. */
  externalRatio: number;
  station: number;
  transfer: number;
}

/** Graph-only centrality. It does not depend on lines, so it survives clustering changes. */
export interface Centrality {
  ids: FileId[];
  fanIn: number[];
  fanOut: number[];
  pagerank: number[];
  betweenness: number[];
  /** Rank agreement (0..1) of each metric with itself after a small share of imports is dropped (R33). */
  reliability?: { pagerank: number; fanIn: number; fanOut: number; betweenness: number };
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
  /** Files in the repository before scoping (§16.4 원본 파일 수). */
  rawFiles: number;
  /** Files left out as small isolated groups (D-07). */
  isolatedFiles: number;
  files: number;
  stations: number;
  /** Modules the lines are built from: the physical modules, with a big module a city split counted by its parts. */
  modules: number;
  lines: number;
  cities: number;
  edges: number;
  directKept: number;
  indirectAdded: number;
  interLinePairs: number;
  interLinePairsKept: number;
  /** stations / files (§16.4 파일 축약 비율). */
  fileRatio: number;
  /** drawn relations / clean edges (§16.4 관계 축약 비율). */
  edgeRatio: number;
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

/** Rail between two cities: one per related city pair, drawn from a real import chain. */
export interface IntercityLink {
  cityA: string;
  cityB: string;
  a: StationId;
  b: StationId;
  provenance: string[];
  /** Number of clean-graph imports between the two cities. */
  weight: number;
}

export interface MetroNetwork {
  meta: RepositoryMetadata;
  cities: City[];
  lines: MetroLine[];
  stations: Station[];
  transfers: TransferLink[];
  intercity: IntercityLink[];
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
  /** Rail between two cities. */
  intercity?: boolean;
}

/** Area a city occupies on the map, in pixels (same space as station positions). */
export interface CityBox {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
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
  /** City areas; empty when the map holds one city. */
  cities: CityBox[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}
