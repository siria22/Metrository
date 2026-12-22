// S15: SC2 map controls and SC3 advanced settings on the screen state (M8), with the engine (M3) and a fake GitHub.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { PRESETS } from '../src/design/presets';
import { isTestPath } from '../src/ir/paths';
import type { RawGraph } from '../src/ir/types';
import { EmptyMapError } from '../src/pipeline/draw';
import { createEngine, type Engine } from '../src/pipeline/engine';
import { CollectError, type CollectOptions, type CollectStats, type CollectedSources } from '../src/source/github';
import { build, checkTree, choosePreset, setCounts, setLook, toggleScope, type Store } from '../src/ui/actions';
import { fetchMoreRepository, fetchRepository, type Collection } from '../src/ui/collect';
import { controlsOf, initialControls, ncsShown, toggleCheck, treeRows, withControls } from '../src/ui/controls';
import { chosenArt, failureOf, initialState, openDialog, setRepoInput, type AppState } from '../src/ui/state';
import { loadFixture } from './fixtures';

function memoryStore(start: AppState): Store {
  let state = start;
  return { get: () => state, set: (next) => (state = next) };
}

function collectionOf(raw: RawGraph): Collection {
  return { raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources };
}

const fixed = (c: Collection) => async (_input: string, opts: CollectOptions) => {
  opts.onProgress?.({ phase: 'repo' });
  return c;
};

/** SC2 with the map of `repo` drawn by the real first build (automatic compression on). */
async function mapOf(repo: string, engine: Engine = createEngine()) {
  const store = memoryStore(setRepoInput(initialState('ko'), repo));
  const err = await build(store, { collect: fixed(collectionOf(loadFixture(repo))), engine, frame: async () => {} });
  expect(err).toBeNull();
  return { store, engine };
}

const counts = (s: AppState) => s.view!.draw.result.reduced.report;

describe('OPEN W5: test file names of the other languages', () => {
  it('knows Python, Java and Kotlin test names; plain sources stay sources', () => {
    for (const p of ['pkg/test_models.py', 'pkg/models_test.py', 'src/main/java/a/OrderServiceTest.java', 'core/EngineTests.kt', 'app/UiTest.kts'])
      expect(isTestPath(p), p).toBe(true);
    for (const p of ['pkg/models.py', 'pkg/testing.py', 'pkg/contest.py', 'src/main/java/a/Latest.java', 'core/Contest.kt', 'src/TestUtils.java', 'src/a.ts'])
      expect(isTestPath(p), p).toBe(false);
  });
});

