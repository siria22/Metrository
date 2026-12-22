// Rust: a token scanner, a module tree built from `mod` declarations, and `use` path resolution (SYSTEM §4-2).
import { basename, cmp, dirname, normalizePath, stripExt } from '../ir/util';
import type { SourceFile } from '../ir/types';
import type { LangRef } from './refs';

interface Tok {
  v: string;
  /** Identifier. Raw identifiers (`r#type`) are identifiers but never keywords. */
  id: boolean;
  raw?: boolean;
  /** Contents of a string literal (only kept for `#[path = "..."]`). */
  str?: string;
}

const ID_START = /[\p{L}_]/u;
const ID_PART = /[\p{L}\p{N}_]/u;

/** Tokens outside comments, strings and char literals; lifetimes are dropped. */
export function tokenizeRust(code: string): Tok[] {
  const toks: Tok[] = [];
  const n = code.length;
  let i = 0;

  const readString = (start: number): { end: number; text: string } => {
    let j = start + 1;
    while (j < n && code[j] !== '"') j += code[j] === '\\' ? 2 : 1;
    return { end: Math.min(n, j + 1), text: code.slice(start + 1, Math.min(j, n)) };
  };
  /** `start` points at the first `#` or the quote after an `r` prefix. */
  const readRawString = (start: number): { end: number; text: string } | null => {
    let j = start;
    let hashes = 0;
    while (code[j] === '#') {
      hashes++;
      j++;
    }
    if (code[j] !== '"') return null;
    const close = '"' + '#'.repeat(hashes);
    const end = code.indexOf(close, j + 1);
    if (end < 0) return { end: n, text: code.slice(j + 1) };
    return { end: end + close.length, text: code.slice(j + 1, end) };
  };

  while (i < n) {
    const c = code[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f') {
      i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      let depth = 0;
      while (i < n) {
        if (code[i] === '/' && code[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (code[i] === '*' && code[i + 1] === '/') {
          depth--;
          i += 2;
          if (depth === 0) break;
        } else i++;
      }
      continue;
    }
    if (c === '"') {
      const s = readString(i);
      toks.push({ v: '""', id: false, str: s.text });
      i = s.end;
      continue;
    }
    if (c === "'") {
      // Char literal or lifetime.
      if (code[i + 1] === '\\') {
        let j = i + 2;
        while (j < n && code[j] !== "'" && code[j] !== '\n') j++;
        i = j + 1;
        toks.push({ v: "''", id: false });
        continue;
      }
      const cp = code.codePointAt(i + 1);
      const w = cp !== undefined && cp > 0xffff ? 2 : 1;
      if (code[i + 1 + w] === "'") {
        i += 2 + w;
        toks.push({ v: "''", id: false });
        continue;
      }
      i++;
      while (i < n && ID_PART.test(code[i])) i++;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < n && ID_PART.test(code[j])) j++;
      const word = code.slice(i, j);
      if ((word === 'r' || word === 'br' || word === 'cr') && (code[j] === '"' || code[j] === '#')) {
        if (word === 'r' && code[j] === '#' && ID_START.test(code[j + 1] ?? '')) {
          let k = j + 2;
          while (k < n && ID_PART.test(code[k])) k++;
          toks.push({ v: code.slice(j + 1, k), id: true, raw: true });
          i = k;
          continue;
        }
        const s = readRawString(j);
        if (s) {
          toks.push({ v: '""', id: false, str: s.text });
          i = s.end;
          continue;
        }
      }
      if ((word === 'b' || word === 'c') && code[j] === '"') {
        const s = readString(j);
        toks.push({ v: '""', id: false, str: s.text });
        i = s.end;
        continue;
      }
      if (word === 'b' && code[j] === "'") {
        let k = j + 1;
        if (code[k] === '\\') k += 2;
        while (k < n && code[k] !== "'" && code[k] !== '\n') k++;
        toks.push({ v: "''", id: false });
        i = k + 1;
        continue;
      }
      toks.push({ v: word, id: true });
      i = j;
      continue;
    }
    if (c >= '0' && c <= '9') {
      let j = i + 1;
      while (j < n && /\w/.test(code[j])) j++;
      toks.push({ v: code.slice(i, j), id: false });
      i = j;
      continue;
    }
    if (c === ':' && code[i + 1] === ':') {
      toks.push({ v: '::', id: false });
      i += 2;
      continue;
    }
    toks.push({ v: c, id: false });
    i++;
  }
  return toks;
}

export interface UsePath {
  segs: string[];
  star: boolean;
  /** Path started with `::` (an external crate in edition 2018 and later). */
  global: boolean;
}

export interface RustItem {
  /** Inline modules (`mod a { ... }`) the item sits in, outermost first. */
  inline: string[];
  pub: boolean;
}

export interface RustModDecl extends RustItem {
  name: string;
  /** `#[path = "..."]` on the declaration. */
  path?: string;
}

export interface RustUse extends RustItem {
  paths: UsePath[];
}

export interface RustFile {
  mods: RustModDecl[];
  uses: RustUse[];
  /** Every inline module path declared in the file. */
  inlineMods: string[][];
  externCrates: string[];
}

const kw = (t: Tok | undefined, v: string) => !!t && t.id && !t.raw && t.v === v;

/** Expands a use tree (`a::{b, c::*}`) into flat paths. */
function parseUseTree(toks: Tok[]): UsePath[] {
  let k = 0;
  const out: UsePath[] = [];
  const tree = (prefix: string[], global: boolean) => {
    if (toks[k]?.v === '::') {
      if (prefix.length === 0) global = true;
      k++;
    }
    const segs = [...prefix];
    for (;;) {
      const t = toks[k];
      if (!t) break;
      if (t.v === '*') {
        k++;
        out.push({ segs, star: true, global });
        return;
      }
      if (t.v === '{') {
        k++;
        while (k < toks.length && toks[k].v !== '}') {
          if (toks[k].v === ',') {
            k++;
            continue;
          }
          if (kw(toks[k], 'self') && (toks[k + 1]?.v === ',' || toks[k + 1]?.v === '}' || kw(toks[k + 1], 'as'))) {
            k++;
            if (kw(toks[k], 'as')) k += 2;
            out.push({ segs, star: false, global });
            continue;
          }
          const before = k;
          tree(segs, global);
          if (k === before) k++;
        }
        k++;
        return;
      }
      if (t.id) {
        segs.push(t.v);
        k++;
        if (toks[k]?.v === '::') {
          k++;
          continue;
        }
        if (kw(toks[k], 'as')) k += 2;
        out.push({ segs, star: false, global });
        return;
      }
      k++;
      return;
    }
  };
  tree([], false);
  return out;
}

/** `mod` declarations, inline modules, `use` trees and `extern crate` names of one file. */
export function scanRust(code: string): RustFile {
  const toks = tokenizeRust(code);
  const out: RustFile = { mods: [], uses: [], inlineMods: [], externCrates: [] };
  const stack: (string | null)[] = [];
  let pendingInline: string | null = null;
  let pendingPath: string | undefined;
  let pubEnd = -1;
  const inline = () => stack.filter((s): s is string => s !== null);

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.v === '{') {
      stack.push(pendingInline);
      if (pendingInline !== null) out.inlineMods.push(inline());
      pendingInline = null;
      continue;
    }
    if (t.v === '}') {
      stack.pop();
      continue;
    }
    if (t.v === '#') {
      // Attribute: #[...] or #![...]. Remember `path = "..."`.
      let j = k + 1;
      if (toks[j]?.v === '!') j++;
      if (toks[j]?.v !== '[') continue;
      let depth = 0;
      const start = j;
      for (; j < toks.length; j++) {
        if (toks[j].v === '[') depth++;
        else if (toks[j].v === ']' && --depth === 0) break;
      }
      if (kw(toks[start + 1], 'path') && toks[start + 2]?.v === '=' && toks[start + 3]?.str !== undefined) {
        pendingPath = toks[start + 3].str;
      }
      k = j;
      continue;
    }
    if (kw(t, 'pub')) {
      let j = k + 1;
      if (toks[j]?.v === '(') {
        let depth = 0;
        for (; j < toks.length; j++) {
          if (toks[j].v === '(') depth++;
          else if (toks[j].v === ')' && --depth === 0) break;
        }
        j++;
      }
      pubEnd = j;
      k = j - 1;
      continue;
    }
    const isPub = pubEnd === k;
    if (kw(t, 'mod') && toks[k + 1]?.id) {
      const name = toks[k + 1].v;
      if (toks[k + 2]?.v === ';') {
        out.mods.push({ name, inline: inline(), pub: isPub, ...(pendingPath !== undefined ? { path: pendingPath } : {}) });
        k += 2;
      } else if (toks[k + 2]?.v === '{') {
        pendingInline = name;
        k += 1;
      }
      pendingPath = undefined;
      continue;
    }
    if (kw(t, 'use')) {
      let j = k + 1;
      let depth = 0;
      for (; j < toks.length; j++) {
        if (toks[j].v === '{') depth++;
        else if (toks[j].v === '}') depth--;
        else if (toks[j].v === ';' && depth <= 0) break;
        if (depth < 0) break;
      }
      out.uses.push({ paths: parseUseTree(toks.slice(k + 1, j)), inline: inline(), pub: isPub });
      k = j;
      continue;
    }
    if (kw(t, 'extern') && kw(toks[k + 1], 'crate') && toks[k + 2]?.id) {
      out.externCrates.push(toks[k + 2].v);
      k += 2;
      continue;
    }
    if (t.id && !kw(t, 'unsafe')) pendingPath = undefined;
  }
  return out;
}

