// S9: preset values, tree include and exclude, automatic compression, zero-station error (M3).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withConfig, type DeepPartial, type MetroConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { drawMap, EmptyMapError } from '../src/pipeline/draw';
import { createEngine, type StageName } from '../src/pipeline/engine';
import { representationMetrics } from '../src/pipeline/metrics';
import { applyPreset, compressPreset, type PresetValues } from '../src/pipeline/preset';
import { SelectionError } from '../src/pipeline/select';
import { admitTree, EMPTY_TREE, resolveTree, TreeCheckError, type TreeSelection } from '../src/pipeline/tree';
import { synthetic, SYNTHETIC_KINDS } from '../src/synthetic/graphs';
import { loadFixture } from './fixtures';
import { shuffled } from './helpers';

// Preset table values from OPEN D13; the table itself belongs to M9 (S2).
const PRESETS: [string, PresetValues][] = [
  ['simple', { maxLines: 6, maxStations: 30, maxCities: 3 }],
  ['normal', { maxLines: 9, maxStations: 50, maxCities: 4 }],
  ['detailed', { maxLines: 12, maxStations: 80, maxCities: 6 }],
];
const DETAILED = PRESETS[2][1];
const manual = (partial: DeepPartial<MetroConfig> = {}) => withConfig({ ...partial, compression: { auto: false } });
const under = (folder: string) => (f: string) => f.startsWith(`${folder}/`);

function foldersOf(files: string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const segs = f.split('/');
    for (let i = 1; i < segs.length; i++) out.add(segs.slice(0, i).join('/'));
  }
  return [...out].sort();
}

afterEach(() => vi.unstubAllGlobals());

describe('presets come in through Config (AC2-1 engine part)', () => {
  const raw = loadFixture('vitejs/vite');

  it('switching presets reruns engine stages only, with zero network requests', () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in a preset switch')));
    vi.stubGlobal('fetch', fetchSpy);
    const engine = createEngine();
    const first = drawMap(engine, raw, applyPreset(manual(), DETAILED));
    const scopeStages: StageName[] = ['preprocess', 'centrality', 'structure', 'aggregate'];
    const before = Object.fromEntries(scopeStages.map((s) => [s, engine.counts[s]]));
    const svgs = [first.result.svg];
    // CASES D-2, D-3, D-4: detailed to normal, back to detailed, then simple.
    for (const [name, p] of [PRESETS[1], PRESETS[2], PRESETS[0]]) {
      const d = drawMap(engine, raw, applyPreset(manual(), p));
      expect(d.compression.applied, name).toBe(false);
      expect(d.compression.to, name).toEqual(p);
      expect(d.result.network.lines.length, name).toBeLessThanOrEqual(p.maxLines);
      expect(d.result.network.stations.length, name).toBeLessThanOrEqual(p.maxStations);
      expect(d.result.clustered.cities.length, name).toBeLessThanOrEqual(p.maxCities);
      svgs.push(d.result.svg);
    }
    // each switch draws a different map; back to detailed draws the first map again
    for (let i = 1; i < svgs.length; i++) expect(svgs[i]).not.toBe(svgs[i - 1]);
    expect(svgs[2]).toBe(first.result.svg);
    expect(fetchSpy).toHaveBeenCalledTimes(0);
    for (const s of scopeStages) expect(engine.counts[s], s).toBe(before[s]);
  });

  it('the station cap never drops below two stations per line', () => {
    const cfg = applyPreset(manual(), { maxLines: 12, maxStations: 10, maxCities: 6 });
    expect(cfg.selection.maxStations).toBe(24);
    expect(drawMap(createEngine(), raw, cfg).result.network.stations.length).toBeLessThanOrEqual(24);
  });
});

