import { describe, expect, it } from 'vitest';
import { placementFor } from '../src/identity/archetypes';
import { withConfig, type LayoutStrategy } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import type { MetroResult } from '../src/pipeline/generate';
import { generate } from '../src/pipeline/generate';
import { synthetic, workspaces } from '../src/synthetic/graphs';
import { loadFixture } from './fixtures';
import { isOctilinear, passThroughs } from './helpers';

function geometry(res: MetroResult) {
  for (const e of res.layout.edges)
    for (let i = 0; i + 1 < e.grid.length; i++) {
      const dx = e.grid[i + 1].x - e.grid[i].x;
      const dy = e.grid[i + 1].y - e.grid[i].y;
      expect(isOctilinear(dx, dy), `${e.a}-${e.b}${e.intercity ? ' intercity' : ''} piece ${dx},${dy}`).toBe(true);
    }
  const pts = Object.values(res.layout.positions);
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThanOrEqual(res.layout.cell - 1e-9);
  expect(passThroughs(res)).toBe(0);
}

function boxesApart(res: MetroResult) {
  const b = res.layout.cities;
  for (let i = 0; i < b.length; i++)
    for (let j = i + 1; j < b.length; j++) {
      const w = Math.min(b[i].x + b[i].width, b[j].x + b[j].width) - Math.max(b[i].x, b[j].x);
      const h = Math.min(b[i].y + b[i].height, b[j].y + b[j].height) - Math.max(b[i].y, b[j].y);
      expect(w > 0 && h > 0, `${b[i].id} overlaps ${b[j].id}`).toBe(false);
    }
}

