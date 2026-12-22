import { describe, expect, it } from 'vitest';
import { compareAc32, formatReport } from '../../scripts/measure/compare';
import type { InputRow } from '../../scripts/measure/measure';

const KINDS = ['star', 'path', 'cycle', 'grid', 'caveman', 'sbm', 'components', 'tree', 'mixed', 'crossheavy', 'manymodules', 'isolated'];

function row(name: string, over: Partial<InputRow> = {}): InputRow {
  const [kind, size] = name.includes('/') ? ['fixture', null] : [name.split('-')[0], Number(name.split('-')[1])];
  const base: InputRow = {
    name,
    group: size === null ? 'fixture' : 'synthetic',
    kind,
    size,
    inputHash: `h-${name}`,
    files: 100,
    stations: 80,
    labels: 80,
    labelOverlaps: 1,
    labelOnLine: 2,
    overlap: 3,
    labelOnPassage: 0,
    labelOnIntercity: 0,
    labelOnMarker: 0,
    passages: 2,
    passageMean: 2,
    passageMeanSteps: 2,
    cities: 2,
    multiLineCities: 1,
    stability: 0.5,
    stabilityEngine: 0.5,
    preservation: 0.6,
  };
  const r = { ...base, ...over };
  if (over.labelOverlaps !== undefined || over.labelOnLine !== undefined) r.overlap = r.labelOverlaps + r.labelOnLine;
  return r;
}

/** The 28 AC3-2 input names. */
const NAMES = [...[200, 600].flatMap((s) => KINDS.map((k) => `${k}-${s}`)), 'sindresorhus/ky', 'honojs/hono', 'expressjs/express', 'vitejs/vite'];

const v1 = () => NAMES.map((n) => row(n));

/** A v2 that is better than v1 on every AC3-2 line. */
function better(): InputRow[] {
  return NAMES.map((n) => row(n, { labelOnLine: 1, passageMean: 1.5, stability: 0.6, preservation: 0.7, multiLineCities: 2 }));
}

const lineOf = (v: ReturnType<typeof compareAc32>, id: string) => v.lines.find((l) => l.id === id)!;

describe('AC3-2 verdict', () => {
  it('fails every line when v2 equals v1', () => {
    const v = compareAc32(v1(), v1());
    expect(v.problems).toEqual([]);
    expect(v.pass).toBe(false);
    expect(v.lines.map((l) => l.pass)).toEqual([false, false, false, false, false]);
  });

  it('passes when v2 is better on every line', () => {
    const v = compareAc32(v1(), better());
    expect(v.lines.map((l) => [l.id, l.pass])).toEqual([
      ['overlap', true],
      ['passage', true],
      ['stability', true],
      ['preservation', true],
      ['multiLineCities', true],
    ]);
    expect(v.pass).toBe(true);
    expect(lineOf(v, 'stability').inputs.map((i) => i.name)).toEqual(['path-200', 'path-600', 'cycle-200', 'cycle-600', 'grid-200', 'grid-600']);
  });

  it('fails line 1 when one input gets more overlap, even if the total drops', () => {
    const b = better();
    b[0] = row(b[0].name, { labelOverlaps: 2, labelOnLine: 2 });
    const l = lineOf(compareAc32(v1(), b), 'overlap');
    expect(l.pass).toBe(false);
    expect(l.detail).toContain('inputs above v1 1 (star-200)');
  });

  it('fails line 1 when the total does not drop', () => {
    const l = lineOf(compareAc32(v1(), v1().map((r) => ({ ...r }))), 'overlap');
    expect(l.pass).toBe(false);
    expect(l.detail).toContain('total v1 84 -> v2 84');
  });

  it('compares passages only where both runs have them', () => {
    const a = v1();
    const b = better();
    a[3] = row(a[3].name, { passageMean: null, passages: 0 }); // v2 only
    b[4] = row(b[4].name, { passageMean: 2.5 }); // longer
    const l = lineOf(compareAc32(a, b), 'passage');
    expect(l.pass).toBe(false);
    expect(l.inputs).toHaveLength(27);
    expect(l.detail).toContain('longer than v1 1 (caveman-200)');
    expect(l.detail).toContain('grid-200(v2 only)');
  });

  it('needs every path, cycle and grid input to rise', () => {
    const b = better();
    const i = b.findIndex((r) => r.name === 'grid-600');
    b[i] = row('grid-600', { ...b[i], stability: 0.5 });
    const l = lineOf(compareAc32(v1(), b), 'stability');
    expect(l.pass).toBe(false);
    expect(l.detail).toBe('not higher than v1 on 1/6: grid-600');
  });

  it('cannot rise above a v1 value already at 100%', () => {
    const a = v1().map((r) => (r.name === 'manymodules-200' ? row(r.name, { preservation: 1 }) : r));
    const l = lineOf(compareAc32(a, better()), 'preservation');
    expect(l.pass).toBe(false);
    expect(l.detail).toBe('not higher than v1 on 1/2: manymodules-200; v1 already at the ceiling 1, cannot rise: manymodules-200');
  });

  it('reads cities only on the components inputs', () => {
    const b = better().map((r) => (r.name.startsWith('components') ? r : row(r.name, { ...r, multiLineCities: 0 })));
    expect(lineOf(compareAc32(v1(), b), 'multiLineCities').pass).toBe(true);
    const c = better().map((r) => (r.name === 'components-200' ? row(r.name, { ...r, multiLineCities: 1 }) : r));
    expect(lineOf(compareAc32(v1(), c), 'multiLineCities').pass).toBe(false);
  });

  it('refuses inputs built from a different graph or missing on one side', () => {
    const b = better();
    b[0] = { ...b[0], inputHash: 'other' };
    b.pop();
    const v = compareAc32(v1(), b);
    expect(v.pass).toBe(false);
    expect(v.problems).toEqual(['star-200: input graph differs (v1 h-star-200, v2 other)', 'vitejs/vite: not measured in v2']);
  });

  it('notes inputs whose station count changed', () => {
    const b = better();
    b[1] = { ...b[1], stations: 48 };
    expect(compareAc32(v1(), b).stationChanges).toEqual(['path-200 80->48']);
  });

  it('prints one row per input and a verdict line', () => {
    const text = formatReport(v1(), v1(), compareAc32(v1(), v1()));
    expect(text.split('\n').filter((l) => NAMES.some((n) => l.startsWith(`${n} `)))).toHaveLength(28);
    expect(text).toContain('AC3-2 FAIL (0/5 lines)');
  });
});
