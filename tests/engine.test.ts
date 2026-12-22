import { describe, expect, it } from 'vitest';
import { withConfig, type DeepPartial, type MetroConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { createEngine, type StageName } from '../src/pipeline/engine';
import { generate } from '../src/pipeline/generate';
import { preprocess } from '../src/pipeline/preprocess';
import { synthetic } from '../src/synthetic/graphs';

describe('isolated-element policy D-07', () => {
  const raw = synthetic('isolated', 600);

  it('drops groups smaller than three files', () => {
    const clean = preprocess(raw, withConfig({}).preprocess);
    expect(clean.isolated.length).toBeGreaterThan(100);
    expect(clean.isolated.every((f) => f.startsWith('scripts/pair') || f.startsWith('tools/lone'))).toBe(true);
    const kept = new Set(clean.files.map((f) => f.id));
    for (const f of clean.isolated) expect(kept.has(f)).toBe(false);
    for (const e of clean.edges) expect(kept.has(e.source) && kept.has(e.target)).toBe(true);
  });

  it('keeps a pinned file from a small group', () => {
    const lone = raw.files.find((f) => f.id.startsWith('tools/lone'))!.id;
    const res = generate(raw, withConfig({ selection: { pinned: [lone] } }));
    expect(res.selected.reasons[lone]).toBe('pinned');
    expect(res.network.stations.some((s) => s.file === lone)).toBe(true);
  });

  it('keeps everything when the rule would leave almost nothing', () => {
    const loose: RawGraph = {
      meta: { owner: 'o', name: 'loose', ref: 'main', treeSha: 't' },
      files: Array.from({ length: 30 }, (_, i) => ({ id: `scripts/s${i}.ts`, loc: 10 })),
      edges: [],
      packages: [],
    };
    expect(preprocess(loose, withConfig({}).preprocess).isolated).toEqual([]);
  });

  it('can be turned off', () => {
    expect(preprocess(raw, withConfig({ preprocess: { minComponentFiles: 1 } }).preprocess).isolated).toEqual([]);
  });
});

describe('stage cache: only affected stages rerun (LA4)', () => {
  const raw = synthetic('sbm', 900);
  const base = withConfig({});
  const someFile = generate(raw, base).selected.selected[0];

  const CASES: [string, DeepPartial<MetroConfig>, StageName[]][] = [
    ['theme', { render: { theme: 'night' } }, ['render']],
    ['labels', { render: { showLabels: false } }, ['layout', 'render']],
    ['station count', { selection: { maxStations: 50 } }, ['select', 'reduce', 'network', 'layout', 'render']],
    ['pinned file', { selection: { pinned: [someFile] } }, ['select', 'reduce', 'network', 'layout', 'render']],
    ['excluded file', { selection: { excluded: [someFile] } }, ['select', 'reduce', 'network', 'layout', 'render']],
    ['station weights', { scoring: { weights: { loc: 0.6 } } }, ['score', 'select', 'reduce', 'network', 'layout', 'render']],
    ['line count', { clustering: { maxLines: 6 } }, ['cluster', 'score', 'select', 'reduce', 'network', 'identity', 'layout', 'render']],
    // The map image head has no type line (v3 PRD R12), so the render stage does not read the identity.
    ['identity weights', { identity: { secondaryRatio: 1.5 } }, ['identity']],
    [
      'analysis scope',
      { preprocess: { includeTests: true } },
      ['preprocess', 'centrality', 'structure', 'aggregate', 'cluster', 'score', 'select', 'reduce', 'network', 'identity', 'layout', 'render'],
    ],
  ];

  for (const [name, change, expected] of CASES) {
    it(`${name}: reruns ${expected.join(', ')}`, () => {
      const engine = createEngine();
      engine.run(raw, base);
      const before = { ...engine.counts };
      const cfg = withConfig(change);
      const res = engine.run(raw, cfg);
      const ran = (Object.keys(engine.counts) as StageName[]).filter((k) => engine.counts[k] > before[k]);
      expect(ran.sort()).toEqual([...expected].sort());
      expect(res.svg).toBe(generate(raw, cfg).svg);
    });
  }

  it('an identical second run reruns nothing', () => {
    const engine = createEngine();
    const a = engine.run(raw, base);
    const before = { ...engine.counts };
    const b = engine.run(raw, withConfig({}));
    expect(engine.counts).toEqual(before);
    expect(b.svg).toBe(a.svg);
  });
});
