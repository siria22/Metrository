import { describe, expect, it } from 'vitest';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { SelectionError } from '../src/pipeline/select';
import { synthetic, type SyntheticKind } from '../src/synthetic/graphs';
import { checkProvenance } from './helpers';

const CASES: [SyntheticKind, number][] = [
  ['star', 200],
  ['path', 300],
  ['cycle', 300],
  ['grid', 400],
  ['caveman', 1200],
  ['sbm', 2000],
  ['components', 800],
];

describe('abstraction constraints (LA1)', () => {
  for (const [kind, n] of CASES) {
    it(`${kind} ${n}: line and station caps, line minimum, provenance`, () => {
      const cfg = withConfig({ clustering: { maxLines: 8 }, selection: { maxStations: 60 } });
      const res = generate(synthetic(kind, n), cfg);
      expect(res.clustered.lines.length).toBeGreaterThan(0);
      expect(res.clustered.lines.length).toBeLessThanOrEqual(8);
      expect(res.selected.selected.length).toBeLessThanOrEqual(60);
      for (const line of res.clustered.lines) {
        if (line.files.length >= 2) expect(res.selected.byLine[line.id].length).toBeGreaterThanOrEqual(2);
      }
      expect(checkProvenance(res)).toBeGreaterThan(0);
      expect(res.reduced.edges.some((e) => e.kind === 'direct')).toBe(true);
    });
  }

  it('honours pinned and excluded files', () => {
    const raw = synthetic('sbm', 2000);
    const base = generate(raw, withConfig({ selection: { maxStations: 50 } }));
    const scores = Object.values(base.scored.scores).sort((a, b) => a.station - b.station || (a.file < b.file ? -1 : 1));
    const pinned = scores.slice(0, 3).map((s) => s.file);
    const excluded = base.selected.selected.slice(0, 3);
    const res = generate(raw, withConfig({ selection: { maxStations: 50, pinned, excluded } }));
    const stationFiles = new Set(res.network.stations.map((s) => s.file));
    for (const f of pinned) {
      expect(res.selected.reasons[f]).toBe('pinned');
      expect(stationFiles.has(f)).toBe(true);
    }
    for (const f of excluded) expect(stationFiles.has(f)).toBe(false);
    expect(res.selected.selected.length).toBeLessThanOrEqual(50);
    checkProvenance(res);
  });

  it('rejects a file that is both pinned and excluded', () => {
    const raw = synthetic('path', 300);
    const f = raw.files[10].id;
    const run = () => generate(raw, withConfig({ selection: { pinned: [f], excluded: [f] } }));
    expect(run).toThrow(SelectionError);
    try {
      run();
    } catch (e) {
      expect((e as SelectionError).code).toBe('conflict');
      expect((e as SelectionError).files).toEqual([f]);
    }
  });

  it('asks for a config change instead of dropping pinned files', () => {
    const raw = synthetic('path', 300);
    const pinned = raw.files.slice(0, 12).map((f) => f.id);
    expect(() => generate(raw, withConfig({ selection: { maxStations: 10, pinned } }))).toThrow(
      expect.objectContaining({ code: 'pinned-over-budget' }),
    );
    expect(() => generate(raw, withConfig({ selection: { pinned: ['nope.ts'] } }))).toThrow(
      expect.objectContaining({ code: 'unknown-file' }),
    );
  });

  it('runs a 5,000-file graph end to end within 3 seconds', () => {
    const raw = synthetic('sbm', 5000);
    const t0 = performance.now();
    const res = generate(raw, withConfig({}));
    const ms = performance.now() - t0;
    expect(res.svg.startsWith('<svg')).toBe(true);
    expect(res.clean.files.length).toBe(5000);
    expect(ms).toBeLessThan(3000);
  });
});
