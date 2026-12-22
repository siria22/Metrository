// S26: SC1 example maps (PRD R5-R7, AC1-4, AC1-5, SYSTEM §4-12 and §4-13, RISKS K8, OPEN YT-19 and YT-20).
// The hand-written data, the motion between two examples, the rotation, the hover and tap latch and the shared
// highlight rules. The same things in a real browser (DOM nodes kept, 6 s, reduced motion, classes like the map):
// tests/browser/s26.slow.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { EXAMPLE_LINE_COLORS, EXAMPLE_MAPS, EXAMPLE_VIEW, type ExampleMap } from '../src/design/examples';
import { textAdvance } from '../src/design/font';
import { tokens } from '../src/design/tokens';
import { LABEL_FONT } from '../src/pipeline/layout';
import { LINE_WIDTH, RING } from '../src/render/render';
import {
  alongLine,
  ease,
  EXAMPLE_INTERVAL_MS,
  FADE_MS,
  frameAt,
  mergeStops,
  MOVE_MS,
  nameOffset,
  nextExample,
  orient,
  restFrame,
  startRotation,
  type Frame,
  type Point,
} from '../src/ui/examples';
import { LATCH_OFF, latchStep, type LatchEvent, type LatchState } from '../src/ui/highlight';

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const pairs = EXAMPLE_MAPS.map((a, i) => [a, EXAMPLE_MAPS[nextExample(i)]] as const);
const names = (ex: ExampleMap) => new Set(ex.stations.map((s) => s.label));
const samples = Array.from({ length: 101 }, (_, i) => i / 100);

/** The points of a `d` written by pathOf. */
const points = (d: string): Point[] => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));

