import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRawGraph } from '../src/analyze/build';
import { withConfig } from '../src/ir/config';
import { GraphFormatError, parseRawGraph, serializeRawGraph, validateRawGraph } from '../src/ir/graph-io';
import type { RawGraph } from '../src/ir/types';
import { generate } from '../src/pipeline/generate';
import { synthetic } from '../src/synthetic/graphs';
import { FIXTURE_REPOS, fixturePath } from './fixtures';

const BASE_KINDS = ['star', 'path', 'cycle', 'grid', 'caveman', 'sbm', 'components'] as const;

describe('graph JSON round trip (LA1)', () => {
  for (const kind of BASE_KINDS) {
    it(`${kind}: saving and loading gives the same artwork`, () => {
      const raw = synthetic(kind, 300);
      const text = serializeRawGraph(raw);
      const back = parseRawGraph(text);
      expect(back).toEqual(raw);
      expect(serializeRawGraph(back)).toBe(text);
      const cfg = withConfig({});
      expect(generate(back, cfg).svg).toBe(generate(raw, cfg).svg);
    });
  }

  for (const repo of FIXTURE_REPOS) {
    it(`fixture ${repo}: loads, validates and round-trips`, () => {
      const path = fixturePath(repo);
      expect(existsSync(path), `missing fixture ${path}`).toBe(true);
      const text = readFileSync(path, 'utf8');
      const raw = parseRawGraph(text);
      expect(validateRawGraph(raw)).toEqual([]);
      expect(raw.files.length).toBeGreaterThan(5);
      const again = parseRawGraph(serializeRawGraph(raw));
      const cfg = withConfig({});
      expect(generate(again, cfg).svg).toBe(generate(raw, cfg).svg);
    });
  }

  it('rejects text that is not a saved graph', () => {
    const code = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return e instanceof GraphFormatError ? e.code : 'other';
      }
      return 'none';
    };
    expect(code(() => parseRawGraph('{not json'))).toBe('bad-json');
    expect(code(() => parseRawGraph(JSON.stringify({ format: 'something-else' })))).toBe('bad-format');
    expect(code(() => parseRawGraph(JSON.stringify({ format: 'metrository.rawgraph/1', meta: {}, files: 'x', edges: [], packages: [] })))).toBe('bad-shape');
  });
});

describe('graph validator (LA1)', () => {
  const good = (): RawGraph => ({
    meta: { owner: 'o', name: 'n', ref: 'main', treeSha: 't' },
    files: [
      { id: 'a.ts', loc: 1 },
      { id: 'b.ts', loc: 1 },
      { id: 'c.ts', loc: 1 },
    ],
    edges: [
      { id: 'a.ts>b.ts:import', source: 'a.ts', target: 'b.ts', kind: 'import', weight: 1 },
      { id: 'b.ts>c.ts:import', source: 'b.ts', target: 'c.ts', kind: 'import', weight: 1 },
    ],
    packages: [],
  });

  it('finds nothing in a clean graph', () => {
    expect(validateRawGraph(good())).toEqual([]);
  });

  it('catches each planted defect', () => {
    const g = good();
    g.edges.push({ id: 'a.ts>zz.ts:import', source: 'a.ts', target: 'zz.ts', kind: 'import', weight: 1 });
    g.files.push({ id: 'b.ts', loc: 3 });
    g.edges.push({ id: 'a.ts>b.ts:import', source: 'a.ts', target: 'c.ts', kind: 'import', weight: 1 });
    g.edges.push({ id: 'c.ts>c.ts:import', source: 'c.ts', target: 'c.ts', kind: 'import', weight: 1 });
    const kinds = validateRawGraph(g).map((i) => `${i.kind}:${i.id}`);
    expect(kinds).toEqual(['dangling-edge:a.ts>zz.ts:import', 'duplicate-edge:a.ts>b.ts:import', 'duplicate-file:b.ts', 'self-loop:c.ts>c.ts:import']);
  });
});

describe('package.json exports subpaths (LA1)', () => {
  const files: Record<string, string> = {
    'packages/core/package.json': JSON.stringify({
      name: '@fx/core',
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './jsx-runtime': './dist/jsx/runtime.js',
        './http': { import: './dist/adapters/http-client.mjs', require: './dist/cjs/adapters/http-client.cjs' },
        './adapters/*': { import: './dist/adapters/*.mjs' },
        './package.json': './package.json',
      },
    }),
    'packages/core/src/index.ts': `export const core = 1;\n`,
    'packages/core/src/jsx/runtime.ts': `export const jsx = 1;\n`,
    'packages/core/src/adapters/http-client.ts': `export const http = 1;\n`,
    'packages/core/src/adapters/deno/index.ts': `export const deno = 1;\n`,
    'packages/str/package.json': JSON.stringify({ name: 'str-pkg', exports: './src/main.ts' }),
    'packages/str/src/main.ts': `export const s = 1;\n`,
    'apps/web/src/main.ts': [
      `import { core } from '@fx/core';`,
      `import { jsx } from '@fx/core/jsx-runtime';`,
      `import { http } from '@fx/core/http';`,
      `import { deno } from '@fx/core/adapters/deno';`,
      `import { s } from 'str-pkg';`,
      `import nope from '@fx/core/missing';`,
    ].join('\n'),
  };

  it('resolves exact, conditional, wildcard and string exports to source files', () => {
    const raw = buildRawGraph({
      meta: { owner: 'o', name: 'x', ref: 'main', treeSha: 't' },
      sources: Object.entries(files)
        .filter(([p]) => !p.endsWith('package.json'))
        .map(([path, content]) => ({ path, content })),
      packageJsons: Object.entries(files)
        .filter(([p]) => p.endsWith('package.json'))
        .map(([path, content]) => ({ path, content })),
    });
    expect(raw.edges.map((e) => e.target).sort()).toEqual([
      'packages/core/src/adapters/deno/index.ts',
      'packages/core/src/adapters/http-client.ts',
      'packages/core/src/index.ts',
      'packages/core/src/jsx/runtime.ts',
      'packages/str/src/main.ts',
    ]);
  });
});
