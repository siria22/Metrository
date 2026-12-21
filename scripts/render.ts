// Usage: npx vite-node scripts/render.ts <owner/repo | synthetic:kind:n | graph.json> <out.svg> [maxLines] [maxStations] [--save-graph path.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { fetchRepository } from '../src/analyze/github';
import { withConfig } from '../src/ir/config';
import { parseRawGraph, serializeRawGraph, validateRawGraph } from '../src/ir/graph-io';
import type { RawGraph } from '../src/ir/types';
import { generate } from '../src/pipeline/generate';
import { synthetic, type SyntheticKind } from '../src/synthetic/graphs';

const args = process.argv.slice(2);
const saveAt = args.indexOf('--save-graph');
const savePath = saveAt >= 0 ? args[saveAt + 1] : undefined;
if (saveAt >= 0) args.splice(saveAt, 2);
const [input, out, lines, stations] = args;
if (!input || !out) {
  console.error('usage: render.ts <owner/repo | synthetic:kind:n | graph.json> <out.svg> [maxLines] [maxStations] [--save-graph path.json]');
  process.exit(1);
}

let raw: RawGraph;
if (input.startsWith('synthetic:')) {
  const [, kind, n] = input.split(':');
  raw = synthetic(kind as SyntheticKind, Number(n));
} else if (input.endsWith('.json')) {
  raw = parseRawGraph(readFileSync(input, 'utf8'));
} else {
  const t0 = performance.now();
  const res = await fetchRepository(input);
  raw = res.raw;
  console.log(`fetched in ${Math.round(performance.now() - t0)} ms`, res.stats);
}
const issues = validateRawGraph(raw);
if (issues.length) console.warn('graph issues', issues.slice(0, 10), issues.length);
if (savePath) {
  writeFileSync(savePath, serializeRawGraph(raw));
  console.log('saved graph', savePath);
}
const cfg = withConfig({
  clustering: lines ? { maxLines: Number(lines) } : {},
  selection: stations ? { maxStations: Number(stations) } : {},
});
const t1 = performance.now();
const result = generate(raw, cfg);
console.log(`generated in ${Math.round(performance.now() - t1)} ms`);
console.log('modules', result.modules.strategy, result.modules.modules.length);
console.log('report', result.reduced.report);
console.log('lines', result.network.lines.map((l) => `${l.id} ${l.name} (${l.stations.length})`).join(', '));
console.log('interchanges', result.network.stations.filter((s) => s.interchange).length, 'transfers', result.network.transfers.length);
writeFileSync(out, result.svg);
console.log('wrote', out);