function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
const onPolyline = (p: Point, pts: readonly Point[]) => pts.slice(1).some((q, i) => segDist(p, pts[i], q) < 0.25);
const polylineOf = (ex: ExampleMap, line: string) => ex.lines.find((l) => l.id === line)!.stations.map((id) => ex.stations.find((s) => s.id === id)!);

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** The box a station name covers: its estimated width, cap height above the baseline and descenders below. */
const nameBox = (f: Frame, id: string): Box => {
  const n = f.names.get(id)!;
  return { x0: n.x, y0: n.y - 9, x1: n.x + textAdvance(n.text, LABEL_FONT, n.bold), y1: n.y + 3 };
};
const boxPointDist = (b: Box, p: Point) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
/** Distance from a segment to a box, by sampling the segment every half pixel. */
function boxSegDist(b: Box, a: Point, c: Point): number {
  const steps = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) * 2));
  let best = Infinity;
  for (let i = 0; i <= steps; i++) best = Math.min(best, boxPointDist(b, { x: a.x + ((c.x - a.x) * i) / steps, y: a.y + ((c.y - a.y) * i) / steps }));
  return best;
}
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe('hand-written example data (R5, OPEN YT-19, SYSTEM §3 ExampleMap)', () => {
  it('has three examples with stations, lines and names only, in English', () => {
    expect(EXAMPLE_MAPS).toHaveLength(3);
    expect(new Set(EXAMPLE_MAPS.map((e) => e.id)).size).toBe(3);
    for (const ex of EXAMPLE_MAPS) {
      expect(Object.keys(ex).sort()).toEqual(['id', 'lines', 'stations']);
      for (const s of ex.stations) expect(HANGUL.test(s.label), s.label).toBe(false);
    }
  });

  it('keeps each station id unique in an example, on a line, and named the same in every example', () => {
    const label = new Map<string, string>();
    for (const ex of EXAMPLE_MAPS) {
      const ids = ex.stations.map((s) => s.id);
      expect(new Set(ids).size, ex.id).toBe(ids.length);
      for (const s of ex.stations) {
        expect(ex.lines.some((l) => l.stations.includes(s.id)), `${ex.id}/${s.id} on a line`).toBe(true);
        expect(label.get(s.id) ?? s.label, `${s.id} name`).toBe(s.label);
        label.set(s.id, s.label);
      }
      for (const l of ex.lines) {
        expect(l.stations.length, `${ex.id}/${l.id}`).toBeGreaterThanOrEqual(2);
        expect(new Set(l.stations).size, `${ex.id}/${l.id} visits a station once`).toBe(l.stations.length);
        for (const id of l.stations) expect(ids, `${ex.id}/${l.id}`).toContain(id);
        expect(EXAMPLE_LINE_COLORS[l.id], `${l.id} colour`).toBeLessThan(tokens.palette.lines.length);
      }
    }
  });

  it('runs every segment at 0, 45 or 90 degrees, like the drawn maps', () => {
    for (const ex of EXAMPLE_MAPS)
      for (const l of ex.lines) {
        const pts = polylineOf(ex, l.id);
        pts.slice(1).forEach((q, i) => {
          const dx = Math.abs(q.x - pts[i].x);
          const dy = Math.abs(q.y - pts[i].y);
          expect(dx === 0 || dy === 0 || dx === dy, `${ex.id}/${l.id} ${pts[i].id}-${q.id}`).toBe(true);
        });
      }
  });

  it('keeps stations and names inside the drawing, names off the lines, the stations and each other', () => {
    for (const ex of EXAMPLE_MAPS) {
      const f = restFrame(ex);
      const segs = [...f.lines.values()].flatMap((l) => {
        const p = points(l.d);
        return p.slice(1).map((q, i) => [p[i], q] as const);
      });
      const boxes = [...f.names.keys()].map((id) => [id, nameBox(f, id)] as const);
      for (const [id, b] of boxes) {
        expect(b.x0 >= 4 && b.y0 >= 4 && b.x1 <= EXAMPLE_VIEW.width - 4 && b.y1 <= EXAMPLE_VIEW.height - 4, `${ex.id}/${id} inside`).toBe(true);
        for (const [a, c] of segs) expect(boxSegDist(b, a, c), `${ex.id}/${id} off the lines`).toBeGreaterThanOrEqual(LINE_WIDTH / 2);
        for (const [sid, s] of f.stations) expect(boxPointDist(b, s), `${ex.id}/${id} off ${sid}`).toBeGreaterThanOrEqual(s.r + RING / 2);
        for (const [other, ob] of boxes) if (other !== id) expect(overlap(b, ob), `${ex.id}/${id} and ${other}`).toBe(false);
      }
    }
  });

  it('gives each example its own set of names, and each next example stations to carry over that move (A-2b, A-2d, A-2f)', () => {
    for (const [a, b] of pairs) {
      expect([...names(a)].sort(), `${a.id} vs ${b.id}`).not.toEqual([...names(b)].sort());
      const shared = a.stations.filter((s) => b.stations.some((t) => t.id === s.id));
      expect(shared.length, `${a.id} -> ${b.id} shared`).toBeGreaterThanOrEqual(1);
      const moved = shared.filter((s) => {
        const t = b.stations.find((x) => x.id === s.id)!;
        return Math.hypot(t.x - s.x, t.y - s.y) > 1;
      });
      expect(moved.length, `${a.id} -> ${b.id} moved`).toBeGreaterThanOrEqual(1);
    }
  });

  it('has no title, legend or identity words among the names (AC1-4, A-2i to A-2k)', () => {
    const all = EXAMPLE_MAPS.flatMap((ex) => ex.stations.map((s) => s.label.toLowerCase()));
    for (const word of ['lines', 'metrository', 'type', 'urban', 'scale', 'complexity', 'files', 'stations']) expect(all, word).not.toContain(word);
  });
});

