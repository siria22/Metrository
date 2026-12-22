import { describe, expect, it } from 'vitest';
import {
  boxCoversRail,
  boxesOverlap,
  dropImports,
  gridLength,
  gridSteps,
  jaccard,
  labelOverlapPairs,
  labelsOnMarkers,
  labelsOnRails,
  MARKER_DIAMETER,
  multiLineCities,
  passageLengths,
  rng,
  segmentCoversBox,
  selectionStability,
  visibleIntervals,
  type LayoutShape,
} from '../../scripts/measure/counters';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('label pairs', () => {
  it('counts positive-area overlaps only', () => {
    expect(boxesOverlap(box(0, 0, 10, 10), box(5, 5, 10, 10))).toBe(true);
    expect(boxesOverlap(box(0, 0, 10, 10), box(10, 0, 10, 10))).toBe(false); // touching
    expect(boxesOverlap(box(0, 0, 10, 10), box(30, 0, 10, 10))).toBe(false);
  });

  it('counts unordered pairs', () => {
    expect(labelOverlapPairs([box(0, 0, 10, 10), box(2, 2, 10, 10), box(4, 4, 10, 10)])).toBe(3);
    expect(labelOverlapPairs([box(0, 0, 10, 10), box(5, 0, 10, 10), box(100, 0, 10, 10)])).toBe(1);
    expect(labelOverlapPairs([box(0, 0, 10, 10), box(10, 0, 10, 10), box(0, 10, 10, 10)])).toBe(0);
  });
});

describe('labels on rails', () => {
  it('needs the segment to pass through the box interior', () => {
    const b = box(10, -5, 30, 10);
    expect(segmentCoversBox({ x: 0, y: 0 }, { x: 88, y: 0 }, b)).toBe(true);
    expect(segmentCoversBox({ x: 0, y: -5 }, { x: 88, y: -5 }, b)).toBe(false); // along the top edge
    expect(segmentCoversBox({ x: 0, y: 0 }, { x: 10, y: 0 }, b)).toBe(false); // stops at the left edge
    expect(segmentCoversBox({ x: 0, y: 20 }, { x: 88, y: 20 }, b)).toBe(false);
    expect(segmentCoversBox({ x: 15, y: 0 }, { x: 20, y: 0 }, b)).toBe(true); // wholly inside
    expect(segmentCoversBox({ x: 0, y: -20 }, { x: 44, y: 24 }, b)).toBe(true); // diagonal through
  });

  it('hides the rail under the 16px end markers', () => {
    expect(MARKER_DIAMETER).toBe(16);
    // A label 4px wide sitting 2..6px from the start station: only the hidden part of the rail runs under it.
    const near = box(2, -3, 4, 6);
    const rail = [
      { x: 0, y: 0 },
      { x: 88, y: 0 },
    ];
    expect(boxCoversRail(near, rail)).toBe(false);
    expect(boxCoversRail(near, rail, 0)).toBe(true);
    // The usual right-hand label (10px out) covers the visible rail.
    expect(boxCoversRail(box(10, -7.5, 40, 15), rail)).toBe(true);
    // A bend: only the second piece reaches the label.
    expect(
      boxCoversRail(box(40, 30, 10, 10), [
        { x: 0, y: 0 },
        { x: 44, y: 0 },
        { x: 44, y: 88 },
      ]),
    ).toBe(true);
  });

  it('splits a segment around both end discs', () => {
    const v = visibleIntervals({ x: 0, y: 0 }, { x: 100, y: 0 }, [
      { c: { x: 0, y: 0 }, r: 8 },
      { c: { x: 100, y: 0 }, r: 8 },
    ]);
    expect(v).toHaveLength(1);
    expect(v[0][0]).toBeCloseTo(0.08);
    expect(v[0][1]).toBeCloseTo(0.92);
  });
});

