// S28: SC3 files not fetched (R21) and files left off the map (R22) on the screen state (M8), with the engine (M3)
// and a fake GitHub. AC4-1: a scope toggle that fetches no new file goes back and says so; AC4-2: three failed files
// are named above the map, and the tree shows analysed files minus stations.
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { createEngine } from '../src/pipeline/engine';
import type { CollectOptions } from '../src/source/github';
import { build, redraw, toggleScope, type Store } from '../src/ui/actions';
import { fetchMoreRepository, fetchRepository, receivedNothingNew, type Collection } from '../src/ui/collect';
import { controlsOf, excludedFiles, mapNotices, unfetchedFiles } from '../src/ui/controls';
import { initialState, setRepoInput, type AppState } from '../src/ui/state';

function memoryStore(start: AppState): Store {
  let state = start;
  return { get: () => state, set: (next) => (state = next) };
}

// 24 chained sources (two folders, so the map has room for left-out files), a test file, a config file and an
// examples folder: both scope toggles bring new files in.
const SRC: Record<string, string> = Object.fromEntries(
  Array.from({ length: 24 }, (_, i) => [
    `${i < 12 ? 'src' : 'lib'}/m${i}.ts`,
    i ? `import { x as y } from '${i === 12 ? '../src' : '.'}/m${i - 1}';\nexport const x = y + ${i};\n` : 'export const x = 0;\n',
  ]),
);
const FILES: Record<string, string> = {
  ...SRC,
  'src/m3.test.ts': `import { x } from './m3';\n`,
  'vite.config.ts': `import { x } from './src/m2';\nexport default x;\n`,
  'examples/demo.ts': `import { x } from '../src/m5';\nexport const y = x;\n`,
  'examples/more.ts': `import { y } from './demo';\nexport const z = y;\n`,
};

const RAW = 'https://raw.githubusercontent.com/o/fixture/main/';

/** A fake GitHub. File bodies in `failing` always fail with a network error; `all` makes every body fail. */
function fakeGitHub() {
  const failing = new Set<string>();
  const state = { all: false, bodies: 0 };
  const fn = async (input: string) => {
    const url = String(input);
    if (url === 'https://api.github.com/repos/o/fixture') return new Response(JSON.stringify({ name: 'fixture', owner: { login: 'o' }, default_branch: 'main', private: false }));
    if (url.startsWith('https://api.github.com/repos/o/fixture/git/trees/'))
      return new Response(JSON.stringify({ sha: 't', truncated: false, tree: Object.keys(FILES).map((path) => ({ path, type: 'blob', size: FILES[path].length, sha: path })) }));
    if (url.startsWith(RAW)) {
      const path = decodeURIComponent(url.slice(RAW.length));
      state.bodies++;
      if (state.all || failing.has(path)) throw new TypeError('Failed to fetch');
      if (path in FILES) return new Response(FILES[path]);
    }
    return new Response('nope', { status: 404 });
  };
  return { fn: fn as unknown as typeof fetch, failing, state };
}

async function fixtureMap(gh: ReturnType<typeof fakeGitHub>) {
  const engine = createEngine();
  const store = memoryStore(setRepoInput(initialState('ko'), 'o/fixture'));
  const collect = (input: string, opts: CollectOptions) => fetchRepository(input, { ...opts, fetch: gh.fn });
  expect(await build(store, { collect, engine, frame: async () => {} })).toBeNull();
  const deps = { engine, collectMore: (prev: Collection, opts: CollectOptions) => fetchMoreRepository(prev, { ...opts, fetch: gh.fn }) };
  return { store, engine, deps };
}

const report = (s: AppState) => s.view!.draw.result.reduced.report;
const ko = screenCopy.ko;

