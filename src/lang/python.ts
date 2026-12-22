// Python: logical lines without comments and string bodies, then package-root resolution (SYSTEM §4-2).
import { cmp, dirname, normalizePath } from '../ir/util';
import type { LangRef } from './refs';

export interface PyImport {
  /** Leading dots of a relative import; 0 for absolute. */
  level: number;
  /** Dotted module path after the dots. */
  module: string[];
  /** `from m import a, b` names; null for `import m`. `*` is a wildcard. */
  names: string[] | null;
}

const STRING_PREFIX = /^(r|u|b|f|br|rb|fr|rf)$/i;

/** Logical lines with comments removed and every string literal replaced by `""`. */
export function pythonLogicalLines(code: string): string[] {
  const lines: string[] = [];
  let cur = '';
  let depth = 0;
  const n = code.length;
  let i = 0;
  const flush = () => {
    if (cur.trim() !== '') lines.push(cur);
    cur = '';
  };
  const skipString = (start: number): number => {
    const q = code[start];
    const triple = code[start + 1] === q && code[start + 2] === q;
    let j = start + (triple ? 3 : 1);
    while (j < n) {
      const c = code[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (triple) {
        if (c === q && code[j + 1] === q && code[j + 2] === q) return j + 3;
      } else {
        if (c === q) return j + 1;
        if (c === '\n') return j;
      }
      j++;
    }
    return n;
  };
  while (i < n) {
    const c = code[i];
    if (c === '#') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (c === '\\' && (code[i + 1] === '\n' || (code[i + 1] === '\r' && code[i + 2] === '\n'))) {
      cur += ' ';
      i += code[i + 1] === '\n' ? 2 : 3;
      continue;
    }
    if (c === '\n') {
      if (depth > 0) cur += ' ';
      else flush();
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      i = skipString(i);
      cur += '""';
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /\w/.test(code[j])) j++;
      const word = code.slice(i, j);
      if ((code[j] === '"' || code[j] === "'") && STRING_PREFIX.test(word)) {
        i = skipString(j);
        cur += '""';
        continue;
      }
      cur += word;
      i = j;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
    if (c === ';' && depth === 0) {
      flush();
      i++;
      continue;
    }
    cur += c === '\r' || c === '\t' ? ' ' : c;
    i++;
  }
  flush();
  return lines;
}

const DOTTED = /^[A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*$/;
const split = (dotted: string) => dotted.split('.').map((s) => s.trim());

/** `import` and `from ... import` statements in source order. Dynamic imports are not statements and stay out. */
export function scanPython(code: string): PyImport[] {
  const out: PyImport[] = [];
  for (const raw of pythonLogicalLines(code)) {
    const line = raw.trim();
    let m = /^import\s+(.+)$/.exec(line);
    if (m) {
      for (const part of m[1].split(',')) {
        const name = part.trim().replace(/\s+as\s+\w+$/, '');
        if (DOTTED.test(name)) out.push({ level: 0, module: split(name), names: null });
      }
      continue;
    }
    m = /^from\s+(\.*)\s*([A-Za-z_][\w.\s]*?)?\s+import\s+(.+)$/.exec(line);
    if (!m) continue;
    const level = m[1].length;
    const mod = (m[2] ?? '').trim();
    if (mod !== '' && !DOTTED.test(mod)) continue;
    if (level === 0 && mod === '') continue;
    const names = m[3]
      .replace(/[()]/g, ' ')
      .split(',')
      .map((p) => p.trim().replace(/\s+as\s+\w+$/, ''))
      .filter((p) => p === '*' || /^[A-Za-z_]\w*$/.test(p));
    if (names.length) out.push({ level, module: mod === '' ? [] : split(mod), names });
  }
  return out;
}

/**
 * Package roots are the repository root, `src/`, and the folder above the top of every `__init__.py` chain.
 * Relative imports climb one folder per dot past the first. `import a.b.c` links the deepest module that exists;
 * `from m import x` links submodule `m.x` when it is a file, otherwise `m` itself. `from m import *` links `m`
 * with kind `wildcard`. Modules not found under any root are external.
 */
export function analyzePython(files: { path: string; content: string }[]): LangRef[] {
  const set = new Set(files.map((f) => f.path));
  const hasInit = (dir: string) => set.has(dir === '' ? '__init__.py' : `${dir}/__init__.py`);
  const chainRoot = (dir: string): string | null => {
    if (!hasInit(dir)) return null;
    let d = dir;
    while (d !== '' && hasInit(d)) d = dirname(d);
    return hasInit(d) ? null : d;
  };
  const chainRoots = [...new Set(files.filter((f) => f.path.endsWith('__init__.py')).map((f) => chainRoot(dirname(f.path))))]
    .filter((r): r is string => r !== null)
    .sort(cmp);

  const moduleFile = (base: string, segs: string[]): string | null => {
    const stem = normalizePath([base, ...segs].filter((s) => s !== '').join('/'));
    if (segs.length && set.has(`${stem}.py`)) return `${stem}.py`;
    const init = stem === '' ? '__init__.py' : `${stem}/__init__.py`;
    return set.has(init) ? init : null;
  };

  /** Deepest existing module of `segs`, trying longer paths before other roots. */
  const deepest = (roots: string[], segs: string[], minLen: number): string | null => {
    for (let len = segs.length; len >= minLen; len--) {
      for (const r of roots) {
        const hit = moduleFile(r, segs.slice(0, len));
        if (hit) return hit;
      }
    }
    return null;
  };

  const refs: LangRef[] = [];
  for (const f of files) {
    const dir = dirname(f.path);
    const own = chainRoot(dir);
    const absRoots = [...new Set([...(own === null ? [] : [own]), '', 'src', ...chainRoots])];
    for (const imp of scanPython(f.content.replace(/\r\n?/g, '\n'))) {
      let roots = absRoots;
      if (imp.level > 0) {
        let base = dir;
        for (let k = 1; k < imp.level; k++) base = dirname(base);
        roots = [base];
      }
      const minLen = imp.level > 0 ? 0 : 1;
      if (imp.names === null) {
        const hit = deepest(roots, imp.module, minLen);
        if (hit) refs.push({ from: f.path, targets: [hit], kind: 'import' });
        continue;
      }
      const targets = new Set<string>();
      let wildcard = false;
      for (const name of imp.names) {
        if (name === '*') {
          wildcard = true;
          continue;
        }
        const sub = roots.map((r) => moduleFile(r, [...imp.module, name])).find((x) => x !== null);
        const hit = sub ?? deepest(roots, imp.module, minLen);
        if (hit) targets.add(hit);
      }
      if (targets.size) refs.push({ from: f.path, targets: [...targets].sort(cmp), kind: 'import' });
      if (wildcard) {
        const hit = deepest(roots, imp.module, minLen);
        if (hit) refs.push({ from: f.path, targets: [hit], kind: 'wildcard' });
      }
    }
  }
  return refs;
}