describe('tree checks: the deepest check wins (SYSTEM §4-3, OPEN D10)', () => {
  const raw = synthetic('sbm', 200);
  const cfg = applyPreset(manual(), PRESETS[0][1]);
  const engine = createEngine();
  const base = drawMap(engine, raw, cfg);
  const stations = (d: { result: { network: { stations: { file: string }[] } } }) => d.result.network.stations.map((s) => s.file);
  const filesIn = (folder: string) => base.result.clean.files.map((f) => f.id).filter(under(folder));
  // sbm paths are src/block<b>/part<p>/f<i>.ts: three folder levels.
  const withStation = foldersOf(stations(base)).filter((f) => f.split('/').length === 2);

  it('an included file inside an excluded folder is the only station from that folder', () => {
    const folder = 'src/block1';
    const file = filesIn(folder).find((f) => !stations(base).includes(f))!;
    const d = drawMap(engine, raw, cfg, { include: [file], exclude: [folder] });
    expect(stations(d).filter(under(folder))).toEqual([file]);
    expect(d.tree.pinned).toContain(file);
  });

  it('an excluded file inside an included folder leaves only that file out', () => {
    const folder = withStation[0];
    const top = stations(base).filter(under(folder));
    expect(top.length).toBeGreaterThan(0);
    const d = drawMap(engine, raw, cfg, { include: [folder], exclude: top });
    for (const f of top) expect(stations(d)).not.toContain(f);
    expect(stations(d).filter(under(folder)).length).toBeGreaterThan(0);
    expect(d.tree.excluded).toEqual([...top].sort());
  });

  it('an included folder inside an excluded folder keeps its own files', () => {
    const d = drawMap(engine, raw, cfg, { include: ['src/block3/part1'], exclude: ['src'] });
    expect(stations(d).length).toBeGreaterThan(0);
    for (const f of stations(d)) expect(f.startsWith('src/block3/part1/')).toBe(true);
  });

  it('a folder that already has a station adds nothing', () => {
    const folder = withStation[1];
    expect(stations(base).some(under(folder))).toBe(true);
    const d = drawMap(engine, raw, cfg, { include: [folder], exclude: [] });
    expect(d.tree.pinned).toEqual([]);
    expect(d.tree.folders).toEqual([{ path: folder, file: expect.any(String), via: 'station' }]);
    expect(d.result.svg).toBe(base.result.svg);
  });

  it('one path both included and excluded is a conflict', () => {
    expect(() => drawMap(engine, raw, cfg, { include: ['src/block5'], exclude: ['src/block5/'] })).toThrow(SelectionError);
  });

  it('paths outside the analysis scope are reported and ignored', () => {
    const d = drawMap(engine, raw, cfg, { include: ['nowhere/x.ts'], exclude: ['gone'] });
    expect(d.tree.unknown).toEqual(['gone', 'nowhere/x.ts']);
    expect(d.result.svg).toBe(base.result.svg);
  });

  it('checks that need more stations than the cap are refused with the room left (R8, OPEN FB5)', () => {
    const all = base.result.clean.files.map((f) => f.id);
    const small: TreeSelection = { include: all.slice(0, 5), exclude: [] };
    const big: TreeSelection = { include: all.slice(0, 31), exclude: [] };
    expect(() => drawMap(engine, raw, cfg, big)).toThrow(TreeCheckError);
    const adm = admitTree(engine, raw, cfg, small, big);
    expect(adm.accepted).toBe(false);
    if (adm.accepted) return;
    expect(adm.tree).toBe(small);
    expect(adm.need).toBeGreaterThan(30);
    expect(adm.resolution.cap).toBe(30);
    expect(adm.resolution.remaining).toBe(30 - adm.resolution.need);
    expect(adm.resolution.remaining).toBeGreaterThan(0);
  });

  it('pins packed into one line still leave every other line its two stations', () => {
    const lines = base.result.clustered.lines;
    const line = lines.reduce((a, b) => (b.files.length > a.files.length ? b : a));
    const fit = 30 - 2 * (lines.length - 1);
    expect(line.files.length).toBeGreaterThan(fit);
    const fits = admitTree(engine, raw, cfg, EMPTY_TREE, { include: line.files.slice(0, fit), exclude: [] });
    expect(fits.accepted).toBe(true);
    expect(fits.resolution.remaining).toBe(0);
    expect(drawMap(engine, raw, cfg, fits.tree).result.network.stations.length).toBe(30);
    // one more pin is within the cap by count, but the other lines would lose their minimum
    const over = admitTree(engine, raw, cfg, fits.tree, { include: line.files.slice(0, fit + 1), exclude: [] });
    expect(over.accepted).toBe(false);
    if (!over.accepted) expect(over.need).toBe(31);
  });

  it('every admitted check set draws without a selection error and keeps every pin', () => {
    const order = shuffled(base.result.clean.files.map((f) => f.id), 9);
    let current = EMPTY_TREE;
    let refused = 0;
    for (let n = 1; n <= 40; n += 3) {
      const next: TreeSelection = { include: order.slice(0, n), exclude: [] };
      const adm = admitTree(engine, raw, cfg, current, next);
      if (!adm.accepted) {
        refused++;
        expect(adm.need).toBeGreaterThan(30);
        continue;
      }
      current = adm.tree;
      const d = drawMap(engine, raw, cfg, current);
      expect(d.result.network.stations.length).toBeLessThanOrEqual(30);
      for (const f of next.include) expect(stations(d)).toContain(f);
      expect(d.tree.remaining).toBeGreaterThanOrEqual(0);
    }
    expect(refused).toBeGreaterThan(0);
  });
});