interface CargoInfo {
  dir: string;
  libName?: string;
  libPath?: string;
  bins: string[];
  edition?: string;
}

/** The few `Cargo.toml` keys the resolver needs; `[workspace]`-only manifests give no crate. */
export function parseCargo(path: string, text: string): CargoInfo | null {
  const dir = normalizePath(dirname(normalizePath(path)));
  let section = '';
  let pkgName: string | undefined;
  let edition: string | undefined;
  let libName: string | undefined;
  let libPath: string | undefined;
  const bins: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '').trim();
    const head = /^\[\[?\s*([^\]]+?)\s*\]\]?$/.exec(line);
    if (head) {
      section = head[1];
      continue;
    }
    // `edition.workspace = true` or `edition = { workspace = true }`: inherited, so a current edition.
    if (section === 'package' && /^edition\b/.test(line) && !/^edition\s*=\s*"/.test(line)) edition = '2021';
    const kv = /^([\w.-]+)\s*=\s*"([^"]*)"/.exec(line);
    if (!kv) continue;
    const [, key, value] = kv;
    if (section === 'package' && key === 'name') pkgName = value;
    else if (section === 'package' && key === 'edition') edition = value;
    else if (section === 'lib' && key === 'name') libName = value;
    else if (section === 'lib' && key === 'path') libPath = value;
    else if (section === 'bin' && key === 'path') bins.push(value);
  }
  if (pkgName === undefined) return null;
  return { dir, libName: (libName ?? pkgName).replace(/-/g, '_'), libPath, bins, edition: edition ?? '2015' };
}