describe('SC2 controls: presets redraw without collecting (AC2-1)', () => {
  const realFetch = globalThis.fetch;
  let calls: string[];
  beforeEach(() => {
    calls = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      return new Response('{}', { status: 500 });
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('every preset sets both counts, redraws within them, and makes no request', async () => {
    const { store, engine } = await mapOf('vitejs/vite');
    const front = engine.counts.preprocess;
    let svg = store.get().view!.draw.result.svg;
    for (const id of ['normal', 'detailed', 'simple'] as const) {
      expect(choosePreset(store, engine, id)).toBeNull();
      const p = PRESETS.find((x) => x.id === id)!;
      const c = controlsOf(store.get());
      expect([c.preset, c.counts.maxLines, c.counts.maxStations]).toEqual([id, p.maxLines, p.maxStations]);
      const r = counts(store.get());
      expect(r.lines).toBeLessThanOrEqual(p.maxLines);
      expect(r.stations).toBeLessThanOrEqual(p.maxStations);
      expect(store.get().view!.draw.result.svg).not.toBe(svg);
      svg = store.get().view!.draw.result.svg;
    }
    expect(calls).toEqual([]);
    expect(engine.counts.preprocess).toBe(front);
  });
});

describe('SC2.2 automatic compression notice (AC2-4)', () => {
  it('hono: the first map is compressed, the controls show the cut values, the card the score before', async () => {
    const { store } = await mapOf('honojs/hono');
    const s = store.get();
    const c = controlsOf(s);
    const note = c.compression!;
    expect(note.applied).toBe(true);
    expect(note.from).toEqual({ maxLines: 12, maxStations: 80, maxCities: 6 });
    expect([c.counts.maxLines, c.counts.maxStations]).toEqual([note.to.maxLines, note.to.maxStations]);
    expect(note.to.maxLines).toBeLessThan(12);
    expect(note.to.maxStations).toBeLessThan(80);
    expect(counts(s).lines < 12 || counts(s).stations < 80).toBe(true);
    expect(note.ncsBefore).toBeGreaterThan(60);
    expect(s.view!.identity.ncs).toBe(note.ncsBefore);
    expect(c.preset).toBe('detailed');
    expect(screenCopy.ko.controls.compressed(ncsShown(note), 12, note.to.maxLines, 80, note.to.maxStations)).toMatch(
      /^복잡도가 \d+\/100이라 노선을 12개에서 \d+개로, 역을 80개에서 \d+개로 줄였습니다\. 노선 수와 역 수로 되돌릴 수 있습니다\.$/,
    );
  });

  it('ky: below the threshold, no notice and the preset values', async () => {
    const { store } = await mapOf('sindresorhus/ky');
    const c = controlsOf(store.get());
    expect(c.compression).toBeNull();
    expect(c.counts).toEqual({ maxLines: 12, maxStations: 80, maxCities: 6 });
  });

  it('a count moved by hand ends the notice; theme and aspect keep it and redraw only the render', async () => {
    const { store, engine } = await mapOf('honojs/hono');
    const before = controlsOf(store.get()).compression;
    const layoutRuns = engine.counts.layout;
    setLook(store, engine, { theme: 'night' });
    expect(controlsOf(store.get()).compression).toBe(before);
    expect(store.get().view!.draw.result.svg).toContain('<svg');
    expect(engine.counts.layout).toBe(layoutRuns);
    setLook(store, engine, { aspect: 'square' });
    const svg = store.get().view!.draw.result.svg;
    const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/)!;
    expect(w).toBe(h);
    setCounts(store, engine, { maxStations: 60 });
    const c = controlsOf(store.get());
    expect(c.compression).toBeNull();
    expect(c.counts.maxStations).toBe(60);
    expect(c.counts.maxCities).toBe(6);
    expect(counts(store.get()).stations).toBeLessThanOrEqual(60);
  });

  it('the station count never goes below two per line', async () => {
    const { store, engine } = await mapOf('sindresorhus/ky');
    setCounts(store, engine, { maxLines: 12, maxStations: 10 });
    expect(controlsOf(store.get()).counts.maxStations).toBe(24);
  });
});

describe('SC3 file tree (AC2-2, PRD R8)', () => {
  it('hono: including any folder without a station brings one of its files onto the map, within the cap', async () => {
    const { store, engine } = await mapOf('honojs/hono');
    const start = store.get();
    // Every folder of the tree, expanded.
    const clean = start.view!.draw.result.clean;
    const folders = new Set<string>();
    for (const f of [...clean.files.map((x) => x.id), ...clean.isolated])
      for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) folders.add(f.slice(0, i));
    const rows = treeRows(start.view!, { ...controlsOf(start), treeOpen: [...folders] });
    expect(rows.filter((r) => r.folder)).toHaveLength(folders.size);
    const empty = rows.filter((r) => r.folder && r.stations === 0);
    expect(empty.length).toBeGreaterThan(0);
    for (const folder of empty) {
      store.set(start);
      expect(checkTree(store, engine, folder.path, 'include')).toBeNull();
      const s = store.get();
      expect(controlsOf(s).error).toBeNull();
      const files = s.view!.draw.result.network.stations.map((st) => st.file);
      expect(files.some((f) => f.startsWith(`${folder.path}/`)), folder.path).toBe(true);
      expect(files.length).toBeLessThanOrEqual(controlsOf(s).counts.maxStations);
      const row = treeRows(s.view!, controlsOf(s)).find((r) => r.path === folder.path.split('/')[0])!;
      expect(row.stations).toBeGreaterThan(0);
    }
  });

  it('refuses a check over the cap with the stations it needs and the stations left; the map stays', async () => {
    const { store, engine } = await mapOf('honojs/hono');
    setCounts(store, engine, { maxLines: 2, maxStations: 10 });
    expect(controlsOf(store.get()).counts.maxStations).toBe(10);
    const files = store.get().view!.draw.result.clean.files.map((f) => f.id);
    const stations = new Set(store.get().view!.draw.result.network.stations.map((s) => s.file));
    let refused = false;
    for (const f of files.filter((x) => !stations.has(x))) {
      const before = store.get();
      checkTree(store, engine, f, 'include');
      const e = controlsOf(store.get()).error;
      if (e?.kind === 'over') {
        refused = true;
        expect(e.path).toBe(f);
        expect(e.extra).toBeGreaterThan(e.remaining);
        expect(store.get().view).toBe(before.view);
        expect(controlsOf(store.get()).tree).toEqual(controlsOf(before).tree);
        expect(screenCopy.ko.advanced.refused(e.path, e.extra, e.remaining)).toContain('더 포함할 수 있는 역');
        break;
      }
    }
    expect(refused).toBe(true);
  });

  it('a preset too small for the included files is refused with the stations they need', async () => {
    const { store, engine } = await mapOf('sindresorhus/ky');
    const view = store.get().view!;
    const pins = view.draw.result.clean.files.map((f) => f.id).slice(0, 40);
    store.set(withControls(store.get(), { tree: { include: pins, exclude: [] } }));
    choosePreset(store, engine, 'detailed');
    const before = store.get();
    choosePreset(store, engine, 'simple');
    const e = controlsOf(store.get()).error;
    expect(e?.kind).toBe('need');
    expect(store.get().view).toBe(before.view);
    expect(controlsOf(store.get()).counts).toEqual(controlsOf(before).counts);
  });

  it('excluding every top folder shows the all-excluded cause instead of an empty map (PRD R3)', async () => {
    const { store, engine } = await mapOf('sindresorhus/ky');
    const view = store.get().view!;
    const tops = treeRows(view, controlsOf(store.get())).map((r) => r.path);
    for (const p of tops) checkTree(store, engine, p, 'exclude');
    expect(controlsOf(store.get()).error).toEqual({ kind: 'all-excluded' });
    expect(store.get().view!.draw.result.network.stations.length).toBeGreaterThan(0);
    expect(screenCopy.ko.errors['all-excluded']).toContain('제외');
  });

  it('a path is never both included and excluded', () => {
    let t = toggleCheck({ include: [], exclude: [] }, 'src', 'include');
    expect(t).toEqual({ include: ['src'], exclude: [] });
    t = toggleCheck(t, 'src', 'exclude');
    expect(t).toEqual({ include: [], exclude: ['src'] });
    expect(toggleCheck(t, 'src', 'exclude')).toEqual({ include: [], exclude: [] });
  });

  it('search shows matches with the folders above them, and nothing for a name that is not there', async () => {
    const { store } = await mapOf('sindresorhus/ky');
    const s = store.get();
    const rows = treeRows(s.view!, { ...controlsOf(s), treeQuery: 'KY.TS' });
    expect(rows.some((r) => r.name.toLowerCase() === 'ky.ts')).toBe(true);
    for (const r of rows.filter((x) => !x.folder)) expect(r.name.toLowerCase()).toContain('ky.ts');
    expect(treeRows(s.view!, { ...controlsOf(s), treeQuery: 'layoutt' })).toEqual([]);
  });
});