describe('AC4-1 (negative): a scope toggle whose file fetches all fail goes back (R21)', () => {
  it('tests on, then default excludes off: each toggle reverts, says why, and keeps the count and the map', async () => {
    const gh = fakeGitHub();
    const { store, deps } = await fixtureMap(gh);
    store.set({ ...store.get(), controls: { ...controlsOf(store.get()), advancedOpen: true } });
    gh.state.all = true;
    const cases: [{ includeTests?: boolean; defaultExcludes?: boolean }, 'tests' | 'defaults', string][] = [
      [{ includeTests: true }, 'tests', '새 파일을 하나도 받지 못해 테스트 파일 포함을 되돌렸어요. 네트워크 연결을 확인하고 다시 켜 주세요.'],
      [{ defaultExcludes: false }, 'defaults', '새 파일을 하나도 받지 못해 기본 제외를 되돌렸어요. 네트워크 연결을 확인하고 다시 꺼 주세요.'],
    ];
    let toggles = 0;
    for (const [patch, toggle, text] of cases) {
      const before = store.get();
      const files = report(before).files;
      const svg = before.view!.draw.result.svg;
      const bodies = gh.state.bodies;
      await toggleScope(store, deps, patch);
      const after = store.get();
      expect(gh.state.bodies).toBeGreaterThan(bodies);
      const ctl = controlsOf(after);
      expect(ctl.includeTests).toBe(false);
      expect(ctl.defaultExcludes).toBe(true);
      expect(ctl.scope).toBeNull();
      expect(ctl.error).toEqual({ kind: 'unfetched', toggle });
      const notices = mapNotices(after);
      expect(notices).toEqual([{ kind: 'error', error: { kind: 'unfetched', toggle } }]);
      expect(ko.advanced.scopeUnfetched(toggle)).toBe(text);
      expect(text.startsWith('새 파일을 하나도 받지 못해')).toBe(true);
      expect(after.view).toBe(before.view);
      expect(report(after).files).toBe(files);
      expect(after.view!.draw.result.svg).toBe(svg);
      toggles++;
    }
    expect(toggles).toBe(2);
  });

  it('a toggle that brings no new path (tests off) and one that gets its files do not revert', async () => {
    const gh = fakeGitHub();
    const { store, deps } = await fixtureMap(gh);
    await toggleScope(store, deps, { includeTests: true });
    expect(controlsOf(store.get()).includeTests).toBe(true);
    expect(controlsOf(store.get()).error).toBeNull();
    gh.state.all = true;
    await toggleScope(store, deps, { includeTests: false });
    expect(controlsOf(store.get()).includeTests).toBe(false);
    expect(controlsOf(store.get()).error).toBeNull();
  });

  it('receivedNothingNew: no new body and more failures than before; a path filled or nothing asked is not', () => {
    const coll = (paths: string[], failed: number) =>
      ({ stats: { failed }, sources: { input: { sources: paths.map((path) => ({ path, content: '' })) } } }) as unknown as Collection;
    expect(receivedNothingNew(coll(['a', 'b'], 0), coll(['a', 'b'], 2))).toBe(true);
    expect(receivedNothingNew(coll(['a', 'b'], 1), coll(['a', 'b'], 3))).toBe(true);
    expect(receivedNothingNew(coll(['a', 'b'], 1), coll(['a', 'b'], 1))).toBe(false);
    expect(receivedNothingNew(coll(['a', 'b'], 0), coll(['a', 'b', 'c'], 2))).toBe(false);
    expect(receivedNothingNew(coll(['a', 'b'], 0), coll(['a'], 0))).toBe(false);
  });
});

describe('AC4-2: three failed files are named, and the files left off the map are counted (R21, R22)', () => {
  it('the first map says 「파일 3개를 받지 못해 빼고 그렸어요.」 and the tree line is analysed − stations', async () => {
    const gh = fakeGitHub();
    for (const p of ['src/m10.ts', 'lib/m20.ts', 'lib/m23.ts']) gh.failing.add(p);
    const { store, engine } = await fixtureMap(gh);
    const s = store.get();
    expect(unfetchedFiles(s.view!)).toBe(3);
    expect(ko.map.unfetched(3)).toBe('파일 3개를 받지 못해 빼고 그렸어요.');
    // On SC2 (the first map, advanced settings folded) the notice is already there.
    expect(controlsOf(s).advancedOpen).toBe(false);
    expect(mapNotices(s)).toContainEqual({ kind: 'unfetched', files: 3 });
    const r = report(s);
    expect(r.stations).toBeGreaterThan(0);
    expect(excludedFiles(s.view!)).toBe(r.files - r.stations);
    // The image head says the same counts the subtraction uses.
    const head = s.view!.draw.result.svg.match(/(\d+) files?, (\d+) stations?/)!;
    expect(Number(head[1]) - Number(head[2])).toBe(excludedFiles(s.view!));
    expect(ko.advanced.excluded(excludedFiles(s.view!))).toBe(`현재 노선도에서 제외된 파일: ${r.files - r.stations}개`);
    // Fewer stations to show: more files left off, the line follows the redraw.
    redraw(store, engine, { ...controlsOf(store.get()), counts: { ...controlsOf(store.get()).counts, maxLines: 2, maxStations: 10 } });
    const t = report(store.get());
    expect(excludedFiles(store.get().view!)).toBe(t.files - t.stations);
    expect(excludedFiles(store.get().view!)).toBeGreaterThan(excludedFiles(s.view!));
  });

  it('no failed file, no notice', async () => {
    const { store } = await fixtureMap(fakeGitHub());
    expect(unfetchedFiles(store.get().view!)).toBe(0);
    expect(mapNotices(store.get()).some((n) => n.kind === 'unfetched')).toBe(false);
  });
});
