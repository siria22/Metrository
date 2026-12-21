import type { MetroConfig } from '../ir/config';
import type { RawGraph } from '../ir/types';
import { normalizePath, rng } from '../ir/util';
import { aggregateModules } from './aggregate';
import { clusterCities } from './cluster';
import type { MetroResult } from './generate';
import { preprocess } from './preprocess';
import { graphCentrality, scoreFiles } from './score';
import { selectStations } from './select';

// Abstraction quality measures (input doc §17, §52.1).

/** Normalised mutual information of two labelings of the same items (geometric mean of entropies). */
export function nmi(a: string[], b: string[]): number {
  const n = a.length;
  if (n === 0 || n !== b.length) return 0;
  const ca = new Map<string, number>();
  const cb = new Map<string, number>();
  const joint = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    ca.set(a[i], (ca.get(a[i]) ?? 0) + 1);
    cb.set(b[i], (cb.get(b[i]) ?? 0) + 1);
    const k = `${a[i]}\u0000${b[i]}`;
    joint.set(k, (joint.get(k) ?? 0) + 1);
  }
  const h = (m: Map<string, number>) => [...m.values()].reduce((s, c) => s - (c / n) * Math.log(c / n), 0);
  const ha = h(ca);
  const hb = h(cb);
  if (ha === 0 || hb === 0) return ha === hb ? 1 : 0;
  let mi = 0;
  for (const [k, c] of joint) {
    const [x, y] = k.split('\u0000');
    mi += (c / n) * Math.log((c * n) / (ca.get(x)! * cb.get(y)!));
  }
  return Math.max(0, Math.min(1, mi / Math.sqrt(ha * hb)));
}

/** The eight abstraction-quality measures of input doc §52.1. Ratios are 0..1. */
export interface AbstractionReport {
  /** Node Retention Ratio: stations / analysed files. */
  nodeRetention: number;
  /** Module Compression Ratio: lines / physical modules. */
  moduleCompression: number;
  /** Group Coverage: share of major modules (3% of files or more) that keep at least one station. */
  groupCoverage: number;
  /** Inter-group Relation Coverage: related line pairs still joined after reduction. */
  relationCoverage: number;
  /** Provenance Coverage: drawn items whose source files and edges resolve. */
  provenanceCoverage: number;
  /** Constraint Violations: budget and user-requirement breaches (each listed). */
  constraintViolations: string[];
  /** Selection Stability: mean Jaccard of the selection after dropping 2% of imports (null when not measured). */
  selectionStability: number | null;
  /** Execution Time: sum of stage times in ms. */
  executionMs: number;
}

/** Counts every drawn item that must trace back to the clean graph, and how many do. */
export function provenanceCoverage(res: MetroResult): { checked: number; valid: number } {
  const files = new Set(res.clean.files.map((f) => f.id));
  const edges = new Map(res.clean.edges.map((e) => [e.id, e]));
  let checked = 0;
  let valid = 0;
  const chainOk = (source: string, target: string, via: string[], prov: string[]) => {
    if (prov.length !== via.length + 1) return false;
    const nodes = [source, ...via, target];
    return prov.every((id, i) => {
      const e = edges.get(id);
      return !!e && e.source === nodes[i] && e.target === nodes[i + 1];
    });
  };
  const chains = new Map<string, Set<string>>();
  for (const r of res.reduced.edges) {
    checked++;
    const ok = chainOk(r.source, r.target, r.via, r.provenance) && (r.kind === 'direct') === (r.via.length === 0);
    if (ok) valid++;
    const k = [r.source, r.target].sort().join('|');
    if (!chains.has(k)) chains.set(k, new Set());
    chains.get(k)!.add(r.provenance.join());
  }
  const st = new Map(res.network.stations.map((s) => [s.id, s]));
  const traced = (a: string, b: string, prov: string[]) => chains.get([st.get(a)!.file, st.get(b)!.file].sort().join('|'))?.has(prov.join()) ?? false;
  for (const s of res.network.stations) {
    checked++;
    if (files.has(s.file) && res.clustered.fileLine[s.file] === s.homeLine) valid++;
  }
  for (const l of res.network.lines)
    for (const g of l.segments) {
      if (g.kind === 'membership') continue;
      checked++;
      if (traced(g.a, g.b, g.provenance)) valid++;
    }
  for (const t of res.network.transfers) {
    checked++;
    if (traced(t.a, t.b, t.provenance)) valid++;
  }
  return { checked, valid };
}