// A small repository behind a fake GitHub: 12 sources, a test, a config file and an examples folder.
const SRC: Record<string, string> = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [`src/m${i}.ts`, i ? `import { x } from './m${i - 1}';\nexport const x = ${i};\n` : 'export const x = 0;\n']),
);
const FILES: Record<string, string> = {
  ...SRC,
  'src/m3.test.ts': `import { x } from './m3';\n`,
  'vite.config.ts': `import { x } from './src/m2';\nexport default x;\n`,
  'examples/demo.ts': `import { x } from '../src/m5';\nexport const y = x;\n`,
  'examples/more.ts': `import { y } from './demo';\nexport const z = y;\n`,
};

function fakeGitHub(files: Record<string, string>) {
  const calls: string[] = [];
  const fn = async (input: string) => {
    const url = String(input);
    calls.push(url);
    if (url === 'https://api.github.com/repos/o/fixture') return new Response(JSON.stringify({ name: 'fixture', owner: { login: 'o' }, default_branch: 'main', private: false }));
    if (url.startsWith('https://api.github.com/repos/o/fixture/git/trees/'))
      return new Response(JSON.stringify({ sha: 't', truncated: false, tree: Object.keys(files).map((path) => ({ path, type: 'blob', size: files[path].length, sha: path })) }));
    const prefix = 'https://raw.githubusercontent.com/o/fixture/main/';
    if (url.startsWith(prefix)) {
      const path = decodeURIComponent(url.slice(prefix.length));
      if (path in files) return new Response(files[path]);
    }
    return new Response('nope', { status: 404 });
  };
  return { fn: fn as unknown as typeof fetch, calls };
}

