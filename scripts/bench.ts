// Usage: npx vite-node scripts/bench.ts [n]
// Prints the abstraction-quality table (input doc §52.1) for every synthetic kind and fixture repository.
import { withConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { generate } from '../src/pipeline/generate';
import { abstractionReport } from '../src/pipeline/quality';
import { synthetic, SYNTHETIC_KINDS } from '../src/synthetic/graphs';
import { FIXTURE_REPOS, loadFixture } from '../tests/fixtures';

const n = Number(process.argv[2] ?? 600);
const inputs: [string, RawGraph][] = [
  ...SYNTHETIC_KINDS.map((k) => [k, synthetic(k, n)] as [string, RawGraph]),
  ...FIXTURE_REPOS.map((r) => [r, loadFixture(r)] as [string, RawGraph]),
];
const pct = (v: number | null) => (v === null ? '-' : `${(v * 100).toFixed(1)}%`);
const rows = inputs.map(([name, raw]) => {
  const cfg = withConfig({});
  const res = generate(raw, cfg);
  const q = abstractionReport(raw, res, cfg);
  const r = res.reduced.report;
  return [
    name,
    String(r.files),
    String(r.stations),
    `${r.modules}>${r.lines}`,
    pct(q.nodeRetention),
    pct(q.moduleCompression),
    pct(q.groupCoverage),
    pct(q.relationCoverage),
    pct(q.provenanceCoverage),
    String(q.constraintViolations.length),
    pct(q.selectionStability),
    `${Math.round(q.executionMs)}ms`,
  ];
});
const head = ['input', 'files', 'stations', 'mod>lines', 'NRR', 'MCR', 'group', 'relation', 'provenance', 'violations', 'stability', 'time'];
const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ');
console.log(line(head));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
rows.forEach((r) => console.log(line(r)));
