import type { DependencyEdge, EdgeKind, RawGraph, RepositoryMetadata } from '../ir/types';
import { cmp, dirname, normalizePath } from '../ir/util';
import { countLoc, extractSpecifiers } from './imports';
import { createResolver, type PackageInfo } from './resolve';

export interface SourceFile {
  path: string;
  content: string;
}

export interface BuildInput {
  meta: RepositoryMetadata;
  sources: SourceFile[];
  packageJsons: SourceFile[];
}

export function parsePackages(packageJsons: SourceFile[]): PackageInfo[] {
  const out: PackageInfo[] = [];
  for (const pj of packageJsons) {
    const root = normalizePath(dirname(normalizePath(pj.path)));
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(pj.content) as Record<string, unknown>;
    } catch {
      data = {};
    }
    const str = (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : undefined);
    out.push({ root, name: str('name'), main: str('main'), module: str('module'), source: str('source') });
  }
  return out.sort((a, b) => cmp(a.root, b.root));
}

/** Turns fetched sources into the language-independent RawGraph. */
export function buildRawGraph(input: BuildInput): RawGraph {
  const sources = input.sources
    .map((s) => ({ path: normalizePath(s.path), content: s.content }))
    .sort((a, b) => cmp(a.path, b.path));
  const packages = parsePackages(input.packageJsons);
  const resolve = createResolver(
    sources.map((s) => s.path),
    packages,
  );
  const edges = new Map<string, DependencyEdge>();
  for (const src of sources) {
    for (const { spec, kind } of extractSpecifiers(src.content)) {
      const target = resolve(src.path, spec);
      if (!target || target === src.path) continue;
      const id = edgeId(src.path, target, kind);
      const prev = edges.get(id);
      if (prev) prev.weight += 1;
      else edges.set(id, { id, source: src.path, target, kind, weight: 1 });
    }
  }
  return {
    meta: input.meta,
    files: sources.map((s) => ({ id: s.path, loc: countLoc(s.content) })),
    edges: [...edges.values()].sort((a, b) => cmp(a.id, b.id)),
    packages: packages.map((p) => p.root).filter((r) => r !== ''),
  };
}

export function edgeId(source: string, target: string, kind: EdgeKind): string {
  return `${source}>${target}:${kind}`;
}
