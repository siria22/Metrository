// AC3-2 verdicts: five lines of PRD 0.1.2 §4 AC3-2 예상 동작, v2 rows against the v1 baseline rows.
import type { InputRow } from './measure';

/** Below this two measured values count as equal. */
const EPS = 1e-9;

export interface InputCompare {
  name: string;
  v1: number | null;
  v2: number | null;
  /** v2 is worse than v1 on this input (more, longer, or not higher). */
  worse: boolean;
}

export interface LineVerdict {
  id: 'overlap' | 'passage' | 'stability' | 'preservation' | 'multiLineCities';
  title: string;
  pass: boolean;
  /** One-line reason with the totals the verdict used. */
  detail: string;
  inputs: InputCompare[];
}

export interface Ac32Verdict {
  pass: boolean;
  lines: LineVerdict[];
  /** Inputs the two runs do not share, or share under a different graph hash. Any problem fails the verdict. */
  problems: string[];
  /** Inputs whose station count changed; the comparison still runs but reads them with care. */
  stationChanges: string[];
}

const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
const fmt = (v: number | null, d = 3) => (v === null ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(d));

/** Every input of `kinds` at every synthetic size must be strictly higher in v2 than in v1. */
function higherOnKinds(
  id: LineVerdict['id'],
  title: string,
  kinds: string[],
  pick: (r: InputRow) => number,
  pairs: [InputRow, InputRow][],
  sizes: number[],
  ceiling: number | null = null,
): LineVerdict {
  const want = kinds.flatMap((k) => sizes.map((s) => `${k}-${s}`));
  const inputs: InputCompare[] = [];
  const missing: string[] = [];
  for (const name of want) {
    const pr = pairs.find(([a]) => a.name === name);
    if (!pr) {
      missing.push(name);
      continue;
    }
    const v1 = pick(pr[0]);
    const v2 = pick(pr[1]);
    inputs.push({ name, v1, v2, worse: !(v2 > v1 + EPS) });
  }
  const notHigher = inputs.filter((i) => i.worse).map((i) => i.name);
  const capped = ceiling === null ? [] : inputs.filter((i) => i.v1! >= ceiling - EPS).map((i) => i.name);
  const pass = !missing.length && !notHigher.length;
  const detail =
    (missing.length
      ? `missing inputs: ${missing.join(', ')}`
      : notHigher.length
        ? `not higher than v1 on ${notHigher.length}/${inputs.length}: ${notHigher.join(', ')}`
        : `higher than v1 on ${inputs.length}/${inputs.length}`) + (capped.length ? `; v1 already at the ceiling ${ceiling}, cannot rise: ${capped.join(', ')}` : '');
  return { id, title, pass, detail, inputs };
}

