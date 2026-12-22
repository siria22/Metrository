// M10 harness: draws the 28 AC3-2 inputs with the engine of the tree this file sits in and counts them.
// The relative imports resolve to v1 code when this folder is copied into a 16d62d6 worktree (paths are the same there).
import { createHash } from 'node:crypto';
import { withConfig } from '../../src/ir/config';
import type { RawGraph } from '../../src/ir/types';
import { generate } from '../../src/pipeline/generate';
import * as quality from '../../src/pipeline/quality';
import { SYNTHETIC_KINDS, synthetic, type SyntheticKind } from '../../src/synthetic/graphs';
import { FIXTURE_REPOS, loadFixture } from '../../tests/fixtures';
import {
  gridSteps,
  labelOverlapPairs,
  labelsOnMarkers,
  labelsOnRails,
  mean,
  multiLineCities,
  passageLengths,
  railKind,
  selectionStability,
  type LayoutShape,
} from './counters';

/** Synthetic graph sizes (PRD AC3-2 분모, RISKS E3). */
export const SIZES = [200, 600];

export interface InputSpec {
  name: string;
  group: 'synthetic' | 'fixture';
  kind: string;
  size: number | null;
  load: () => RawGraph;
}

/** 12 synthetic kinds × 2 sizes, then the 4 fixtures: 28 inputs. */
export function inputs(): InputSpec[] {
  const out: InputSpec[] = [];
  for (const size of SIZES)
    for (const kind of SYNTHETIC_KINDS) out.push({ name: `${kind}-${size}`, group: 'synthetic', kind, size, load: () => synthetic(kind as SyntheticKind, size) });
  for (const repo of FIXTURE_REPOS) out.push({ name: repo, group: 'fixture', kind: 'fixture', size: null, load: () => loadFixture(repo) });
  return out;
}

/** Hash of what the engine reads from an input, so v1 and v2 rows can be checked to come from the same graph. */
export function inputHash(raw: RawGraph): string {
  const h = createHash('sha256');
  h.update(JSON.stringify([raw.files.map((f) => [f.id, f.loc]), raw.edges.map((e) => [e.id, e.source, e.target, e.kind, e.weight]), raw.packages]));
  return h.digest('hex').slice(0, 16);
}

/** One measured input. Field names follow SYSTEM §1 QualityReport where it names them. */
export interface InputRow {
  name: string;
  group: 'synthetic' | 'fixture';
  kind: string;
  size: number | null;
  inputHash: string;
  files: number;
  stations: number;
  labels: number;
  /** Label pairs that overlap. */
  labelOverlaps: number;
  /** Label–line-rail pairs where the label covers the rail. */
  labelOnLine: number;
  /** AC3-2 line 1 value: labelOverlaps + labelOnLine. */
  overlap: number;
  /** Not in AC3-2: labels covering transfer passages, intercity rails, other stations' 16px markers. */
  labelOnPassage: number;
  labelOnIntercity: number;
  labelOnMarker: number;
  passages: number;
  /** Mean grid length of all transfer passages (diagonal step = sqrt 2); null without passages. */
  passageMean: number | null;
  /** Same in whole grid steps (diagonal step = 1). */
  passageMeanSteps: number | null;
  cities: number;
  multiLineCities: number;
  /** Harness redraw: Jaccard mean of drawn station sets over 3 trials dropping 2% of imports. */
  stability: number;
  /** The engine's own quality.ts `selectionStability` on the same run; null if the engine no longer has it. */
  stabilityEngine: number | null;
  /** v1 relationCoverage: inter-line pairs kept / related inter-line pairs (1 without related pairs). */
  preservation: number;
}

/** Draws one input with default settings and counts everything AC3-2 compares. */
export function measureInput(spec: InputSpec): InputRow {
  const raw = spec.load();
  const cfg = withConfig({});
  const res = generate(raw, cfg);
  const layout = res.layout as unknown as LayoutShape;
  const drawn = (l: LayoutShape) => l.network.stations.map((s) => s.file);
  const base = drawn(layout);
  const lens = passageLengths(layout);
  const steps = layout.edges.filter((e) => railKind(e) === 'passage').map((e) => gridSteps(e.grid));
  const labelOverlaps = labelOverlapPairs(layout.labels);
  const labelOnLine = labelsOnRails(layout, 'line');
  const r = res.reduced.report;
  const engineStability = (quality as { selectionStability?: (raw: RawGraph, c: typeof cfg, base: string[]) => number }).selectionStability;
  return {
    name: spec.name,
    group: spec.group,
    kind: spec.kind,
    size: spec.size,
    inputHash: inputHash(raw),
    files: res.clean.files.length,
    stations: base.length,
    labels: layout.labels.length,
    labelOverlaps,
    labelOnLine,
    overlap: labelOverlaps + labelOnLine,
    labelOnPassage: labelsOnRails(layout, 'passage'),
    labelOnIntercity: labelsOnRails(layout, 'intercity'),
    labelOnMarker: labelsOnMarkers(layout),
    passages: lens.length,
    passageMean: mean(lens),
    passageMeanSteps: mean(steps),
    cities: layout.network.cities.length,
    multiLineCities: multiLineCities(layout.network),
    stability: selectionStability(raw, (g) => drawn(generate(g, cfg).layout as unknown as LayoutShape), base),
    stabilityEngine: typeof engineStability === 'function' ? engineStability(raw, cfg, res.selected.selected) : null,
    preservation: r.interLinePairs ? r.interLinePairsKept / r.interLinePairs : 1,
  };
}

export interface Measurement {
  schema: 1;
  /** Which engine: 'v1' for the baseline, 'v2' otherwise. */
  engine: string;
  /** Commit of the measured tree and whether the engine (src/) or the fixtures differ from it. */
  commit: string;
  engineDirty: boolean;
  markerDiameter: number;
  sizes: number[];
  config: string;
  rows: InputRow[];
}
