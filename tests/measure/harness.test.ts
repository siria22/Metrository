import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { labelOverlapPairs, labelsOnRails, type LayoutShape } from '../../scripts/measure/counters';
import { inputHash, inputs, measureInput, type Measurement } from '../../scripts/measure/measure';
import { withConfig } from '../../src/ir/config';
import { generate } from '../../src/pipeline/generate';
import { synthetic } from '../../src/synthetic/graphs';

const small = () => synthetic('mixed', 120);

describe('harness on a real layout', () => {
  const layout = generate(small(), withConfig({})).layout as unknown as LayoutShape;

  it('rails start and end at their station centres (the marker clip relies on it)', () => {
    for (const e of layout.edges) {
      const first = e.grid[0];
      const last = e.grid[e.grid.length - 1];
      expect({ x: first.x * layout.cell, y: first.y * layout.cell }).toEqual(layout.positions[e.a]);
      expect({ x: last.x * layout.cell, y: last.y * layout.cell }).toEqual(layout.positions[e.b]);
    }
  });

  it('a planted copy of a clear label adds exactly one overlapping pair and its own rail hits', () => {
    const clear = layout.labels.find((l) => layout.labels.every((o) => o === l || labelOverlapPairs([l, o]) === 0))!;
    const own = labelsOnRails({ ...layout, labels: [clear] }, 'line');
    const planted = { ...layout, labels: [...layout.labels, { ...clear, station: 'planted' }] };
    expect(labelOverlapPairs(planted.labels)).toBe(labelOverlapPairs(layout.labels) + 1);
    expect(labelsOnRails(planted, 'line')).toBe(labelsOnRails(layout, 'line') + own);
  });

  it('measures one input end to end', () => {
    const r = measureInput({ name: 'mixed-120', group: 'synthetic', kind: 'mixed', size: 120, load: small });
    expect(r.overlap).toBe(r.labelOverlaps + r.labelOnLine);
    expect(r.stations).toBe(layout.network.stations.length);
    expect(r.inputHash).toBe(inputHash(small()));
    expect(r.stability).toBeGreaterThan(0);
    expect(r.stability).toBeLessThanOrEqual(1);
    expect(r.preservation).toBeGreaterThan(0);
  });
});

describe('inputs and the v1 baseline', () => {
  it('has the 28 AC3-2 inputs', () => {
    const names = inputs().map((s) => s.name);
    expect(names).toHaveLength(28);
    expect(names.filter((n) => n.endsWith('-200'))).toHaveLength(12);
    expect(names.filter((n) => n.endsWith('-600'))).toHaveLength(12);
    expect(names.slice(24)).toEqual(['sindresorhus/ky', 'honojs/hono', 'expressjs/express', 'vitejs/vite']);
  });

  it('holds one v1 row per input, taken from clean 16d62d6 with the v1 stability calculation', () => {
    const base = JSON.parse(readFileSync(new URL('../../scripts/measure/v1-baseline.json', import.meta.url), 'utf8')) as Measurement;
    expect(base.engine).toBe('v1');
    expect(base.commit.startsWith('16d62d6')).toBe(true);
    expect(base.engineDirty).toBe(false);
    expect(base.markerDiameter).toBe(16);
    expect(base.sizes).toEqual([200, 600]);
    expect(base.rows.map((r) => r.name)).toEqual(inputs().map((s) => s.name));
    // The harness redraw and v1 quality.ts selectionStability agree on every input.
    for (const r of base.rows) expect(r.stability, r.name).toBe(r.stabilityEngine);
  });
});
