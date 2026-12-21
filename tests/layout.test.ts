import { describe, expect, it } from 'vitest';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { SYNTHETIC_KINDS } from '../src/synthetic/graphs';
import { synthetic } from '../src/synthetic/graphs';
import { isOctilinear, passThroughs } from './helpers';

describe('layout geometry (LA3)', () => {
  for (const kind of SYNTHETIC_KINDS) {
    it(`${kind}: octilinear pieces, spacing, interchanges backed by analysis`, () => {
      const cfg = withConfig({});
      const res = generate(synthetic(kind, 600), cfg);
      const { layout, network } = res;

      // Every drawn piece is horizontal, vertical or 45 degrees.
      let pieces = 0;
      for (const e of layout.edges) {
        expect(e.grid.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i + 1 < e.grid.length; i++) {
          const dx = e.grid[i + 1].x - e.grid[i].x;
          const dy = e.grid[i + 1].y - e.grid[i].y;
          expect(isOctilinear(dx, dy), `${e.a}-${e.b} piece ${dx},${dy}`).toBe(true);
          pieces++;
        }
      }
      expect(pieces).toBeGreaterThan(0);

      // Station centres keep the minimum spacing.
      const pts = Object.values(layout.positions);
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) {
          expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThanOrEqual(layout.cell - 1e-9);
        }

      // A route never runs over a station it does not connect (that would read as a stop).
      expect(passThroughs(res)).toBe(0);

      // Interchanges exist only where the analysis found a cross-line relation.
      const transferEnds = new Set([...network.transfers, ...network.intercity].flatMap((t) => [t.a, t.b]));
      const lineOf = new Map(network.lines.map((l) => [l.id, l]));
      for (const s of network.stations) {
        const onLines = network.lines.filter((l) => l.stations.includes(s.id)).map((l) => l.id);
        expect(onLines.sort()).toEqual([...s.lines].sort());
        if (!s.interchange) {
          expect(s.lines.length).toBe(1);
          expect(transferEnds.has(s.id)).toBe(false);
          continue;
        }
        const backedByTransfer = [...network.transfers, ...network.intercity].some((t) => (t.a === s.id || t.b === s.id) && t.provenance.length > 0);
        const backedByShare =
          s.lines.length >= 2 &&
          s.lines
            .filter((l) => l !== s.homeLine)
            .every((l) => lineOf.get(l)!.segments.some((g) => (g.a === s.id || g.b === s.id) && g.provenance.length > 0));
        expect(backedByTransfer || backedByShare, `${s.id} interchange without analysed relation`).toBe(true);
      }

      // The drawing marks exactly the interchange stations.
      const drawn = (res.svg.match(/class="st-x"/g) ?? []).length;
      expect(drawn).toBe(network.stations.filter((s) => s.interchange).length);
    });
  }
});