export function compareAc32(v1Rows: InputRow[], v2Rows: InputRow[], sizes: number[] = [200, 600]): Ac32Verdict {
  const problems: string[] = [];
  const v2By = new Map(v2Rows.map((r) => [r.name, r]));
  const pairs: [InputRow, InputRow][] = [];
  for (const a of v1Rows) {
    const b = v2By.get(a.name);
    if (!b) problems.push(`${a.name}: not measured in v2`);
    else if (a.inputHash !== b.inputHash) problems.push(`${a.name}: input graph differs (v1 ${a.inputHash}, v2 ${b.inputHash})`);
    else pairs.push([a, b]);
  }
  for (const b of v2Rows) if (!v1Rows.some((a) => a.name === b.name)) problems.push(`${b.name}: not in the v1 baseline`);
  const stationChanges = pairs.filter(([a, b]) => a.stations !== b.stations).map(([a, b]) => `${a.name} ${a.stations}->${b.stations}`);

  // Line 1: overlap = label pairs + labels on line rails. No input above v1, and the total below v1.
  const ov: InputCompare[] = pairs.map(([a, b]) => ({ name: a.name, v1: a.overlap, v2: b.overlap, worse: b.overlap > a.overlap }));
  const ovWorse = ov.filter((i) => i.worse);
  const ov1 = sum(pairs.map(([a]) => a.overlap));
  const ov2 = sum(pairs.map(([, b]) => b.overlap));
  const overlap: LineVerdict = {
    id: 'overlap',
    title: 'label overlap (label pairs + labels on line rails)',
    pass: ovWorse.length === 0 && ov2 < ov1,
    detail: `inputs above v1 ${ovWorse.length}${ovWorse.length ? ` (${ovWorse.map((i) => i.name).join(', ')})` : ''}; total v1 ${ov1} -> v2 ${ov2} over ${pairs.length} inputs`,
    inputs: ov,
  };

  // Line 2: passage mean grid length over inputs that have passages in both runs.
  const both = pairs.filter(([a, b]) => a.passageMean !== null && b.passageMean !== null);
  const only = pairs.filter(([a, b]) => (a.passageMean === null) !== (b.passageMean === null)).map(([a]) => `${a.name}(${a.passageMean === null ? 'v2 only' : 'v1 only'})`);
  const ps: InputCompare[] = both.map(([a, b]) => ({ name: a.name, v1: a.passageMean, v2: b.passageMean, worse: b.passageMean! > a.passageMean! + EPS }));
  const psWorse = ps.filter((i) => i.worse);
  const pm1 = both.length ? sum(both.map(([a]) => a.passageMean!)) / both.length : null;
  const pm2 = both.length ? sum(both.map(([, b]) => b.passageMean!)) / both.length : null;
  const passage: LineVerdict = {
    id: 'passage',
    title: 'transfer passage mean grid length',
    pass: both.length > 0 && psWorse.length === 0 && pm2! < pm1! - EPS,
    detail: `inputs with passages in both ${both.length}; longer than v1 ${psWorse.length}${psWorse.length ? ` (${psWorse.map((i) => i.name).join(', ')})` : ''}; mean v1 ${fmt(pm1)} -> v2 ${fmt(pm2)}${only.length ? `; passages in one run only: ${only.join(', ')}` : ''}`,
    inputs: ps,
  };

  const lines = [
    overlap,
    passage,
    higherOnKinds('stability', 'selection stability (Jaccard mean, 2% imports dropped)', ['path', 'cycle', 'grid'], (r) => r.stability, pairs, sizes, 1),
    higherOnKinds('preservation', 'inter-line relation preservation', ['manymodules'], (r) => r.preservation, pairs, sizes, 1),
    higherOnKinds('multiLineCities', 'cities with 2+ lines', ['components'], (r) => r.multiLineCities, pairs, sizes),
  ];
  return { pass: !problems.length && lines.every((l) => l.pass), lines, problems, stationChanges };
}

/** Plain-text report: one row per input, then the five AC3-2 lines. */
export function formatReport(v1Rows: InputRow[], v2Rows: InputRow[], verdict: Ac32Verdict): string {
  const v2By = new Map(v2Rows.map((r) => [r.name, r]));
  const head = ['input', 'stations', 'overlap', 'pairs', 'onLine', 'passages', 'passageMean', 'stability', 'preservation', 'multiLineCities'];
  const pair = (a: number | null, b: number | null | undefined, d = 3) => (b === undefined ? `${fmt(a, d)} -> ?` : a === b ? fmt(a, d) : `${fmt(a, d)} -> ${fmt(b, d)}`);
  const rows = v1Rows.map((a) => {
    const b = v2By.get(a.name);
    return [
      a.name,
      pair(a.stations, b?.stations),
      pair(a.overlap, b?.overlap),
      pair(a.labelOverlaps, b?.labelOverlaps),
      pair(a.labelOnLine, b?.labelOnLine),
      pair(a.passages, b?.passages),
      pair(a.passageMean, b?.passageMean),
      pair(a.stability, b?.stability),
      pair(a.preservation, b?.preservation),
      pair(a.multiLineCities, b?.multiLineCities),
    ];
  });
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ');
  const out = ['v1 -> v2 (one value when equal)', line(head), widths.map((w) => '-'.repeat(w)).join('  '), ...rows.map(line), ''];
  out.push('AC3-2');
  verdict.lines.forEach((l, i) => out.push(`  ${i + 1}. ${l.pass ? 'PASS' : 'FAIL'}  ${l.title}: ${l.detail}`));
  if (verdict.stationChanges.length) out.push(`  station count changed on ${verdict.stationChanges.length}: ${verdict.stationChanges.join(', ')}`);
  for (const p of verdict.problems) out.push(`  PROBLEM  ${p}`);
  out.push(`AC3-2 ${verdict.pass ? 'PASS' : 'FAIL'} (${verdict.lines.filter((l) => l.pass).length}/${verdict.lines.length} lines)`);
  return out.join('\n');
}
