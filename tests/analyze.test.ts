import { describe, expect, it } from 'vitest';
import { extractSpecifiers } from '../src/lang/imports';
import { buildRawGraph } from '../src/lang/build';
import { CollectError, parseRepoInput } from '../src/source/github';
import { fetchRepository } from '../src/ui/collect';

const FIXTURE: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'fixture' }),
  'src/index.ts': `
import { a } from './a';
import b from "./b/index";
import './side-effect';
import type { T } from './types';
import {
  one,
  two,
} from './multi';
// import { gone } from './gone';
/* import x from './x' */
import React from 'react';
const url = "http://example.com/a"; // not an import
export const main = () => a + b;
`,
  'src/a.ts': `export * from './c';\nexport { d } from '../lib/d';\n`,
  'src/b/index.ts': `const c = require('../c');\nconst lazy = () => import('./lazy');\nmodule.exports = { c, lazy };\n`,
  'src/c.tsx': `import { util } from '@/util';\nimport x from './esm.js';\nexport default function C() { return util(x); }\n`,
  'src/esm.ts': `export default 1;\n`,
  'src/util.ts': `export const util = (v: number) => v;\n`,
  'src/types.ts': `export type T = string;\n`,
  'src/multi.ts': `export const one = 1, two = 2;\n`,
  'src/side-effect.js': `console.log('side');\n`,
  'src/b/lazy.ts': `export const lazy = true;\n`,
  'lib/d.js': `module.exports = require('lodash');\n`,
  'packages/ui/package.json': JSON.stringify({ name: '@fx/ui', main: 'dist/index.js' }),
  'packages/ui/src/index.ts': `import { a } from '../../../src/a';\nexport * from './button';\n`,
  'packages/ui/src/button.tsx': `export const Button = 1;\n`,
  'packages/app/src/main.ts': `import { Button } from '@fx/ui';\nimport { Button as B2 } from '@fx/ui/src/button';\nimport missing from './nowhere';\n`,
};

const EXPECTED = [
  'lib/d.js<-src/a.ts:reexport',
  'packages/ui/src/button.tsx<-packages/app/src/main.ts:import',
  'packages/ui/src/button.tsx<-packages/ui/src/index.ts:reexport',
  'packages/ui/src/index.ts<-packages/app/src/main.ts:import',
  'src/a.ts<-packages/ui/src/index.ts:import',
  'src/a.ts<-src/index.ts:import',
  'src/b/index.ts<-src/index.ts:import',
  'src/b/lazy.ts<-src/b/index.ts:dynamic',
  'src/c.tsx<-src/a.ts:reexport',
  'src/c.tsx<-src/b/index.ts:require',
  'src/esm.ts<-src/c.tsx:import',
  'src/multi.ts<-src/index.ts:import',
  'src/side-effect.js<-src/index.ts:import',
  'src/types.ts<-src/index.ts:import',
  'src/util.ts<-src/c.tsx:import',
];

function fixtureRaw() {
  const sources = Object.entries(FIXTURE)
    .filter(([p]) => !p.endsWith('package.json'))
    .map(([path, content]) => ({ path, content }));
  const packageJsons = Object.entries(FIXTURE)
    .filter(([p]) => p.endsWith('package.json'))
    .map(([path, content]) => ({ path, content }));
  return buildRawGraph({
    meta: { owner: 'o', name: 'fixture', ref: 'main', treeSha: 't' },
    sources,
    packageJsons,
  });
}

describe('extractSpecifiers', () => {
  it('finds import forms and ignores comments', () => {
    const specs = extractSpecifiers(FIXTURE['src/index.ts']).map((s) => `${s.kind}:${s.spec}`);
    expect(specs).toEqual([
      'import:./a',
      'import:./b/index',
      'import:./side-effect',
      'import:./types',
      'import:./multi',
      'import:react',
    ]);
  });

  it('reads require, dynamic import and re-export', () => {
    expect(extractSpecifiers(FIXTURE['src/b/index.ts'])).toEqual([
      { spec: '../c', kind: 'require' },
      { spec: './lazy', kind: 'dynamic' },
    ]);
    expect(extractSpecifiers(FIXTURE['src/a.ts'])).toEqual([
      { spec: './c', kind: 'reexport' },
      { spec: '../lib/d', kind: 'reexport' },
    ]);
  });
});

describe('buildRawGraph (LA4)', () => {
  it('resolves exactly the expected edges', () => {
    const raw = fixtureRaw();
    const got = raw.edges.map((e) => `${e.target}<-${e.source}:${e.kind}`).sort();
    expect(got).toEqual(EXPECTED);
  });

  it('records files with LOC and workspace packages', () => {
    const raw = fixtureRaw();
    expect(raw.files.map((f) => f.id)).toContain('src/c.tsx');
    expect(raw.files.find((f) => f.id === 'src/a.ts')?.loc).toBe(2);
    expect(raw.packages).toEqual(['packages/ui']);
  });
});

