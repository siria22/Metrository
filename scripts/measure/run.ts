// M10 AC3-2 harness (SYSTEM §6, PRD 0.1.2 AC3-2).
//
// Compare this tree with the v1 baseline (prints the table, exits 1 when an AC3-2 line fails, 2 on a harness problem):
//   npx vite-node scripts/measure/run.ts
// Write this tree's measurement instead of comparing:
//   npx vite-node scripts/measure/run.ts --write <file.json> [--engine v1]
// Options: --baseline <file.json> (default scripts/measure/v1-baseline.json), --json <file.json> (also save this run),
//          --only <name,name> (subset, for debugging; missing inputs fail their AC3-2 line).
//
// Rebuilding the v1 baseline (v1 code is never edited; the copied folder is untracked there):
//   git worktree add .step-tmp/v1 16d62d6 && npm ci --prefix .step-tmp/v1
//   copy scripts/measure/ into .step-tmp/v1/scripts/measure/
//   (in .step-tmp/v1) npx vite-node scripts/measure/run.ts --write <repo>/scripts/measure/v1-baseline.json --engine v1
//   git worktree remove --force .step-tmp/v1
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compareAc32, formatReport } from './compare';
import { MARKER_DIAMETER } from './counters';
import { inputs, measureInput, SIZES, type Measurement } from './measure';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function git(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function measureTree(engine: string, only: string[] | null): Measurement {
  const specs = inputs().filter((s) => !only || only.includes(s.name));
  const rows = specs.map((s) => {
    const t0 = performance.now();
    const row = measureInput(s);
    process.stderr.write(`${s.name.padEnd(20)} ${Math.round(performance.now() - t0)}ms\n`);
    return row;
  });
  return {
    schema: 1,
    engine,
    commit: git(['rev-parse', 'HEAD']),
    engineDirty: git(['status', '--porcelain', '--', 'src', 'tests/fixtures', 'tests/fixtures.ts']) !== '',
    markerDiameter: MARKER_DIAMETER,
    sizes: SIZES,
    config: 'withConfig({}) defaults of the measured engine',
    rows,
  };
}

function main(): number {
  const only = arg('only')?.split(',') ?? null;
  const write = arg('write');
  const m = measureTree(arg('engine') ?? (write ? 'v1' : 'v2'), only);
  const json = `${JSON.stringify(m, null, 2)}\n`;
  if (write) {
    writeFileSync(write, json);
    console.log(`wrote ${m.rows.length} inputs (${m.engine} ${m.commit.slice(0, 7)}${m.engineDirty ? ', engine files modified' : ''}) to ${write}`);
    return 0;
  }
  const extra = arg('json');
  if (extra) writeFileSync(extra, json);
  const baselinePath = arg('baseline') ?? fileURLToPath(new URL('./v1-baseline.json', import.meta.url));
  let base: Measurement;
  try {
    base = JSON.parse(readFileSync(baselinePath, 'utf8')) as Measurement;
  } catch (e) {
    console.error(`cannot read the v1 baseline ${baselinePath}: ${(e as Error).message}`);
    return 2;
  }
  const v1Rows = only ? base.rows.filter((r) => only.includes(r.name)) : base.rows;
  const verdict = compareAc32(v1Rows, m.rows, base.sizes);
  console.log(`v1 ${base.engine} ${base.commit.slice(0, 7)}  vs  ${m.engine} ${m.commit.slice(0, 7)}${m.engineDirty ? ' (uncommitted engine changes)' : ''}  marker ${MARKER_DIAMETER}px`);
  console.log(formatReport(v1Rows, m.rows, verdict));
  if (verdict.problems.length) return 2;
  return verdict.pass ? 0 : 1;
}

process.exitCode = main();
