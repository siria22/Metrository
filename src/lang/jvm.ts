// Kotlin and Java: a token scanner per file, then an FQN index built from package and top-level declarations (SYSTEM §4-2).
import { cmp } from '../ir/util';
import type { LangRef } from './refs';

type Dialect = 'kotlin' | 'java';

interface Tok {
  v: string;
  line: number;
  /** Identifier (keywords included). Backticked Kotlin names are identifiers too. */
  id: boolean;
}

const ID_START = /[\p{L}_$]/u;
const ID_PART = /[\p{L}\p{N}_$]/u;

/** Tokens outside comments, strings and char literals. String templates are skipped whole. */
export function tokenizeJvm(code: string, dialect: Dialect): Tok[] {
  const toks: Tok[] = [];
  const n = code.length;
  let i = 0;
  let line = 1;

  const countLines = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (code[k] === '\n') line++;
  };

  const skipBlockComment = (start: number): number => {
    let depth = 0;
    let j = start;
    while (j < n) {
      if (code[j] === '/' && code[j + 1] === '*') {
        depth++;
        j += 2;
        if (dialect === 'java' && depth > 1) depth = 1;
        continue;
      }
      if (code[j] === '*' && code[j + 1] === '/') {
        depth--;
        j += 2;
        if (depth === 0) return j;
        continue;
      }
      j++;
    }
    return n;
  };

  const skipChar = (start: number): number => {
    let j = start + 1;
    if (code[j] === '\\') j += 2;
    while (j < n && code[j] !== "'" && code[j] !== '\n') j++;
    return j < n && code[j] === "'" ? j + 1 : j;
  };

  // Kotlin `${ ... }` inside a string: skip to the matching brace.
  const skipTemplate = (start: number): number => {
    let depth = 1;
    let j = start;
    while (j < n) {
      const c = code[j];
      if (c === '"') {
        j = skipString(j);
        continue;
      }
      if (c === "'") {
        j = skipChar(j);
        continue;
      }
      if (c === '/' && code[j + 1] === '/') {
        while (j < n && code[j] !== '\n') j++;
        continue;
      }
      if (c === '/' && code[j + 1] === '*') {
        j = skipBlockComment(j);
        continue;
      }
      if (c === '{') depth++;
      if (c === '}' && --depth === 0) return j + 1;
      j++;
    }
    return n;
  };

  function skipString(start: number): number {
    if (code.startsWith('"""', start)) {
      let j = start + 3;
      while (j < n) {
        if (code.startsWith('"""', j)) {
          while (code[j + 3] === '"') j++;
          return j + 3;
        }
        if (dialect === 'java' && code[j] === '\\') {
          j += 2;
          continue;
        }
        if (dialect === 'kotlin' && code[j] === '$' && code[j + 1] === '{') {
          j = skipTemplate(j + 2);
          continue;
        }
        j++;
      }
      return n;
    }
    let j = start + 1;
    while (j < n) {
      const c = code[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '"') return j + 1;
      if (c === '\n') return j;
      if (dialect === 'kotlin' && c === '$' && code[j + 1] === '{') {
        j = skipTemplate(j + 2);
        continue;
      }
      j++;
    }
    return n;
  }

  while (i < n) {
    const c = code[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f') {
      i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const end = skipBlockComment(i);
      countLines(i, end);
      i = end;
      continue;
    }
    if (c === '"') {
      const end = skipString(i);
      countLines(i, end);
      toks.push({ v: '""', line, id: false });
      i = end;
      continue;
    }
    if (c === "'") {
      i = skipChar(i);
      toks.push({ v: "''", line, id: false });
      continue;
    }
    if (c === '`' && dialect === 'kotlin') {
      let j = i + 1;
      while (j < n && code[j] !== '`' && code[j] !== '\n') j++;
      toks.push({ v: code.slice(i + 1, j), line, id: true });
      i = j < n && code[j] === '`' ? j + 1 : j;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < n && ID_PART.test(code[j])) j++;
      toks.push({ v: code.slice(i, j), line, id: true });
      i = j;
      continue;
    }
    if (c >= '0' && c <= '9') {
      let j = i + 1;
      while (j < n && /[\w.]/.test(code[j]) && !(code[j] === '.' && !/[0-9]/.test(code[j + 1] ?? ''))) j++;
      toks.push({ v: code.slice(i, j), line, id: false });
      i = j;
      continue;
    }
    if (c === ':' && code[i + 1] === ':') {
      toks.push({ v: '::', line, id: false });
      i += 2;
      continue;
    }
    toks.push({ v: c, line, id: false });
    i++;
  }
  return toks;
}

export interface JvmImport {
  path: string[];
  star: boolean;
}

export interface JvmFile {
  pkg: string;
  imports: JvmImport[];
  /** Top-level declaration names (types; for Kotlin also functions, properties, objects, type aliases). */
  decls: string[];
}

const JAVA_TYPES = new Set(['class', 'interface', 'enum']);
const KOTLIN_TYPES = new Set(['class', 'interface', 'object', 'typealias']);

