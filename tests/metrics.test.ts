import { describe, expect, it } from 'vitest';
import { complexityReport, ncs, structuralMetrics } from '../src/pipeline/metrics';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { synthetic } from '../src/synthetic/graphs';
import { passThroughs } from './helpers';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const star = (n: number) => range(n - 1).map((i) => [0, i + 1] as [number, number]);
const path = (n: number) => range(n - 1).map((i) => [i, i + 1] as [number, number]);
const cycle = (n: number) => range(n).map((i) => [i, (i + 1) % n] as [number, number]);
const grid = (w: number) => {
  const out: [number, number][] = [];
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      if (x + 1 < w) out.push([y * w + x, y * w + x + 1]);
      if (y + 1 < w) out.push([y * w + x, (y + 1) * w + x]);
    }
  return out;
};
const binaryTree = (n: number) => range(n - 1).map((i) => [Math.floor(i / 2), i + 1] as [number, number]);
const complete = (n: number) => range(n).flatMap((a) => range(n).filter((b) => b > a).map((b) => [a, b] as [number, number]));

describe('structural complexity, hand-computed (LA5)', () => {
  it('star of 5', () => {
    const m = structuralMetrics(5, star(5));
    expect(m.V).toBe(5);
    expect(m.E).toBe(4);
    expect(m.beta).toBeCloseTo(0.8, 12);
    expect(m.cycleRank).toBe(0);
    expect(m.density).toBeCloseTo(0.4, 12);
    expect(m.diameter).toBe(2);
    expect(m.avgPathLength).toBeCloseTo(1.6, 12);
    expect(m.centralization).toBeCloseTo(1, 12);
    expect(m.clustering).toBe(0);
    expect(m.sccCount).toBe(0);
  });

  it('path of 5', () => {
    const m = structuralMetrics(5, path(5));
    expect(m.cycleRank).toBe(0);
    expect(m.diameter).toBe(4);
    expect(m.avgPathLength).toBeCloseTo(2, 12);
    expect(m.centralization).toBeCloseTo(2 / 12, 12);
    expect(m.components).toBe(1);
  });

  it('cycle of 6', () => {
    const m = structuralMetrics(6, cycle(6));
    expect(m.cycleRank).toBe(1);
    expect(m.density).toBeCloseTo(0.4, 12);
    expect(m.diameter).toBe(3);
    expect(m.avgPathLength).toBeCloseTo(1.8, 12);
    expect(m.centralization).toBeCloseTo(0, 12);
    expect(m.sccCount).toBe(1);
    expect(m.largestScc).toBe(6);
    expect(m.alpha).toBeCloseTo(1 / 7, 12);
    expect(m.gamma).toBeCloseTo(0.5, 12);
  });

  it('grid of 3 by 3', () => {
    const m = structuralMetrics(9, grid(3));
    expect(m.E).toBe(12);
    expect(m.cycleRank).toBe(4);
    expect(m.density).toBeCloseTo(1 / 3, 12);
    expect(m.diameter).toBe(4);
    expect(m.avgPathLength).toBeCloseTo(2, 12);
    expect(m.centralization).toBeCloseTo(12 / 56, 12);
    expect(m.clustering).toBe(0);
  });

  it('balanced binary tree of 7', () => {
    const m = structuralMetrics(7, binaryTree(7));
    expect(m.E).toBe(6);
    expect(m.cycleRank).toBe(0);
    expect(m.density).toBeCloseTo(6 / 21, 12);
    expect(m.diameter).toBe(4);
    expect(m.centralization).toBeCloseTo(0.3, 12);
    expect(m.sccCount).toBe(0);
  });

  it('complete graph of 4 has clustering 1', () => {
    expect(structuralMetrics(4, complete(4)).clustering).toBeCloseTo(1, 12);
  });

  it('alpha and gamma apply only to connected graphs within the planar edge bound', () => {
    const two = structuralMetrics(8, [...cycle(4), ...cycle(4).map(([a, b]) => [a + 4, b + 4] as [number, number])]);
    expect(two.components).toBe(2);
    expect(two.cycleRank).toBe(2);
    expect(two.alpha).toBeNull();
    expect(two.gamma).toBeNull();
    expect(structuralMetrics(6, complete(6)).alpha).toBeNull();
  });

  it('counts directed dependency cycles separately', () => {
    const m = structuralMetrics(7, [[0, 1], [1, 2], [2, 0], [3, 4], [4, 3], [2, 3], [5, 6]]);
    expect(m.sccCount).toBe(2);
    expect(m.largestScc).toBe(3);
  });
});

describe('network complexity score §24 (LA5)', () => {
  it('matches the formula', () => {
    expect(ncs(75, 6, 0.2, 1.5)).toBeCloseTo(15 + 8 + (30 * 0.2) / 0.35 + 10, 9);
    expect(ncs(300, 20, 0.5, 4)).toBe(100);
    expect(ncs(0, 0, 0, 0)).toBe(0);
  });
});

describe('complexity report has three levels (LA5)', () => {
  const res = generate(synthetic('sbm', 600), withConfig({}));
  const report = complexityReport(res);

  it('representation level reads the metro network', () => {
    const r = report.representation;
    expect(r.stations).toBe(res.network.stations.length);
    expect(r.lines).toBe(res.network.lines.length);
    expect(r.transferRatio).toBeCloseTo(res.network.stations.filter((s) => s.interchange).length / r.stations, 12);
    expect(r.beta).toBeCloseTo(r.links / r.stations, 12);
    expect(r.ncs).toBeCloseTo(ncs(r.stations, r.lines, r.transferRatio, r.beta), 12);
  });

  it('visual level reads the layout', () => {
    expect(report.visual.passThroughs).toBe(passThroughs(res));
    expect(report.visual.crossings).toBeGreaterThanOrEqual(0);
    expect(report.visual.bends).toBeGreaterThan(0);
  });

  it('structural level reads the clean graph, not the selection', () => {
    const fewer = complexityReport(generate(synthetic('sbm', 600), withConfig({ selection: { maxStations: 30 } })));
    expect(fewer.structural).toEqual(report.structural);
    expect(fewer.representation.stations).toBeLessThan(report.representation.stations);
  });
});