describe('SC3 analysis scope toggles (AC2-3, PRD R9)', () => {
  async function fixtureMap(gh: ReturnType<typeof fakeGitHub>) {
    const engine = createEngine();
    const store = memoryStore(setRepoInput(initialState('ko'), 'o/fixture'));
    // One small group is enough here: the fixture is a single chain.
    const collect = (input: string, opts: CollectOptions) => fetchRepository(input, { ...opts, fetch: gh.fn });
    expect(await build(store, { collect, engine, frame: async () => {} })).toBeNull();
    const deps = { engine, collectMore: (prev: Collection, opts: CollectOptions) => fetchMoreRepository(prev, { ...opts, fetch: gh.fn }) };
    return { store, engine, deps };
  }

  it('turning default excludes off fetches only the new files, and the analysed count and the tree grow', async () => {
    const gh = fakeGitHub(FILES);
    const { store, deps } = await fixtureMap(gh);
    const before = counts(store.get()).files;
    const fetched = gh.calls.length;
    expect(controlsOf(store.get()).defaultExcludes).toBe(true);
    expect(treeRows(store.get().view!, controlsOf(store.get())).some((r) => r.path === 'examples')).toBe(false);
    const seen: (number | null)[] = [];
    const watching: Store = { get: store.get, set: (n) => (seen.push(controlsOf(n).scope?.total ?? null), store.set(n)) };
    expect(await toggleScope(watching, deps, { defaultExcludes: false })).toBeNull();
    const after = store.get();
    expect(controlsOf(after).defaultExcludes).toBe(false);
    expect(controlsOf(after).scope).toBeNull();
    expect(counts(after).files).toBeGreaterThan(before);
    expect(treeRows(after.view!, controlsOf(after)).some((r) => r.path === 'examples')).toBe(true);
    const fresh = gh.calls.slice(fetched);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((u) => /examples\/|vite\.config/.test(u))).toBe(true);
    expect(seen).toContain(0);
    expect(screenCopy.ko.advanced.analyzed(counts(after).files)).toBe(`분석한 파일 ${counts(after).files}개`);
  });

  it('tests toggle brings the test file in; a failed fetch keeps the map and the toggle off', async () => {
    const gh = fakeGitHub(FILES);
    const { store, deps } = await fixtureMap(gh);
    await toggleScope(store, deps, { includeTests: true });
    expect(store.get().view!.draw.result.clean.files.map((f) => f.id)).toContain('src/m3.test.ts');
    await toggleScope(store, deps, { includeTests: false });
    const view = store.get().view;
    const failing = { ...deps, collectMore: async () => Promise.reject(new CollectError('network')) };
    await toggleScope(store, failing, { defaultExcludes: false });
    expect(store.get().view).toBe(view);
    expect(controlsOf(store.get()).defaultExcludes).toBe(true);
    expect(controlsOf(store.get()).scope).toBeNull();
    expect(store.get().failure?.code).toBe('network');
  });
});