describe('folder include guarantees a station (AC2-2 engine part)', () => {
  // Denominator: every folder without a station, one include each; the cap is never exceeded.
  const measure = (raw: RawGraph, preset: PresetValues, layout: boolean) => {
    const engine = createEngine();
    const cfg = applyPreset(manual(), preset);
    const base = drawMap(engine, raw, cfg);
    const stationFiles = new Set(base.result.network.stations.map((s) => s.file));
    const empty = foldersOf([...base.result.clean.files.map((f) => f.id), ...base.result.clean.isolated]).filter(
      (folder) => ![...stationFiles].some(under(folder)),
    );
    expect(base.tree.remaining).toBeGreaterThan(0);
    let met = 0;
    for (const folder of empty) {
      const adm = admitTree(engine, raw, cfg, EMPTY_TREE, { include: [folder], exclude: [] });
      expect(adm.accepted, folder).toBe(true);
      let files: string[];
      let count: number;
      if (layout) {
        const d = drawMap(engine, raw, cfg, adm.tree);
        files = d.result.network.stations.filter((s) => d.result.layout.positions[s.id]).map((s) => s.file);
        count = d.result.network.stations.length;
      } else {
        const res = resolveTree(engine, raw, cfg, adm.tree);
        const plan = engine.plan(raw, { ...cfg, selection: { ...cfg.selection, pinned: res.pinned, excluded: res.excluded } });
        files = plan.network.stations.map((s) => s.file);
        count = files.length;
      }
      expect(files.some(under(folder)), folder).toBe(true);
      expect(count, folder).toBeLessThanOrEqual(preset.maxStations);
      met++;
    }
    return { folders: empty.length, met };
  };

  // CASES E-1 and E-2 run on vite right after the simple preset (D-4): measured on the drawn map.
  it('vite, simple: every folder without a station gets one on the drawn map', () => {
    const r = measure(loadFixture('vitejs/vite'), PRESETS[0][1], true);
    expect(r.folders).toBeGreaterThan(0);
    expect(r.met).toBe(r.folders);
  });

  it('vite, detailed (the default preset): every folder without a station gets one (plan only)', () => {
    const r = measure(loadFixture('vitejs/vite'), DETAILED, false);
    expect(r.folders).toBeGreaterThan(0);
    expect(r.met).toBe(r.folders);
  });

  it('hono, detailed: every folder without a station gets one (plan only)', () => {
    const r = measure(loadFixture('honojs/hono'), DETAILED, false);
    expect(r.met).toBe(r.folders);
    expect(r.folders).toBeGreaterThan(10);
  });

  it('manymodules 600, simple: every folder without a station gets one (plan only)', () => {
    const r = measure(synthetic('manymodules', 600), PRESETS[0][1], false);
    expect(r.met).toBe(r.folders);
    expect(r.folders).toBeGreaterThan(100);
  });
});