/** Two stations 2 cells apart on one line, a third joined by a passage, a fourth by an intercity rail. */
function plantedLayout(): LayoutShape {
  const cell = 44;
  return {
    cell,
    positions: { a: { x: 0, y: 0 }, b: { x: 88, y: 0 }, c: { x: 88, y: 132 }, d: { x: 264, y: 0 } },
    edges: [
      { a: 'a', b: 'b', lines: ['L1'], transfer: false, grid: [{ x: 0, y: 0 }, { x: 2, y: 0 }] },
      { a: 'b', b: 'c', lines: [], transfer: true, grid: [{ x: 2, y: 0 }, { x: 2, y: 3 }] },
      { a: 'b', b: 'd', lines: [], transfer: false, intercity: true, grid: [{ x: 2, y: 0 }, { x: 6, y: 0 }] },
    ],
    labels: [
      { station: 'a', ...box(10, -7.5, 50, 15) }, // on the L1 rail
      { station: 'c', ...box(78, 60, 30, 15) }, // across the passage
      { station: 'd', ...box(150, -7.5, 30, 15) }, // on the intercity rail
      { station: 'b', ...box(98, 20, 30, 15) }, // clear of everything
    ],
    network: {
      stations: [
        { id: 'a', file: 'a.ts', homeLine: 'L1', lines: ['L1'] },
        { id: 'b', file: 'b.ts', homeLine: 'L1', lines: ['L1'] },
        { id: 'c', file: 'c.ts', homeLine: 'L2', lines: ['L2'] },
        { id: 'd', file: 'd.ts', homeLine: 'L3', lines: ['L3'] },
      ],
      lines: [
        { id: 'L1', stations: ['a', 'b'] },
        { id: 'L2', stations: ['c'] },
        { id: 'L3', stations: ['d'] },
        { id: 'L4', stations: [] },
      ],
      cities: [
        { id: 'X', lines: ['L1', 'L2'] },
        { id: 'Y', lines: ['L3', 'L4'] },
      ],
    },
  };
}

describe('planted layout', () => {
  it('counts each rail kind apart', () => {
    const l = plantedLayout();
    expect(labelsOnRails(l, 'line')).toBe(1);
    expect(labelsOnRails(l, 'passage')).toBe(1);
    expect(labelsOnRails(l, 'intercity')).toBe(1);
  });

  it('counts labels on other stations\' markers', () => {
    const l = plantedLayout();
    expect(labelsOnMarkers(l)).toBe(0);
    l.labels.push({ station: 'a', ...box(80, -4, 20, 8) }); // covers b's marker
    expect(labelsOnMarkers(l)).toBe(1);
  });

  it('measures passages in grid cells', () => {
    expect(passageLengths(plantedLayout())).toEqual([3]);
    expect(gridLength([{ x: 0, y: 0 }, { x: 2, y: 2 }])).toBeCloseTo(2 * Math.SQRT2);
    expect(gridSteps([{ x: 0, y: 0 }, { x: 2, y: 2 }])).toBe(2);
    expect(gridLength([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 2 }])).toBe(3);
  });

  it('counts cities with two or more drawn lines', () => {
    const l = plantedLayout();
    expect(multiLineCities(l.network)).toBe(1); // Y's second line has no station
    l.network.lines[3].stations = ['d'];
    expect(multiLineCities(l.network)).toBe(2);
  });
});

describe('selection stability', () => {
  it('keeps the v1 generator', () => {
    const r = rng(9001);
    expect([r(), r(), r()]).toEqual([0.8673377186059952, 0.42265214351937175, 0.5292259221896529]);
  });

  it('drops about the given share of imports, the same way every time', () => {
    const g = { edges: Array.from({ length: 1000 }, (_, i) => i) };
    const a = dropImports(g, 9001, 0.02);
    expect(a.edges.length).toBeGreaterThan(960);
    expect(a.edges.length).toBeLessThan(1000);
    expect(dropImports(g, 9001, 0.02).edges).toEqual(a.edges);
  });

  it('is the Jaccard mean over the trials; a failed trial adds 0', () => {
    expect(jaccard(['a', 'b', 'c'], ['b', 'c', 'd'])).toBe(0.5);
    expect(jaccard([], [])).toBe(1);
    const g = { edges: [1, 2, 3] };
    expect(selectionStability(g, () => ['b', 'c', 'd'], ['a', 'b', 'c'])).toBe(0.5);
    let t = 0;
    const flaky = () => {
      if (t++ === 1) throw new Error('no stations');
      return ['a', 'b', 'c'];
    };
    expect(selectionStability(g, flaky, ['a', 'b', 'c'])).toBeCloseTo(2 / 3);
  });
});
