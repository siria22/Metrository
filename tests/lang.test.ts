// AC1-3: one fixed bundle per language; the analyzer's edge list must equal the bundle's expected list.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRawGraph } from '../src/lang/build';
import { isBuildPath, isFetchableSource } from '../src/ir/paths';
import type { RawGraph } from '../src/ir/types';

const ROOT = join(__dirname, 'fixtures', 'lang');
const LANGS = ['kotlin', 'java', 'python', 'rust'] as const;

function walk(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(join(dir, e.name), rel));
    else out.push(rel);
  }
  return out.sort();
}

function bundle(lang: string): { raw: RawGraph; expected: string[]; paths: string[] } {
  const dir = join(ROOT, lang);
  const paths = walk(dir).filter((p) => p !== 'expected.txt');
  const read = (p: string) => readFileSync(join(dir, p), 'utf8');
  const isManifest = (p: string) => /(^|\/)(package\.json|Cargo\.toml)$/.test(p);
  const raw = buildRawGraph({
    meta: { owner: 'fixture', name: lang, ref: 'main', treeSha: 't' },
    sources: paths.filter((p) => !isManifest(p)).map((path) => ({ path, content: read(path) })),
    packageJsons: paths.filter(isManifest).map((path) => ({ path, content: read(path) })),
  });
  const expected = read('expected.txt')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
  return { raw, expected, paths };
}

const edgeLine = (e: { source: string; target: string; kind: string }) => `${e.source} -> ${e.target} : ${e.kind}`;

describe('other-language import extraction (AC1-3)', () => {
  for (const lang of LANGS) {
    it(`${lang}: the edge list equals the expected list`, () => {
      const { raw, expected } = bundle(lang);
      expect(expected.length).toBeGreaterThan(0);
      expect(raw.edges.map(edgeLine).sort()).toEqual([...expected].sort());
    });

    it(`${lang}: every edge stays inside the input, so no external import became an edge`, () => {
      const { raw } = bundle(lang);
      const ids = new Set(raw.files.map((f) => f.id));
      for (const e of raw.edges) {
        expect(ids.has(e.source), e.id).toBe(true);
        expect(ids.has(e.target), e.id).toBe(true);
        expect(e.source).not.toBe(e.target);
      }
    });
  }

  it('tags each file with its language and keeps edge order stable', () => {
    const { raw } = bundle('kotlin');
    expect(raw.files.find((f) => f.id.endsWith('Main.kt'))?.lang).toBe('kotlin');
    expect(raw.files.find((f) => f.id.endsWith('Checks.java'))?.lang).toBe('java');
    expect(bundle('kotlin').raw.edges).toEqual(raw.edges);
  });

  it('reads Rust crate folders from Cargo.toml as workspace packages', () => {
    expect(bundle('rust').raw.packages).toEqual(['crates/app', 'crates/core-lib']);
  });

  it('resolves Rust paths without Cargo.toml by treating src/lib.rs and src/main.rs as crate roots', () => {
    const raw = buildRawGraph({
      meta: { owner: 'o', name: 'r', ref: 'main', treeSha: 't' },
      sources: [
        { path: 'src/main.rs', content: 'mod a;\nuse crate::a::b::Thing;\n' },
        { path: 'src/a/mod.rs', content: 'pub mod b;\n' },
        { path: 'src/a/b.rs', content: 'use super::super::a;\npub struct Thing;\n' },
      ],
      packageJsons: [],
    });
    expect(raw.edges.map(edgeLine).sort()).toEqual([
      'src/a/b.rs -> src/a/mod.rs : import',
      'src/a/mod.rs -> src/a/b.rs : reexport',
      'src/main.rs -> src/a/b.rs : import',
      'src/main.rs -> src/a/mod.rs : import',
    ]);
  });

  it('fetches the new source extensions and skips their build folders', () => {
    for (const p of ['a/B.kt', 'a/B.java', 'a/b.py', 'src/lib.rs']) expect(isFetchableSource(p), p).toBe(true);
    for (const p of ['target/debug/build/x.rs', 'venv/lib/x.py', '.venv/lib/python3.12/site-packages/y/z.py']) {
      expect(isBuildPath(p), p).toBe(true);
      expect(isFetchableSource(p), p).toBe(false);
    }
    expect(isFetchableSource('build.gradle.kts')).toBe(false);
  });
});
