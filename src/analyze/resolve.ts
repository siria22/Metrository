import { dirname, normalizePath } from '../ir/util';

export interface PackageInfo {
  root: string;
  name?: string;
  main?: string;
  module?: string;
  source?: string;
}

const TRY_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];
const JS_EXT = /\.(js|jsx|mjs|cjs)$/;
const TS_FOR_JS = ['.ts', '.tsx', '.mts', '.cts'];

function join(...parts: string[]): string {
  return normalizePath(parts.filter((p) => p !== '').join('/'));
}

function distToSrc(entry: string): string {
  return entry.replace(/^\.?\/?(dist|lib|build|out)\//, 'src/').replace(/\.(d\.ts|[cm]?js|[cm]?ts)$/, '');
}

export type Resolver = (from: string, spec: string) => string | null;

/** Resolves relative paths, `@/` and `~/` aliases and workspace package names. Everything else is external. */
export function createResolver(files: string[], packages: PackageInfo[]): Resolver {
  const set = new Set(files);
  const roots = [...packages].sort((a, b) => b.root.length - a.root.length);
  const named = packages.filter((p) => p.name).sort((a, b) => b.name!.length - a.name!.length);

  const tryFile = (base: string): string | null => {
    if (base === '') return null;
    if (set.has(base)) return base;
    for (const ext of TRY_EXT) if (set.has(base + ext)) return base + ext;
    for (const ext of TRY_EXT) if (set.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
    if (JS_EXT.test(base)) {
      const stem = base.replace(JS_EXT, '');
      for (const ext of TS_FOR_JS) if (set.has(stem + ext)) return stem + ext;
    }
    return null;
  };

  const rootOf = (from: string): string => {
    for (const p of roots) if (p.root === '' || from.startsWith(`${p.root}/`)) return p.root;
    return '';
  };

  const entryOf = (pkg: PackageInfo): string | null => {
    const candidates = [
      pkg.source,
      pkg.main && distToSrc(pkg.main),
      pkg.module && distToSrc(pkg.module),
      'src/index',
      'index',
      'lib/index',
      pkg.main,
      pkg.module,
    ];
    for (const c of candidates) {
      if (!c) continue;
      const hit = tryFile(join(pkg.root, c));
      if (hit) return hit;
    }
    return null;
  };

  return (from, spec) => {
    if (spec.startsWith('./') || spec.startsWith('../') || spec === '.' || spec === '..') {
      return tryFile(join(dirname(from), spec));
    }
    if (spec.startsWith('@/') || spec.startsWith('~/')) {
      const root = rootOf(from);
      const rest = spec.slice(2);
      return tryFile(join(root, 'src', rest)) ?? tryFile(join(root, rest));
    }
    for (const pkg of named) {
      const name = pkg.name!;
      if (spec === name) return entryOf(pkg);
      if (spec.startsWith(`${name}/`)) {
        const sub = spec.slice(name.length + 1);
        return tryFile(join(pkg.root, sub)) ?? tryFile(join(pkg.root, 'src', sub));
      }
    }
    return null;
  };
}
