import type { DependencyEdge, EdgeKind, FileNode, Lang, RawGraph } from './types';

/** Saved RawGraph files carry this tag so other JSON is refused instead of half-read. */
export const GRAPH_FORMAT = 'metrository.rawgraph/1';

const KINDS: EdgeKind[] = ['import', 'reexport', 'require', 'dynamic', 'wildcard'];
const LANGS: Lang[] = ['js', 'kotlin', 'java', 'python', 'rust'];

export type GraphFormatErrorCode = 'bad-json' | 'bad-format' | 'bad-shape';

export class GraphFormatError extends Error {
  constructor(
    public code: GraphFormatErrorCode,
    detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'GraphFormatError';
  }
}

/** Stable JSON: fixed key order, one file or edge per line, so saved graphs diff well. */
export function serializeRawGraph(raw: RawGraph): string {
  const m = raw.meta;
  const lines = [
    '{',
    `"format":${JSON.stringify(GRAPH_FORMAT)},`,
    `"meta":${JSON.stringify({ owner: m.owner, name: m.name, ref: m.ref, treeSha: m.treeSha })},`,
    `"packages":${JSON.stringify(raw.packages)},`,
    '"files":[',
    raw.files.map((f) => JSON.stringify(f.lang ? { id: f.id, loc: f.loc, lang: f.lang } : { id: f.id, loc: f.loc })).join(',\n'),
    '],',
    '"edges":[',
    raw.edges.map((e) => JSON.stringify({ id: e.id, source: e.source, target: e.target, kind: e.kind, weight: e.weight })).join(',\n'),
    ']',
    '}',
  ];
  return `${lines.join('\n')}\n`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseRawGraph(text: string): RawGraph {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new GraphFormatError('bad-json', (e as Error).message);
  }
  if (!isObj(data) || data.format !== GRAPH_FORMAT) throw new GraphFormatError('bad-format');
  const { meta, packages, files, edges } = data;
  const bad = (what: string): never => {
    throw new GraphFormatError('bad-shape', what);
  };
  if (!isObj(meta) || !isStr(meta.owner) || !isStr(meta.name) || !isStr(meta.ref) || !isStr(meta.treeSha)) bad('meta');
  if (!Array.isArray(packages) || !packages.every(isStr)) bad('packages');
  if (!Array.isArray(files)) bad('files');
  if (!Array.isArray(edges)) bad('edges');
  const outFiles: FileNode[] = (files as unknown[]).map((f, i) => {
    if (!isObj(f) || !isStr(f.id) || !isNum(f.loc) || (f.lang !== undefined && !LANGS.includes(f.lang as Lang))) bad(`files[${i}]`);
    const r = f as Record<string, unknown>;
    return r.lang === undefined ? { id: r.id as string, loc: r.loc as number } : { id: r.id as string, loc: r.loc as number, lang: r.lang as Lang };
  });
  const outEdges: DependencyEdge[] = (edges as unknown[]).map((e, i) => {
    if (!isObj(e) || !isStr(e.id) || !isStr(e.source) || !isStr(e.target) || !KINDS.includes(e.kind as EdgeKind) || !isNum(e.weight)) bad(`edges[${i}]`);
    const r = e as Record<string, unknown>;
    return { id: r.id as string, source: r.source as string, target: r.target as string, kind: r.kind as EdgeKind, weight: r.weight as number };
  });
  const mm = meta as Record<string, string>;
  return {
    meta: { owner: mm.owner, name: mm.name, ref: mm.ref, treeSha: mm.treeSha },
    files: outFiles,
    edges: outEdges,
    packages: [...(packages as string[])],
  };
}

export type GraphIssueKind = 'dangling-edge' | 'duplicate-edge' | 'duplicate-file' | 'self-loop';

export interface GraphIssue {
  kind: GraphIssueKind;
  id: string;
}

/** Structural defects a loaded or analysed graph must not have. Sorted by kind, then id. */
export function validateRawGraph(raw: RawGraph): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const seenFiles = new Set<string>();
  for (const f of raw.files) {
    if (seenFiles.has(f.id)) issues.push({ kind: 'duplicate-file', id: f.id });
    seenFiles.add(f.id);
  }
  const seenEdges = new Set<string>();
  for (const e of raw.edges) {
    if (seenEdges.has(e.id)) issues.push({ kind: 'duplicate-edge', id: e.id });
    seenEdges.add(e.id);
    if (e.source === e.target) issues.push({ kind: 'self-loop', id: e.id });
    else if (!seenFiles.has(e.source) || !seenFiles.has(e.target)) issues.push({ kind: 'dangling-edge', id: e.id });
  }
  return issues.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