interface Crate {
  root: string;
  edition: string;
  /** Module path (joined by `::`) to the file that holds it. */
  modules: Map<string, string>;
}

const join = (...parts: string[]) => normalizePath(parts.filter((p) => p !== '').join('/'));
const key = (segs: string[]) => segs.join('::');

/**
 * Builds one module tree per crate root (lib, main, `src/bin`, examples, tests, benches) from `mod` declarations,
 * then resolves `use` paths: `crate::`, `self::`, `super::`, workspace crate names (from `Cargo.toml`, dashes to
 * underscores) and edition-2018 relative paths. A path links the file of its longest module prefix; `*` gives kind
 * `wildcard`. `mod x;` is itself an edge to the child file. `pub use` and `pub mod` are kind `reexport`.
 */
export function analyzeRust(files: SourceFile[], manifests: SourceFile[]): LangRef[] {
  const set = new Set(files.map((f) => f.path));
  const scanned = new Map(files.map((f) => [f.path, scanRust(f.content.replace(/\r\n?/g, '\n'))]));

  let cargos = manifests
    .map((m) => parseCargo(m.path, m.content))
    .filter((c): c is CargoInfo => c !== null)
    .sort((a, b) => cmp(a.dir, b.dir));
  if (cargos.length === 0) {
    // No manifest: every src/lib.rs or src/main.rs marks a crate named after its folder.
    const dirs = [...new Set(files.map((f) => f.path).filter((p) => /(^|\/)src\/(lib|main)\.rs$/.test(p)).map((p) => dirname(dirname(p))))];
    cargos = dirs.sort(cmp).map((dir) => ({ dir, libName: dir === '' ? undefined : basename(dir).replace(/-/g, '_'), bins: [], edition: '2021' }));
  }

  const crates: Crate[] = [];
  const libByName = new Map<string, Crate>();
  for (const c of cargos) {
    const edition = c.edition ?? '2021';
    const lib = join(c.dir, c.libPath ?? 'src/lib.rs');
    const roots: string[] = [];
    const bins = [join(c.dir, 'src/main.rs'), ...c.bins.map((b) => join(c.dir, b))];
    const sub = (folder: string) =>
      files
        .map((f) => f.path)
        .filter((p) => {
          const rest = p.startsWith(`${join(c.dir, folder)}/`) ? p.slice(join(c.dir, folder).length + 1) : null;
          return rest !== null && (/^[^/]+\.rs$/.test(rest) || /^[^/]+\/main\.rs$/.test(rest));
        })
        .sort(cmp);
    for (const r of [lib, ...bins, ...sub('src/bin'), ...sub('examples'), ...sub('tests'), ...sub('benches')]) {
      if (set.has(r) && !roots.includes(r)) roots.push(r);
    }
    for (const root of roots) {
      const crate: Crate = { root, edition, modules: new Map() };
      crates.push(crate);
      if (root === lib && c.libName && !libByName.has(c.libName)) libByName.set(c.libName, crate);
    }
  }

  const refs: LangRef[] = [];
  /** File -> the crate and module path it was first reached with. */
  const home = new Map<string, { crate: Crate; path: string[] }>();
  const modRefs: LangRef[] = [];

  for (const crate of crates) {
    const queue: { file: string; path: string[] }[] = [{ file: crate.root, path: [] }];
    crate.modules.set('', crate.root);
    const seen = new Set<string>();
    while (queue.length) {
      const { file, path } = queue.shift()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (!home.has(file)) home.set(file, { crate, path });
      const info = scanned.get(file);
      if (!info) continue;
      for (const im of info.inlineMods) crate.modules.set(key([...path, ...im]), file);
      const isModRs = file === crate.root || basename(file) === 'mod.rs';
      const modDir = isModRs ? dirname(file) : join(dirname(file), stripExt(basename(file)));
      for (const m of info.mods) {
        const dir = join(modDir, ...m.inline);
        const candidates = m.path !== undefined
          ? [m.inline.length ? join(dir, m.path) : join(dirname(file), m.path)]
          : [join(dir, `${m.name}.rs`), join(dir, m.name, 'mod.rs')];
        const child = candidates.find((p) => set.has(p));
        if (!child) continue;
        const childPath = [...path, ...m.inline, m.name];
        if (!crate.modules.has(key(childPath))) crate.modules.set(key(childPath), child);
        queue.push({ file: child, path: childPath });
        if (home.get(file)?.crate === crate) modRefs.push({ from: file, targets: [child], kind: m.pub ? 'reexport' : 'import' });
      }
    }
  }

  /** File of the longest module prefix of `abs` (at least `min` segments long). */
  const fileOf = (crate: Crate, abs: string[], min: number): string | null => {
    for (let len = abs.length; len >= min; len--) {
      const hit = crate.modules.get(key(abs.slice(0, len)));
      if (hit) return hit;
    }
    return null;
  };

  const resolve = (file: string, inline: string[], p: UsePath): string | null => {
    const at = home.get(file);
    const segs = p.segs;
    const first = segs[0];
    if (first === undefined) return null;
    const external = (name: string, rest: string[]) => {
      const lib = libByName.get(name);
      return lib ? fileOf(lib, rest, 0) : null;
    };
    if (p.global) return external(first, segs.slice(1));
    if (!at) return first === 'crate' || first === 'self' || first === 'super' ? null : external(first, segs.slice(1));
    const here = [...at.path, ...inline];
    if (first === 'crate') return fileOf(at.crate, segs.slice(1), 0);
    if (first === 'self' || first === 'super') {
      let base = here;
      let k = 0;
      if (first === 'self') k = 1;
      while (segs[k] === 'super') {
        base = base.slice(0, -1);
        k++;
      }
      return fileOf(at.crate, [...base, ...segs.slice(k)], base.length);
    }
    // Edition 2018+: a name in scope (child module) first, then an external crate. Edition 2015: crate root.
    if (at.crate.modules.has(key([...here, first]))) return fileOf(at.crate, [...here, ...segs], here.length + 1);
    if (at.crate.edition === '2015' && at.crate.modules.has(key([first]))) return fileOf(at.crate, segs, 1);
    return external(first, segs.slice(1));
  };

  for (const [file, info] of [...scanned].sort((a, b) => cmp(a[0], b[0]))) {
    for (const u of info.uses) {
      const plain = new Set<string>();
      const star = new Set<string>();
      for (const p of u.paths) {
        const hit = resolve(file, u.inline, p);
        if (hit) (p.star ? star : plain).add(hit);
      }
      if (plain.size) refs.push({ from: file, targets: [...plain].sort(cmp), kind: u.pub ? 'reexport' : 'import' });
      if (star.size) refs.push({ from: file, targets: [...star].sort(cmp), kind: 'wildcard' });
    }
    for (const name of info.externCrates) {
      const lib = libByName.get(name);
      if (lib) refs.push({ from: file, targets: [lib.root], kind: 'import' });
    }
  }
  return [...modRefs, ...refs];
}

/** Crate folders (from `Cargo.toml`), repository root excluded — workspace package roots for the RawGraph. */
export function rustPackageRoots(manifests: SourceFile[]): string[] {
  return manifests
    .map((m) => parseCargo(m.path, m.content))
    .filter((c): c is CargoInfo => c !== null && c.dir !== '')
    .map((c) => c.dir);
}
