import { isAuxPath, isBuildPath, isConfigPath, isGeneratedPath, isTestPath } from '../analyze/paths';
import type { PreprocessConfig } from '../ir/config';
import type { CleanEdge, CleanGraph, EdgeKind, FileNode, RawGraph } from '../ir/types';
import { cmp, normalizePath } from '../ir/util';

/** Stage A: decides the analysis scope. Low importance is not a reason to drop a file here. */
export function preprocess(raw: RawGraph, cfg: PreprocessConfig): CleanGraph {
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
  if (!cfg.includeIsolated) {
    const touched = new Set(edges.flatMap((e) => [e.source, e.target]));
    fileList = fileList.filter((f) => touched.has(f.id));
    edges = edges.filter((e) => touched.has(e.source));
  }

  return {
    meta: raw.meta,
    files: fileList,
    edges,
    packages: [...new Set(raw.packages.map(normalizePath))].filter((p) => p !== '').sort(cmp),
    removed: { files: raw.files.length - fileList.length, edges: raw.edges.length - edges.reduce((n, e) => n + e.rawIds.length, 0) },
  };
}