describe('a scope fetch in flight (code review)', () => {
  function deferred() {
    let release: (c: Collection) => void = () => {};
    const promise = new Promise<Collection>((r) => (release = r));
    return { promise, release };
  }

  it('controls wait while it runs, and a new build drops it when it lands', async () => {
    const { store, engine } = await mapOf('sindresorhus/ky');
    const d = deferred();
    const pending = toggleScope(store, { engine, collectMore: () => d.promise }, { includeTests: true });
    expect(controlsOf(store.get()).scope).not.toBeNull();
    const view = store.get().view;
    choosePreset(store, engine, 'simple');
    expect(controlsOf(store.get()).preset).toBe('detailed');
    expect(store.get().view).toBe(view);
    await build(store, { collect: fixed(collectionOf(loadFixture('honojs/hono'))), engine, frame: async () => {} });
    const hono = store.get().view;
    expect(hono?.name).toBe('hono');
    d.release(collectionOf(loadFixture('sindresorhus/ky')));
    await pending;
    expect(store.get().view).toBe(hono);
  });
});

describe('error causes (PRD R3, OPEN W4, RC91)', () => {
  it('a zero-station map names its cause', () => {
    expect(failureOf(new EmptyMapError('all-excluded'), 'a/b')).toEqual({ code: 'all-excluded', repo: 'a/b' });
    expect(failureOf(new EmptyMapError('no-source'), 'a/b').code).toBe('no-source');
  });

  it('no-source names the six analysed languages in both screen languages', () => {
    for (const lang of ['TypeScript', 'JavaScript', 'Kotlin', 'Java', 'Python', 'Rust']) {
      expect(screenCopy.ko.errors['no-source']).toContain(lang);
      expect(screenCopy.en.errors['no-source']).toContain(lang);
    }
  });

  it('a new build starts from the preset with no tree checks; theme, aspect and scope stay', async () => {
    const { store, engine } = await mapOf('sindresorhus/ky');
    choosePreset(store, engine, 'normal');
    setLook(store, engine, { theme: 'night' });
    store.set(withControls(store.get(), { tree: { include: ['source'], exclude: [] }, treeQuery: 'x' }));
    await build(store, { collect: fixed(collectionOf(loadFixture('sindresorhus/ky'))), engine, frame: async () => {} });
    const c = controlsOf(store.get());
    expect([c.preset, c.counts.maxLines, c.theme, c.tree.include.length, c.treeQuery]).toEqual(['normal', 9, 'night', 0, '']);
    expect(initialControls().defaultExcludes).toBe(true);
  });
});

describe('the download dialog starts from the chosen theme and aspect (OPEN W7, IA SC2.12, SC2.13)', () => {
  it('defaults before any choice, then follows the map controls', async () => {
    expect(chosenArt(initialState('ko'))).toEqual({ theme: 'paper', aspect: 'auto' });
    const { store, engine } = await mapOf('sindresorhus/ky');
    expect(chosenArt(store.get())).toEqual({ theme: 'paper', aspect: 'auto' });
    setLook(store, engine, { theme: 'night', aspect: 'landscape' });
    expect(chosenArt(store.get())).toEqual({ theme: 'night', aspect: 'landscape' });
    const d = openDialog(store.get()).dialog!;
    expect([d.theme, d.aspect]).toEqual(['night', 'landscape']);
  });

  it('the 비율 segment uses the dialog aspect names, one set per language (OPEN W8)', () => {
    expect('aspects' in screenCopy.ko.controls).toBe(false);
    expect(Object.values(screenCopy.ko.download.aspects)).toEqual(['자동', '가로', '정사각']);
  });
});