describe('moving from one example to the next (R6, AC1-4, SYSTEM §4-12)', () => {
  it('eases from 0 to 1 without going back', () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5);
    for (let i = 1; i < samples.length; i++) expect(ease(samples[i])).toBeGreaterThanOrEqual(ease(samples[i - 1]));
  });

  it('starts at the first example and ends at the next, station for station', () => {
    for (const [a, b] of pairs) {
      const start = frameAt(a, b, 0);
      const end = frameAt(a, b, 1);
      expect([...start.stations.keys()]).toEqual(a.stations.map((s) => s.id));
      expect([...end.stations.keys()]).toEqual(b.stations.map((s) => s.id));
      for (const s of a.stations) expect(start.stations.get(s.id)).toMatchObject({ x: s.x, y: s.y, opacity: 1 });
      for (const s of b.stations) expect(end.stations.get(s.id)).toMatchObject({ x: s.x, y: s.y, opacity: 1 });
      // The slot draws restFrame at the end; the moving frame's last picture matches it mark for mark.
      expect(end.stations).toEqual(restFrame(b).stations);
      expect(end.names).toEqual(restFrame(b).names);
      expect([...end.lines.keys()]).toEqual([...restFrame(b).lines.keys()]);
    }
  });

  it('changes the set of drawn names once per change of example, halfway', () => {
    for (const [a, b] of pairs) {
      const sets = samples.map((t) => [...frameAt(a, b, t).names.values()].map((n) => n.text).join(','));
      const changes = sets.filter((s, i) => i > 0 && s !== sets[i - 1]).length;
      expect(changes, `${a.id} -> ${b.id}`).toBe(1);
      expect(sets[49]).toBe(sets[0]);
      expect(sets[50]).toBe(sets[100]);
    }
  });

  it('moves the stations both examples have, and their names with them', () => {
    for (const [a, b] of pairs) {
      const shared = a.stations.filter((s) => b.stations.some((t) => t.id === s.id)).map((s) => s.id);
      for (const t of samples) {
        const f = frameAt(a, b, t);
        const e = ease(t);
        for (const id of shared) {
          const sa = a.stations.find((s) => s.id === id)!;
          const sb = b.stations.find((s) => s.id === id)!;
          const m = f.stations.get(id)!;
          expect(m.x).toBeCloseTo(sa.x + (sb.x - sa.x) * e, 6);
          expect(m.y).toBeCloseTo(sa.y + (sb.y - sa.y) * e, 6);
          expect(m.opacity).toBe(1);
          // The name keeps its offset from the station, sliding from the old side to the new one.
          const ia = restFrame(a).stations.get(id)!.interchange;
          const ib = restFrame(b).stations.get(id)!.interchange;
          const oa = nameOffset(sa.label, sa.side, ia);
          const ob = nameOffset(sb.label, sb.side, ib);
          const n = f.names.get(id)!;
          expect(n.x - m.x).toBeCloseTo(oa.x + (ob.x - oa.x) * e, 6);
          expect(n.y - m.y).toBeCloseTo(oa.y + (ob.y - oa.y) * e, 6);
        }
      }
    }
  });

  it('keeps every line through the stations it has in both examples at every moment', () => {
    for (const [a, b] of pairs)
      for (const t of samples) {
        const f = frameAt(a, b, t);
        for (const la of a.lines) {
          const lb = b.lines.find((l) => l.id === la.id);
          if (!lb || !f.lines.has(la.id)) continue;
          const pts = points(f.lines.get(la.id)!.d);
          for (const id of la.stations.filter((s) => lb.stations.includes(s))) {
            const m = f.stations.get(id) ?? frameAt(a, b, t < 0.5 ? 0.5 : 0.49).stations.get(id)!;
            expect(onPolyline({ x: Math.round(m.x * 10) / 10, y: Math.round(m.y * 10) / 10 }, pts), `${a.id}->${b.id} ${la.id} ${id} t=${t}`).toBe(true);
          }
        }
      }
  });

  it('draws a line as its own example draws it at both ends of the change', () => {
    for (const [a, b] of pairs) {
      for (const [ex, t] of [
        [a, 0],
        [b, 1],
      ] as const) {
        const f = frameAt(a, b, t);
        for (const l of ex.lines) {
          const own = polylineOf(ex, l.id);
          const pts = points(f.lines.get(l.id)!.d);
          for (const p of pts) expect(onPolyline(p, own), `${l.id} t=${t}`).toBe(true);
          for (const s of own) expect(pts.some((p) => p.x === s.x && p.y === s.y), `${l.id} through ${s.id}`).toBe(true);
        }
      }
    }
  });

  it('fades out what only the first example has before halfway and fades in what only the next has after', () => {
    const [a, b] = pairs[0];
    const onlyA = a.stations.find((s) => !b.stations.some((t) => t.id === s.id))!.id;
    const onlyB = b.stations.find((s) => !a.stations.some((t) => t.id === s.id))!.id;
    expect(frameAt(a, b, 0).stations.get(onlyA)!.opacity).toBe(1);
    expect(frameAt(a, b, 0.25).stations.get(onlyA)!.opacity).toBeCloseTo(0.5);
    expect(frameAt(a, b, 0.25).stations.has(onlyB)).toBe(false);
    expect(frameAt(a, b, 0.5).stations.has(onlyA)).toBe(false);
    expect(frameAt(a, b, 0.5).stations.get(onlyB)!.opacity).toBe(0);
    expect(frameAt(a, b, 0.75).names.get(onlyB)!.opacity).toBeCloseTo(0.5);
    const lineOnlyA = a.lines.find((l) => !b.lines.some((m) => m.id === l.id))!.id;
    expect(frameAt(a, b, 0.25).lines.get(lineOnlyA)!.opacity).toBeCloseTo(0.5);
    expect(frameAt(a, b, 0.5).lines.has(lineOnlyA)).toBe(false);
  });

  it('merges two stop lists into the shortest list with both in order', () => {
    expect(mergeStops(['a', 'b', 'c', 'd'], ['a', 'b', 'e', 'd'])).toEqual(['a', 'b', 'c', 'e', 'd']);
    expect(mergeStops(['a', 'b'], ['c', 'd'])).toEqual(['a', 'b', 'c', 'd']);
    const sub = (s: string[], m: string[]) => {
      let i = 0;
      for (const x of m) if (x === s[i]) i++;
      return i === s.length;
    };
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 48271) % 2147483647) % n);
    for (let k = 0; k < 200; k++) {
      const pick = () => [...new Set(Array.from({ length: 2 + rnd(6) }, () => 'abcdefgh'[rnd(8)]))];
      const a = pick();
      const b = pick();
      const m = mergeStops(a, b);
      expect(sub(a, m) && sub(b, m), `${a} ${b} -> ${m}`).toBe(true);
      expect(m.length).toBeLessThanOrEqual(a.length + b.length);
    }
  });

  it('turns the next stop list round when it runs the other way', () => {
    const p = (id: string): Point => ({ x: 'abcd'.indexOf(id) * 10, y: 0 });
    expect(orient(['a', 'b', 'c'], ['c', 'b', 'a'], p, p)).toEqual(['a', 'b', 'c']);
    expect(orient(['a', 'b', 'c'], ['a', 'b', 'd'], p, p)).toEqual(['a', 'b', 'd']);
    // Nothing shared: the way round whose ends are nearer `a`'s ends.
    const q = (id: string): Point => ({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, c: { x: 0, y: 50 }, d: { x: 10, y: 50 } })[id as 'a']!;
    expect(orient(['a', 'b'], ['d', 'c'], q, q)).toEqual(['c', 'd']);
    expect(orient(['a', 'b'], ['c', 'd'], q, q)).toEqual(['c', 'd']);
  });

  it('puts stops a line does not have on the segment between the stations around them', () => {
    const p = (id: string): Point => ({ a: { x: 0, y: 0 }, c: { x: 40, y: 0 } })[id as 'a' | 'c'];
    const got = alongLine(['x', 'a', 'b1', 'b2', 'c', 'y'], ['a', 'c'], p);
    expect(got.map((g) => g.x)).toEqual([0, 0, expect.closeTo(40 / 3), expect.closeTo(80 / 3), 40, 40]);
    expect(got.every((g) => g.y === 0)).toBe(true);
  });
});