/** Package, imports and top-level declaration names of one Kotlin or Java file. */
export function scanJvm(code: string, dialect: Dialect): JvmFile {
  const toks = tokenizeJvm(code, dialect);
  const out: JvmFile = { pkg: '', imports: [], decls: [] };
  let brace = 0;
  let paren = 0;
  let header = true;

  const readQualified = (k: number): { segs: string[]; next: number } => {
    const segs: string[] = [];
    while (k < toks.length && toks[k].id) {
      segs.push(toks[k].v);
      if (toks[k + 1]?.v === '.' && toks[k + 2]?.id) k += 2;
      else {
        k++;
        break;
      }
    }
    return { segs, next: k };
  };

  /** Skips a balanced `<...>` starting at k; returns the index after it. */
  const skipAngles = (k: number): number => {
    let depth = 0;
    for (; k < toks.length; k++) {
      if (toks[k].v === '<') depth++;
      else if (toks[k].v === '>' && --depth === 0) return k + 1;
      else if (toks[k].v === '{' || toks[k].v === ';') return k;
    }
    return k;
  };

  /** Kotlin `fun <T> Recv<T>.name(` / `val Recv.name:` — the last identifier of the dotted chain. */
  const kotlinMemberName = (k: number): string | null => {
    if (toks[k]?.v === '<') k = skipAngles(k);
    let name: string | null = null;
    while (k < toks.length && toks[k].id) {
      name = toks[k].v;
      k++;
      if (toks[k]?.v === '<') k = skipAngles(k);
      if (toks[k]?.v === '?') k++;
      if (toks[k]?.v === '.' && toks[k + 1]?.id) k++;
      else break;
    }
    return name;
  };

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    const prev = toks[k - 1]?.v;
    if (t.v === '{') brace++;
    else if (t.v === '}') brace = Math.max(0, brace - 1);
    else if (t.v === '(' || t.v === '[') paren++;
    else if (t.v === ')' || t.v === ']') paren = Math.max(0, paren - 1);
    if (!t.id || brace > 0 || paren > 0 || prev === '.' || prev === '::') continue;

    if (header && t.v === 'package') {
      const q = readQualified(k + 1);
      out.pkg = q.segs.join('.');
      k = q.next - 1;
      continue;
    }
    if (header && t.v === 'import') {
      let j = k + 1;
      if (dialect === 'java' && toks[j]?.v === 'static') j++;
      const q = readQualified(j);
      let star = false;
      if (toks[q.next]?.v === '.' && toks[q.next + 1]?.v === '*') star = true;
      if (q.segs.length) out.imports.push({ path: q.segs, star });
      // Kotlin ends an import at the line break, Java at `;`.
      let e = q.next;
      if (dialect === 'java') while (e < toks.length && toks[e].v !== ';') e++;
      else while (e < toks.length && toks[e].line === t.line && toks[e].v !== ';') e++;
      k = e - 1;
      continue;
    }

    if (dialect === 'java') {
      const isRecord = t.v === 'record' && toks[k + 1]?.id && (toks[k + 2]?.v === '(' || toks[k + 2]?.v === '<');
      if ((JAVA_TYPES.has(t.v) || isRecord) && toks[k + 1]?.id) {
        header = false;
        out.decls.push(toks[k + 1].v);
        k++;
      }
      continue;
    }

    if (t.v === 'fun') {
      header = false;
      if (toks[k + 1]?.v === 'interface') continue;
      const name = kotlinMemberName(k + 1);
      if (name) out.decls.push(name);
      continue;
    }
    if (t.v === 'val' || t.v === 'var') {
      header = false;
      const name = kotlinMemberName(k + 1);
      if (name) out.decls.push(name);
      continue;
    }
    if (KOTLIN_TYPES.has(t.v)) {
      header = false;
      if (toks[k + 1]?.id) {
        out.decls.push(toks[k + 1].v);
        k++;
      }
    }
  }
  out.decls = [...new Set(out.decls)].sort(cmp);
  return out;
}

/**
 * Resolves Kotlin and Java imports against one shared FQN index, so the two languages link to each other.
 * `a.b.C.d` falls back to the longest declared prefix (nested types, static members). `a.b.*` links every
 * file of package `a.b` with kind `wildcard` (OPEN YT-3). Anything not declared in the input is external.
 */
export function analyzeJvm(files: { path: string; content: string; dialect: Dialect }[]): LangRef[] {
  const scanned = files.map((f) => ({ path: f.path, ...scanJvm(f.content.replace(/\r\n?/g, '\n'), f.dialect) }));
  const byFqn = new Map<string, string[]>();
  const byPkg = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, path: string) => {
    const list = map.get(key);
    if (list) {
      if (!list.includes(path)) list.push(path);
    } else map.set(key, [path]);
  };
  for (const f of scanned) {
    add(byPkg, f.pkg, f.path);
    for (const d of f.decls) add(byFqn, f.pkg ? `${f.pkg}.${d}` : d, f.path);
  }
  for (const list of [...byFqn.values(), ...byPkg.values()]) list.sort(cmp);

  // Prefixes stop at two segments, so a default-package name never swallows `name.anything`.
  const declared = (segs: string[]): string[] | null => {
    for (let len = segs.length; len >= Math.min(2, segs.length); len--) {
      const hit = byFqn.get(segs.slice(0, len).join('.'));
      if (hit) return hit;
    }
    return null;
  };

  const refs: LangRef[] = [];
  for (const f of scanned) {
    for (const imp of f.imports) {
      if (imp.star) {
        const targets = byPkg.get(imp.path.join('.')) ?? declared(imp.path);
        if (targets) refs.push({ from: f.path, targets, kind: 'wildcard' });
        continue;
      }
      const targets = declared(imp.path);
      if (targets) refs.push({ from: f.path, targets, kind: 'import' });
    }
  }
  return refs;
}