describe('multi-city maps (LA7)', () => {
  const cfg = withConfig({});

  it('separate packages with no imports between them form an archipelago', () => {
    const res = generate(synthetic('components', 600), cfg);
    expect(res.clustered.cities.length).toBeGreaterThanOrEqual(2);
    expect(res.network.intercity).toEqual([]);
    expect(res.identity.urban).toBe('Archipelago');
    expect(res.layout.cities).toHaveLength(res.clustered.cities.length);
    boxesApart(res);
    geometry(res);
  });

  describe('loosely coupled workspace packages', () => {
    const raw = workspaces(600);
    const res = generate(raw, cfg);
    const cityOfFile = new Map(res.clustered.lines.flatMap((l) => l.files.map((f) => [f, l.city] as [string, string])));
    const fileOf = new Map(res.network.stations.map((s) => [s.id, s.file]));

    it('split into cities joined by intercity rail', () => {
      expect(res.clustered.cities.map((c) => c.name)).toEqual(['app', 'core', 'ui']);
      expect(res.identity.urban).toBe('Intercity Network');
      expect(res.network.intercity.length).toBeGreaterThanOrEqual(1);
    });

    it('rail runs only where cities really import each other, and traces back to the imports', () => {
      const edges = new Map(res.clean.edges.map((e) => [e.id, e]));
      for (const link of res.network.intercity) {
        const fa = fileOf.get(link.a)!;
        const fb = fileOf.get(link.b)!;
        expect(cityOfFile.get(fa)).toBe(link.cityA);
        expect(cityOfFile.get(fb)).toBe(link.cityB);
        expect(link.cityA).not.toBe(link.cityB);
        const real = res.clean.edges.filter((e) => {
          const pair = [cityOfFile.get(e.source), cityOfFile.get(e.target)].sort().join();
          return pair === [link.cityA, link.cityB].sort().join();
        });
        expect(real.length).toBe(link.weight);
        expect(link.weight).toBeGreaterThan(0);
        // The provenance is a chain of clean imports joining the two end files.
        expect(link.provenance.length).toBeGreaterThan(0);
        const chain = link.provenance.map((id) => edges.get(id)!);
        expect(chain.every(Boolean)).toBe(true);
        const ends = new Set([chain[0].source, chain[0].target, chain[chain.length - 1].source, chain[chain.length - 1].target]);
        expect(ends.has(fa) && ends.has(fb)).toBe(true);
        for (let i = 0; i + 1 < chain.length; i++) {
          const shared = [chain[i].source, chain[i].target].filter((f) => f === chain[i + 1].source || f === chain[i + 1].target);
          expect(shared.length).toBeGreaterThan(0);
        }
        // Both ends read as interchanges.
        for (const s of [link.a, link.b]) expect(res.network.stations.find((x) => x.id === s)!.interchange).toBe(true);
      }
      // No transfer or shared station crosses a city border.
      for (const t of res.network.transfers) expect(cityOfFile.get(fileOf.get(t.a)!)).toBe(cityOfFile.get(fileOf.get(t.b)!));
      for (const s of res.network.stations) {
        const cities = new Set(s.lines.map((l) => res.clustered.lines.find((x) => x.id === l)!.city));
        expect(cities.size).toBe(1);
      }
    });

    it('station budgets add up within the maximum, city by city', () => {
      const total = Object.values(res.selected.budget).reduce((s, v) => s + v, 0);
      expect(total).toBeLessThanOrEqual(cfg.selection.maxStations);
      expect(res.selected.selected.length).toBeLessThanOrEqual(cfg.selection.maxStations);
      for (const c of res.clustered.cities) {
        expect(c.lines.length).toBeGreaterThanOrEqual(1);
        expect(c.lines.reduce((s, l) => s + res.selected.budget[l], 0)).toBeGreaterThan(0);
      }
      expect(res.clustered.lines.length).toBeLessThanOrEqual(cfg.clustering.maxLines);
    });

    it('city areas do not overlap and the map keeps the layout rules', () => {
      boxesApart(res);
      geometry(res);
      expect((res.svg.match(/class="city"/g) ?? []).length).toBe(res.clustered.cities.length);
      expect((res.svg.match(/class="ic"/g) ?? []).length).toBe(2 * res.network.intercity.length);
    });
  });

  it('a city whose files are all excluded takes no area and breaks nothing', () => {
    const raw = workspaces(600);
    const base = generate(raw, cfg);
    const ui = base.clustered.cities.find((c) => c.name === 'ui')!;
    const res = generate(raw, withConfig({ selection: { excluded: ui.files } }));
    expect(res.layout.cities.map((c) => c.name)).toEqual(['app', 'core']);
    for (const p of Object.values(res.layout.positions)) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    boxesApart(res);
    geometry(res);
  });

  it('a repository with one city draws no city areas and matches the single-city path', () => {
    const raw = synthetic('sbm', 600);
    const res = generate(raw, cfg);
    expect(res.clustered.cities).toHaveLength(1);
    expect(res.layout.cities).toEqual([]);
    expect(res.svg).toBe(generate(raw, withConfig({ clustering: { maxCities: 1 } })).svg);
  });

  it('the vite fixture keeps the layout rules', () => {
    const res = generate(loadFixture('vitejs/vite'), cfg);
    boxesApart(res);
    geometry(res);
  });
});

describe('initial placement by archetype (LA7)', () => {
  it('auto follows the archetype', () => {
    expect(['Hub City', 'Linear Town', 'Loop Network', 'Grid City', 'Modular Metropolis', 'Branching City', null].map((a) => placementFor(a as never))).toEqual([
      'radial',
      'linear',
      'loop',
      'grid',
      'regions',
      'tree',
      'radial',
    ]);
  });

  const graphs: [string, RawGraph][] = [
    ['sbm', synthetic('sbm', 400)],
    ['tree', synthetic('tree', 400)],
  ];
  const strategies: LayoutStrategy[] = ['radial', 'linear', 'loop', 'grid', 'regions', 'tree'];
  for (const [name, raw] of graphs)
    for (const strategy of strategies)
      it(`${name} with ${strategy} placement keeps the layout rules`, () => {
        const res = generate(raw, withConfig({ layout: { strategy } }));
        geometry(res);
      });

  it('different archetypes start from different shapes', () => {
    const raw = synthetic('sbm', 400);
    const svgs = new Set(strategies.map((strategy) => generate(raw, withConfig({ layout: { strategy } })).svg));
    expect(svgs.size).toBe(strategies.length);
  });
});