describe('six-second rotation (R6, AC1-4)', () => {
  it('shows the three examples in a loop, one every six seconds, a move shorter than the gap', () => {
    expect(EXAMPLE_INTERVAL_MS).toBe(6000);
    expect([0, 1, 2].map(nextExample)).toEqual([1, 2, 0]);
    expect(MOVE_MS).toBeLessThan(EXAMPLE_INTERVAL_MS);
    expect(FADE_MS).toBeGreaterThanOrEqual(300);
  });

  it('advances on each tick only while the slot is active', () => {
    let tick: () => void = () => {};
    let every = 0;
    const shown: number[] = [];
    let active = true;
    const current = startRotation((i) => shown.push(i), () => active, {
      setInterval: (fn, ms) => {
        tick = fn;
        every = ms;
        return 1;
      },
    });
    expect(every).toBe(6000);
    tick();
    tick();
    active = false;
    tick();
    active = true;
    tick();
    expect(shown).toEqual([1, 2, 0]);
    expect(current()).toBe(0);
  });
});

describe('hover and tap latch (R7, AC1-5, SYSTEM §4-13, OPEN YT-20)', () => {
  const run = (events: LatchEvent[], from: LatchState = LATCH_OFF) => events.reduce(latchStep, from);

  it('follows a mouse: over turns a line on, another line moves it, leaving turns it off', () => {
    expect(run([{ type: 'over', key: 'red' }])).toEqual({ key: 'red', touch: false });
    expect(run([{ type: 'over', key: 'red' }, { type: 'over', key: 'blue' }]).key).toBe('blue');
    expect(run([{ type: 'over', key: 'red' }, { type: 'over', key: null }]).key).toBe(null);
    expect(run([{ type: 'over', key: 'red' }, { type: 'leave' }])).toEqual(LATCH_OFF);
  });

  it('latches a touch tap: the same line again or a tap outside turns it off, leaving does not', () => {
    const on = run([{ type: 'tap', key: 'red' }]);
    expect(on).toEqual({ key: 'red', touch: true });
    expect(latchStep(on, { type: 'leave' })).toBe(on);
    expect(latchStep(on, { type: 'tap', key: 'red' })).toEqual(LATCH_OFF);
    expect(latchStep(on, { type: 'tap', key: null })).toEqual(LATCH_OFF);
    expect(latchStep(on, { type: 'outside' })).toEqual(LATCH_OFF);
    expect(latchStep(on, { type: 'tap', key: 'blue' })).toEqual({ key: 'blue', touch: true });
    expect(latchStep(on, { type: 'clear' })).toEqual(LATCH_OFF);
  });

  it('leaves a hover alone on a touch outside, and clear turns either off', () => {
    const hover = run([{ type: 'over', key: 'red' }]);
    expect(latchStep(hover, { type: 'outside' })).toBe(hover);
    expect(latchStep(hover, { type: 'clear' })).toEqual(LATCH_OFF);
  });
});

