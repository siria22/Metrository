import type { BuildInput, DependencyEdge, EdgeKind, Lang, RawGraph, SourceFile } from '../ir/types';
import { basename, cmp, dirname, normalizePath } from '../ir/util';
import { countLoc, extractSpecifiers } from './imports';
import { analyzeJvm } from './jvm';
import { analyzePython } from './python';
import type { LangRef } from './refs';
import { createResolver, type PackageInfo } from './resolve';
import { analyzeRust, rustPackageRoots } from './rust';

export type { BuildInput, SourceFile };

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
    out.push({ root, name: str('name'), main: str('main'), module: str('module'), source: str('source'), exports: flattenExports(data.exports) });
  }
  return out.sort((a, b) => cmp(a.root, b.root));
}

/** Condition keys in the order a source-level analysis prefers them. */
const CONDITIONS = ['source', 'development', 'import', 'module', 'default', 'browser', 'node', 'require', 'types'];

function pickTarget(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) {
    for (const x of v) {
      const t = pickTarget(x);
      if (t) return t;
    }
    return undefined;
  }
  if (v && typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    for (const c of CONDITIONS) if (c in obj) {
      const t = pickTarget(obj[c]);
      if (t) return t;
    }
  }
  return undefined;
}

/** package.json `exports` as subpath -> one target path (`.` is the package itself). */
export function flattenExports(exp: unknown): Record<string, string> | undefined {
  if (exp === undefined || exp === null) return undefined;
  const out: Record<string, string> = {};
  const isSubpathMap = exp && typeof exp === 'object' && !Array.isArray(exp) && Object.keys(exp).some((k) => k.startsWith('.'));
  if (isSubpathMap) {
    for (const [k, v] of Object.entries(exp as Record<string, unknown>)) {
      if (!k.startsWith('.')) continue;
      const t = pickTarget(v);
      if (t) out[k] = t;
    }
  } else {
    const t = pickTarget(exp);
    if (t) out['.'] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Language of a source path by extension; anything else goes to the TS/JS analyzer as before. */
export function langOf(path: string): Lang {
  if (path.endsWith('.kt')) return 'kotlin';
  if (path.endsWith('.java')) return 'java';
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.rs')) return 'rust';
  return 'js';
}

/** Turns fetched sources into the language-independent RawGraph. */
export function buildRawGraph(input: BuildInput): RawGraph {
  const sources = input.sources
    .map((s) => ({ path: normalizePath(s.path), content: s.content, lang: langOf(normalizePath(s.path)) }))
    .sort((a, b) => cmp(a.path, b.path));
  const manifests = input.packageJsons.map((m) => ({ path: normalizePath(m.path), content: m.content }));
  const cargo = manifests.filter((m) => basename(m.path) === 'Cargo.toml');
  const packages = parsePackages(manifests.filter((m) => basename(m.path) !== 'Cargo.toml'));
  const resolve = createResolver(
    sources.map((s) => s.path),
    packages,
  );
  const edges = new Map<string, DependencyEdge>();
  const addEdge = (source: string, target: string, kind: EdgeKind) => {
    if (target === source) return;
    const id = edgeId(source, target, kind);
    const prev = edges.get(id);
    if (prev) prev.weight += 1;
    else edges.set(id, { id, source, target, kind, weight: 1 });
  };
  for (const src of sources) {
    if (src.lang !== 'js') continue;
    for (const { spec, kind } of extractSpecifiers(src.content)) {
      const target = resolve(src.path, spec);
      if (target) addEdge(src.path, target, kind);
    }
  }
  const of = (...langs: Lang[]) => sources.filter((s) => langs.includes(s.lang));
  const refs: LangRef[] = [
    ...analyzeJvm(of('kotlin', 'java').map((s) => ({ path: s.path, content: s.content, dialect: s.lang as 'kotlin' | 'java' }))),
    ...analyzePython(of('python')),
    ...analyzeRust(of('rust'), cargo),
  ];
  for (const r of refs) for (const t of r.targets) addEdge(r.from, t, r.kind);
  const roots = [...packages.map((p) => p.root), ...rustPackageRoots(cargo)].filter((r) => r !== '');
  return {
    meta: input.meta,
    files: sources.map((s) => ({ id: s.path, loc: countLoc(s.content), lang: s.lang })),
    edges: [...edges.values()].sort((a, b) => cmp(a.id, b.id)),
    packages: [...new Set(roots)].sort(cmp),
  };
}

export function edgeId(source: string, target: string, kind: EdgeKind): string {
  return `${source}>${target}:${kind}`;
}
