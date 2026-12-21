import { isAuxPath, isBuildPath, isConfigPath, isGeneratedPath, isTestPath } from '../analyze/paths';
import type { PreprocessConfig } from '../ir/config';
import type { CleanEdge, CleanGraph, EdgeKind, FileNode, RawGraph } from '../ir/types';
import { cmp, normalizePath } from '../ir/util';

/**
 * Stage A: decides the analysis scope. Low importance is not a reason to drop a file here.
 * `keep` lists files that must survive the small-group rule (pinned files).
 */
export function preprocess(raw: RawGraph, cfg: PreprocessConfig, keepFiles: string[] = []): CleanGraph {
  const excluded = cfg.excludeSegments.map((s) => normalizePath(s)).filter((s) => s !== '');
  const ids = raw.files.map((f) => normalizePath(f.id));
  const nonAux = ids.filter((id) => !isAuxPath(id) && !isBuildPath(id)).length;
  const dropAux = !cfg.includeAuxiliary && nonAux >= 10;
  const keep = (id: string) => {
    if (id === '' || isBuildPath(id)) return false;
    if (dropAux && isAuxPath(id)) return false;
    if (!cfg.includeGenerated && isGeneratedPath(id)) return false;
    if (!cfg.includeTests && isTestPath(id)) return false;
    if (!cfg.includeConfig && isConfigPath(id)) return false;
    const segs = id.split('/');
    return !excluded.some((x) => (x.includes('/') ? id === x || id.startsWith(`${x}/`) : segs.includes(x)));
  };

  const files = new Map<string, FileNode>();
  for (const f of raw.files) {
    const id = normalizePath(f.id);
    if (!keep(id)) continue;
    const prev = files.get(id);
    files.set(id, { id, loc: Math.max(prev?.loc ?? 0, Math.max(0, Math.round(f.loc || 0))) });
  }

  const merged = new Map<string, { source: string; target: string; kinds: Set<EdgeKind>; weight: number; rawIds: string[] }>();
  for (const e of raw.edges) {
    const source = normalizePath(e.source);
    const target = normalizePath(e.target);
    if (source === target || !files.has(source) || !files.has(target)) continue;
    const id = `${source}>${target}`;
    const m = merged.get(id) ?? { source, target, kinds: new Set<EdgeKind>(), weight: 0, rawIds: [] };
    m.kinds.add(e.kind);
    m.weight += e.weight > 0 ? e.weight : 1;
    m.rawIds.push(e.id);
    merged.set(id, m);
  }
  let edges: CleanEdge[] = [...merged.entries()]
    .map(([id, m]) => ({
      id,
      source: m.source,
      target: m.target,
      kinds: [...m.kinds].sort(cmp),
      weight: m.weight,
      rawIds: [...m.rawIds].sort(cmp),
    }))
    .sort((a, b) => cmp(a.id, b.id));

  let fileList = [...files.values()].sort((a, b) => cmp(a.id, b.id));
  const isolated = smallGroups(fileList.map((f) => f.id), edges, cfg.minComponentFiles, new Set(keepFiles.map(normalizePath)));
  if (isolated.length) {
    const gone = new Set(isolated);
    fileList = fileList.filter((f) => !gone.has(f.id));
    edges = edges.filter((e) => !gone.has(e.source) && !gone.has(e.target));
  }

  return {
    meta: raw.meta,
    files: fileList,
    edges,
    packages: [...new Set(raw.packages.map(normalizePath))].filter((p) => p !== '').sort(cmp),
    removed: { files: raw.files.length - fileList.length, edges: raw.edges.length - edges.reduce((n, e) => n + e.rawIds.length, 0) },
    isolated,
  };
}

/**
 * Files in connected groups smaller than `min` (D-07). Groups holding a kept file stay. When the rule
 * would leave almost nothing (a repository of loose scripts), nothing is dropped.
 */
function smallGroups(ids: string[], edges: { source: string; target: string }[], min: number, keep: Set<string>): string[] {
  if (min <= 1 || ids.length === 0) return [];
  const at = new Map(ids.map((id, i) => [id, i]));
  const parent = ids.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const e of edges) parent[find(at.get(e.source)!)] = find(at.get(e.target)!);
  const groups = new Map<number, string[]>();
  ids.forEach((id, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), id]));
  const out: string[] = [];
  for (const g of groups.values()) if (g.length < min && !g.some((f) => keep.has(f))) out.push(...g);
  if (ids.length - out.length < Math.max(10, ids.length * 0.2)) return [];
  return out.sort(cmp);
}