describe('one highlight for the map and the examples (AC1-5)', () => {
  const css = source('../src/ui/style.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector: string) => {
    const at = css.indexOf(selector);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    const open = css.indexOf('{', at);
    return { selectors: css.slice(css.lastIndexOf('}', at) + 1, open), body: css.slice(open + 1, css.indexOf('}', open)) };
  };

  it('fades the rest to 0.14, thickens the line and times both at 140ms with the same rules for both', () => {
    const fade = rule('.map-area svg.focusing [data-line]:not(.on)');
    expect(fade.selectors).toContain('.example svg.focusing [data-line]:not(.on)');
    expect(fade.selectors).toContain('.example svg.focusing [data-lines]:not(.on)');
    expect(fade.body).toMatch(/opacity:\s*0\.14/);
    const timing = rule('.map-area svg [data-line],');
    expect(timing.selectors).toContain('.example svg [data-line]');
    expect(timing.selectors).toContain('.example svg [data-lines]');
    expect(timing.body).toMatch(/opacity 140ms ease/);
    expect(timing.body).toMatch(/stroke-width 140ms ease/);
    expect(rule('.map-area svg.focusing path.ln.on').selectors).toContain('.example svg.focusing path.ln.on');
    expect(rule('.map-area svg.focusing .lb.on').selectors).toContain('.example svg.focusing .lb.on');
  });

  it('turns the highlight transition off with the map under reduced motion; the fade sits on the outer layer', () => {
    const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*{([\s\S]*?)}\s*}/g)].map((m) => m[1]);
    expect(blocks.some((b) => b.includes('.map-area svg [data-line]') && b.includes('.example svg [data-line]') && b.includes('.example svg [data-lines]'))).toBe(true);
    expect(blocks.some((b) => b.includes('.example-layer'))).toBe(false);
    expect(css).toMatch(/\.example-layer\s*{[^}]*position:\s*absolute/);
    // Lines move by rewriting `d` from script, not by a CSS `d` transition (Safari ignores those, RISKS K8).
    expect(css).not.toMatch(/transition[^;]*\bd\b/);
  });

  it('uses the shared classes in both places and never calls GitHub from the examples', () => {
    const view = source('../src/ui/view.ts');
    const examples = source('../src/ui/examples.ts');
    expect(view).toMatch(/const focus = lineFocus\(svg\)/);
    expect(view).not.toMatch(/classList\.toggle\('focusing'/);
    expect(examples).toMatch(/lineFocus\(this\.svg\)/);
    expect(examples).toMatch(/touchLatch\(el, lineKeyAt/);
    for (const text of [examples, source('../src/design/examples.ts')]) expect(text).not.toMatch(/fetch\(|github\.com|api\.github/);
  });

  it('names the slot in both screen languages', () => {
    expect(screenCopy.ko.example.title).toBe('예시 노선도');
    expect(screenCopy.en.example.title).toBe('Example maps');
  });
});
