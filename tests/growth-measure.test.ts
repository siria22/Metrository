// AC5-2 measurer (PRD AC5-2 [MEASURE], SYSTEM §6, RISKS E2): checks that the measurer reads planted values
// right and that warm-started maps keep the layout rules. The pass or fail of AC5-2 itself is a human's call on
// the numbers `scripts/growth-measure.ts` prints; this file does not decide it.
import { describe, expect, it } from 'vitest';
import { withConfig } from '../src/ir/config';
import type { MetroLayout, Point, StationId } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { GROWTH_VERSIONS } from './fixtures/growth';
import { displacement, gridOf, layoutRules, measureContinuation, versionGraph } from './growth-measure';

const grid = (pts: Record<string, [number, number]>) => new Map<StationId, Point>(Object.entries(pts).map(([id, [x, y]]) => [id, { x, y }]));

describe('displacement measurer (falsification first)', () => {
  const base = grid({ a: [0, 0], b: [2, 0], c: [4, 1], d: [1, 3], e: [5, 5] });

  it('a map against itself moves 0', () => {
    expect(displacement(base, base)).toEqual({ shared: 5, mean: 0, raw: 0, shift: { x: 0, y: 0 } });
  });

  it('a whole-map translation is taken out: mean 0, raw 3', () => {
    const moved = new Map([...base].map(([id, p]) => [id, { x: p.x + 3, y: p.y }]));
    const d = displacement(base, moved);
    expect(d.shift).toEqual({ x: 3, y: 0 });
    expect(d.mean).toBe(0);
    expect(d.raw).toBe(3);
  });

  it('one station of five moved 4 cells: mean 0.8, the median shift stays 0', () => {
    const one = new Map(base);
    one.set('c', { x: 4, y: 5 });
    const d = displacement(base, one);
    expect(d.shift).toEqual({ x: 0, y: 0 });
    expect(d.mean).toBeCloseTo(0.8, 12);
  });

  it('only stations present in both maps count', () => {
    const fewer = grid({ a: [0, 0], b: [2, 0], z: [9, 9] });
    expect(displacement(base, fewer).shared).toBe(2);
  });

  it('a wrong expected value fails', () => {
    const one = new Map(base);
    one.set('c', { x: 4, y: 5 });
    expect(() => expect(displacement(base, one).mean).toBeCloseTo(0, 6)).toThrow();
  });
});

describe('layout rule checker (falsification first)', () => {
  const { warm } = measureContinuation(GROWTH_VERSIONS.slice(0, 2));
  const clean = warm[0].layout;
  const clone = (l: MetroLayout): MetroLayout => JSON.parse(JSON.stringify(l));

  it('passes the unmodified map', () => {
    expect(layoutRules(clean)).toEqual({ notOctilinear: 0, tooClose: 0, passThrough: 0 });
  });

  it('finds a planted piece that is not 8-directional', () => {
    const l = clone(clean);
    const e = l.edges[0];
    e.grid = [e.grid[0], { x: e.grid[0].x + 2, y: e.grid[0].y + 1 }];
    expect(layoutRules(l).notOctilinear).toBeGreaterThan(0);
  });

  it('finds two planted stations half a cell apart', () => {
    const l = clone(clean);
    const [a, b] = Object.keys(l.positions);
    l.positions[b] = { x: l.positions[a].x + l.cell / 2, y: l.positions[a].y };
    expect(layoutRules(l).tooClose).toBeGreaterThan(0);
  });

  it('finds a planted station on an unrelated route', () => {
    const l = clone(clean);
    const e = l.edges.find((x) => Math.max(Math.abs(x.grid[1].x - x.grid[0].x), Math.abs(x.grid[1].y - x.grid[0].y)) >= 2)!;
    const victim = Object.keys(l.positions).find((id) => id !== e.a && id !== e.b)!;
    const [p, q] = e.grid;
    l.positions[victim] = { x: (p.x + Math.sign(q.x - p.x)) * l.cell, y: (p.y + Math.sign(q.y - p.y)) * l.cell };
    expect(layoutRules(l).passThrough).toBeGreaterThan(0);
  });
});

describe('AC5-2 over the growth fixture (denominator: every neighbouring pair)', () => {
  const { rows, warm, independent } = measureContinuation();

  it('measures every neighbouring pair of the five releases', () => {
    expect(warm).toHaveLength(GROWTH_VERSIONS.length);
    expect(independent).toHaveLength(GROWTH_VERSIONS.length);
    expect(rows.map((r) => `${r.older}<${r.newer}`)).toEqual(['v0.1.0<v0.2.0', 'v0.2.0<v0.3.0', 'v0.3.0<v0.4.0', 'v0.4.0<v1.0.0']);
    for (const r of rows) {
      expect(r.shared).toBeGreaterThan(0);
      expect(r.independent.shared).toBe(r.shared);
    }
  });

  it('the latest snapshot is the same map drawn either way', () => {
    expect(warm[warm.length - 1].svg).toBe(independent[independent.length - 1].svg);
    expect(gridOf(warm[0].layout).size).toBe(Object.keys(warm[0].layout.positions).length);
  });

  it('warm-started maps keep the layout rules (v1 1차 LA3), with the default and the compressed config', () => {
    for (const s of warm) expect(layoutRules(s.layout), s.label).toEqual({ notOctilinear: 0, tooClose: 0, passThrough: 0 });
    const drawn = drawMap(createEngine(), versionGraph(GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1]), withConfig({}));
    expect(drawn.compression.applied).toBe(true);
    const compressed = measureContinuation(GROWTH_VERSIONS, { ...drawn.config, compression: { ...drawn.config.compression, auto: false } });
    expect(compressed.rows).toHaveLength(GROWTH_VERSIONS.length - 1);
    for (const s of compressed.warm) expect(layoutRules(s.layout), s.label).toEqual({ notOctilinear: 0, tooClose: 0, passThrough: 0 });
  });
});