export function constraintViolations(res: MetroResult, config: MetroConfig): string[] {
  const out: string[] = [];
  const sel = config.selection;
  if (res.clustered.lines.length > config.clustering.maxLines) out.push('lines-over-max');
  if (res.selected.selected.length > sel.maxStations) out.push('stations-over-max');
  for (const l of res.clustered.lines) {
    const eligible = l.files.filter((f) => !res.selected.excluded.includes(f)).length;
    if ((res.selected.byLine[l.id]?.length ?? 0) < Math.min(sel.minStationsPerLine, eligible)) out.push(`line-minimum:${l.id}`);
  }
  const chosen = new Set(res.selected.selected);
  for (const p of sel.pinned.map((x) => normalizePath(x.trim())).filter(Boolean)) if (!chosen.has(p)) out.push(`pinned-missing:${p}`);
  for (const x of sel.excluded.map((y) => normalizePath(y.trim())).filter(Boolean)) if (chosen.has(x)) out.push(`excluded-present:${x}`);
  return out;
}

/** Re-selects after dropping a small share of imports and compares the selections (Jaccard). */
export function selectionStability(raw: RawGraph, config: MetroConfig, base: string[], trials = 3, dropShare = 0.02): number {
  const select = (r: RawGraph) => {
    const clean = preprocess(r, config.preprocess, config.selection.pinned);
    const modules = aggregateModules(clean, config.aggregation);
    const clustered = clusterCities(modules, clean, config.clustering);
    const scored = scoreFiles(clean, clustered, config.scoring, graphCentrality(clean, config.scoring));
    return selectStations(clean, clustered, scored, config.selection).selected;
  };
  const a = new Set(base);
  let sum = 0;
  for (let t = 0; t < trials; t++) {
    const rand = rng(9001 + t);
    const perturbed: RawGraph = { ...raw, edges: raw.edges.filter(() => rand() >= dropShare) };
    let b: Set<string>;
    try {
      b = new Set(select(perturbed));
    } catch {
      continue;
    }
    const inter = [...a].filter((x) => b.has(x)).length;
    const union = new Set([...a, ...b]).size;
    sum += union ? inter / union : 1;
  }
  return sum / trials;
}

export function abstractionReport(raw: RawGraph, res: MetroResult, config: MetroConfig, opts: { stability?: boolean } = {}): AbstractionReport {
  const files = res.clean.files.length;
  const major = res.modules.modules.filter((m) => m.files.length >= Math.max(3, files * 0.03));
  const chosen = new Set(res.selected.selected);
  const covered = major.filter((m) => m.files.some((f) => chosen.has(f))).length;
  const r = res.reduced.report;
  const prov = provenanceCoverage(res);
  return {
    nodeRetention: files ? r.stations / files : 0,
    moduleCompression: r.modules ? r.lines / r.modules : 0,
    groupCoverage: major.length ? covered / major.length : 1,
    relationCoverage: r.interLinePairs ? r.interLinePairsKept / r.interLinePairs : 1,
    provenanceCoverage: prov.checked ? prov.valid / prov.checked : 1,
    constraintViolations: constraintViolations(res, config),
    selectionStability: opts.stability === false ? null : selectionStability(raw, config, res.selected.selected),
    executionMs: Object.values(res.timings).reduce((s, v) => s + v, 0),
  };
}
