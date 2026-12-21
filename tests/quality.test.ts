import { describe, expect, it } from 'vitest';
import { withConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { generate } from '../src/pipeline/generate';
import { abstractionReport, provenanceCoverage } from '../src/pipeline/quality';
import { synthetic, SYNTHETIC_KINDS } from '../src/synthetic/graphs';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const INPUTS: [string, () => RawGraph][] = [
  ...SYNTHETIC_KINDS.map((k) => [`synthetic ${k}`, () => synthetic(k, 600)] as [string, () => RawGraph]),
  ...FIXTURE_REPOS.map((r) => [`repo ${r}`, () => loadFixture(r)] as [string, () => RawGraph]),
];

describe('abstraction quality report §52.1 (LA3)', () => {
  it('covers 12 synthetic kinds and 4 repositories', () => {
    expect(INPUTS).toHaveLength(16);
  });

  for (const [name, load] of INPUTS) {
    it(`${name}: all eight measures, no violations, full provenance`, () => {
      const raw = load();
      const cfg = withConfig({});
      const res = generate(raw, cfg);
      const q = abstractionReport(raw, res, cfg);
      for (const v of [q.nodeRetention, q.moduleCompression, q.groupCoverage, q.relationCoverage, q.provenanceCoverage, q.selectionStability!]) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(q.executionMs).toBeGreaterThan(0);
      expect(q.constraintViolations).toEqual([]);
      expect(q.provenanceCoverage).toBe(1);
      expect(q.groupCoverage).toBe(1);
      const r = res.reduced.report;
      expect(r.rawFiles).toBe(raw.files.length);
      expect(r.fileRatio).toBeCloseTo(r.stations / r.files, 12);
    });
  }

  it('provenance coverage drops when a drawn link loses its source edge', () => {
    const raw = synthetic('sbm', 600);
    const res = generate(raw, withConfig({}));
    const t = res.network.transfers.find((x) => x.provenance.length > 0) ?? res.network.lines.flatMap((l) => l.segments).find((g) => g.kind !== 'membership')!;
    t.provenance = ['no-such-edge'];
    const p = provenanceCoverage(res);
    expect(p.valid).toBeLessThan(p.checked);
  });

  it('constraint check reports a pinned file that is missing', () => {
    const raw = synthetic('sbm', 600);
    const cfg = withConfig({});
    const res = generate(raw, cfg);
    const q = abstractionReport(raw, res, withConfig({ selection: { pinned: ['src/none.ts'] } }), { stability: false });
    expect(q.constraintViolations).toEqual(['pinned-missing:src/none.ts']);
    expect(q.selectionStability).toBeNull();
  });
});