describe('parseRepoInput', () => {
  it('accepts owner/repo and GitHub URLs', () => {
    expect(parseRepoInput('vitejs/vite')).toEqual({ owner: 'vitejs', repo: 'vite' });
    expect(parseRepoInput(' https://github.com/vitejs/vite.git ')).toEqual({ owner: 'vitejs', repo: 'vite' });
    expect(parseRepoInput('github.com/a/b/tree/dev')).toEqual({ owner: 'a', repo: 'b', ref: 'dev' });
    expect(parseRepoInput('not a repo')).toBeNull();
  });
});

function fakeFetch(files: Record<string, string>, opts: { status?: number; headers?: Record<string, string> } = {}) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    const respond = (status: number, body: string, headers: Record<string, string> = {}) =>
      new Response(body, { status, headers });
    if (opts.status) return respond(opts.status, '{}', opts.headers);
    if (url === 'https://api.github.com/repos/o/fixture') {
      return respond(200, JSON.stringify({ name: 'fixture', owner: { login: 'o' }, default_branch: 'main' }));
    }
    if (url === 'https://api.github.com/repos/o/fixture/git/trees/main?recursive=1') {
      const tree = Object.keys(files).map((path) => ({ path, type: 'blob', size: files[path].length, sha: 'x' }));
      tree.push({ path: 'src', type: 'tree', size: 0, sha: 'y' });
      tree.push({ path: 'node_modules/react/index.js', type: 'blob', size: 10, sha: 'z' });
      tree.push({ path: 'README.md', type: 'blob', size: 10, sha: 'w' });
      return respond(200, JSON.stringify({ sha: 'tree1', tree, truncated: false }));
    }
    const prefix = 'https://raw.githubusercontent.com/o/fixture/main/';
    if (url.startsWith(prefix)) {
      const path = decodeURIComponent(url.slice(prefix.length));
      if (path in files) return respond(200, files[path]);
    }
    return respond(404, 'nope');
  };
  return { fn: fn as unknown as typeof fetch, calls };
}

describe('fetchRepository (LA4)', () => {
  it('builds a RawGraph from tree and raw contents', async () => {
    const { fn, calls } = fakeFetch(FIXTURE);
    const res = await fetchRepository('o/fixture', { fetch: fn });
    expect(res.raw.meta).toEqual({ owner: 'o', name: 'fixture', ref: 'main', treeSha: 'tree1' });
    expect(res.raw.edges.map((e) => `${e.target}<-${e.source}:${e.kind}`).sort()).toEqual(EXPECTED);
    expect(calls.filter((c) => c.startsWith('https://api.github.com'))).toHaveLength(2);
    expect(calls.some((c) => c.includes('node_modules'))).toBe(false);
    expect(calls.some((c) => c.includes('README'))).toBe(false);
  });

  it('leaves tests, configs and side folders out of the download unless tests are asked for', async () => {
    const files = {
      ...FIXTURE,
      'src/a.test.ts': `import { a } from './a';\n`,
      'vite.config.ts': `export default {};\n`,
      'examples/demo.ts': `import { a } from '../src/a';\n`,
    };
    const plain = fakeFetch(files);
    const res = await fetchRepository('o/fixture', { fetch: plain.fn });
    expect(plain.calls.some((c) => /a\.test|vite\.config|examples/.test(c))).toBe(false);
    expect(res.stats.skippedOther).toBe(3);
    const withTests = fakeFetch(files);
    const res2 = await fetchRepository('o/fixture', { fetch: withTests.fn, includeTests: true });
    expect(res2.raw.files.map((f) => f.id)).toContain('src/a.test.ts');
    expect(withTests.calls.some((c) => /vite\.config|examples/.test(c))).toBe(false);
  });

  it('caps the number of fetched source files', async () => {
    const { fn } = fakeFetch(FIXTURE);
    const res = await fetchRepository('o/fixture', { fetch: fn, maxFiles: 5 });
    expect(res.raw.files).toHaveLength(5);
    expect(res.stats.cappedFiles).toBe(Object.keys(FIXTURE).filter((p) => !p.endsWith('.json')).length - 5);
  });

  it('maps GitHub failures to error codes', async () => {
    await expect(fetchRepository('o/fixture', { fetch: fakeFetch({}, { status: 404 }).fn })).rejects.toMatchObject({
      code: 'not-found-or-private',
    });
    const limited = fakeFetch({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }).fn;
    await expect(fetchRepository('o/fixture', { fetch: limited })).rejects.toMatchObject({ code: 'rate-limit' });
    await expect(fetchRepository('???', { fetch: limited })).rejects.toBeInstanceOf(CollectError);
  });

  it('reports a repository without JS/TS sources', async () => {
    // v2 R5 analyzes Python too, so the repository holds a language outside the analyzer instead.
    const { fn } = fakeFetch({ 'main.go': 'package main' });
    await expect(fetchRepository('o/fixture', { fetch: fn })).rejects.toMatchObject({ code: 'no-source' });
  });
});