describe('automatic compression (AC2-4 engine part, OPEN YT-2)', () => {
  // The 28 inputs of AC3-2: fixtures 4 and test graphs 12 at 200 and 600 files, drawn with the
  // default preset (detailed, OPEN D13). Inputs above NCS 60 are the AC2-4 denominator.
  const inputs: [string, () => RawGraph][] = [
    ...['sindresorhus/ky', 'honojs/hono', 'expressjs/express', 'vitejs/vite'].map((r) => [r, () => loadFixture(r)] as [string, () => RawGraph]),
    ...[200, 600].flatMap((n) => SYNTHETIC_KINDS.map((k) => [`${k}-${n}`, () => synthetic(k, n)] as [string, () => RawGraph])),
  ];
  const over: string[] = [];

  for (const [name, load] of inputs)
    it(`${name}: compresses exactly when NCS is above 60`, () => {
      const raw = load();
      const engine = createEngine();
      const cfg = withConfig({});
      const d = drawMap(engine, raw, cfg);
      const plain = engine.plan(raw, cfg);
      expect(d.compression.ncsBefore).toBeCloseTo(representationMetrics(plain.network).ncs, 9);
      expect(d.compression.from).toEqual(DETAILED);
      if (d.compression.ncsBefore > 60) {
        over.push(name);
        expect(d.compression.applied).toBe(true);
        expect(d.compression.to).toEqual({ maxLines: 7, maxStations: 48, maxCities: 4 });
        expect(d.result.network.lines.length).toBeLessThanOrEqual(7);
        expect(d.result.network.stations.length).toBeLessThanOrEqual(48);
        expect(d.result.network.lines.length < 12 || d.result.network.stations.length < 80).toBe(true);
      } else {
        expect(d.compression.applied).toBe(false);
        expect(d.compression.to).toEqual(DETAILED);
        expect(d.config.clustering.maxLines).toBe(12);
        expect(d.config.selection.maxStations).toBe(80);
      }
    });

  it('at least one input is above the threshold, and hono is one of them', () => {
    expect(over.length).toBeGreaterThan(0);
    expect(over).toContain('honojs/hono');
  });

  it('compression happens once and only when auto is on', () => {
    const raw = loadFixture('honojs/hono');
    const engine = createEngine();
    const auto = drawMap(engine, raw, withConfig({}));
    expect(auto.compression.applied).toBe(true);
    // the compressed result is final: drawing it again with auto off keeps those values
    const again = drawMap(engine, raw, { ...auto.config, compression: { ...auto.config.compression, auto: false } });
    expect(again.compression.applied).toBe(false);
    expect(again.result.svg).toBe(auto.result.svg);
    // a user who sets the values back by hand gets the preset map
    const back = drawMap(engine, raw, applyPreset(manual(), DETAILED));
    expect(back.compression.applied).toBe(false);
    expect(back.result.network.stations.length).toBe(80);
  });

  it('cuts all three values to 60 percent, rounded, at least 1', () => {
    expect(compressPreset(DETAILED, 0.6)).toEqual({ maxLines: 7, maxStations: 48, maxCities: 4 });
    expect(compressPreset({ maxLines: 9, maxStations: 50, maxCities: 4 }, 0.6)).toEqual({ maxLines: 5, maxStations: 30, maxCities: 2 });
    expect(compressPreset({ maxLines: 6, maxStations: 30, maxCities: 3 }, 0.6)).toEqual({ maxLines: 4, maxStations: 18, maxCities: 2 });
    expect(compressPreset({ maxLines: 1, maxStations: 2, maxCities: 1 }, 0.6)).toEqual({ maxLines: 1, maxStations: 1, maxCities: 1 });
  });
});

describe('a map without stations is an error with a cause (PRD R3, OPEN FB8)', () => {
  const meta = { owner: 'o', name: 'n', ref: 'main', treeSha: 't' };
  const cause = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      if (e instanceof EmptyMapError) return e.code;
      throw e;
    }
    return 'drawn';
  };

  it('no file of a supported language', () => {
    expect(cause(() => drawMap(createEngine(), { meta, files: [], edges: [], packages: [] }, withConfig({})))).toBe('no-source');
  });

  it('only files outside the analysis scope', () => {
    const raw: RawGraph = { meta, files: [{ id: 'test/a.test.ts', loc: 10 }, { id: 'test/b.test.ts', loc: 12 }], edges: [], packages: [] };
    expect(cause(() => drawMap(createEngine(), raw, withConfig({})))).toBe('no-source');
  });

  it('every file excluded in the tree', () => {
    const raw = synthetic('sbm', 200);
    const tops = [...new Set(raw.files.map((f) => f.id.split('/')[0]))];
    expect(cause(() => drawMap(createEngine(), raw, withConfig({}), { include: [], exclude: tops }))).toBe('all-excluded');
    expect(cause(() => drawMap(createEngine(), raw, withConfig({}), { include: [raw.files[0].id], exclude: tops }))).toBe('drawn');
  });
});

describe('drawMap is reproducible', () => {
  it('same input, or the same input in another order, gives the same map and notes', () => {
    const raw = loadFixture('honojs/hono');
    const tree: TreeSelection = { include: ['src/adapter'], exclude: ['src/middleware'] };
    const a = drawMap(createEngine(), raw, withConfig({}), tree);
    const mixed = { ...raw, files: shuffled(raw.files, 3), edges: shuffled(raw.edges, 5), packages: [...raw.packages].reverse() };
    const b = drawMap(createEngine(), mixed, withConfig({}), tree);
    expect(b.result.svg).toBe(a.result.svg);
    expect(b.compression).toEqual(a.compression);
    expect(b.tree).toEqual(a.tree);
  });
});
