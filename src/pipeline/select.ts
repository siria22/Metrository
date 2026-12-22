import type { SelectionConfig } from '../ir/config';
import type { CleanGraph, ClusteredGraph, FileId, LineId, ScoredGraph, SelectReason, SelectedGraph } from '../ir/types';
import { cmp, normalizePath, pairKey } from '../ir/util';

export type SelectionErrorCode = 'conflict' | 'unknown-file' | 'pinned-over-budget' | 'minimum-over-budget';

export class SelectionError extends Error {
  constructor(
    public code: SelectionErrorCode,
    public files: string[] = [],
    public need = 0,
  ) {
    super(`${code}${files.length ? `: ${files.join(', ')}` : ''}`);
    this.name = 'SelectionError';
  }
}

const clean = (list: string[]) => [...new Set(list.map((s) => normalizePath(s.trim())).filter((s) => s !== ''))].sort(cmp);

/** Splits `total` across weights with the largest-remainder method, respecting per-item caps. */
export function allocate(total: number, weights: number[], caps: number[]): number[] {
  const out = weights.map(() => 0);
  let left = total;
  for (let round = 0; round < 32 && left > 0; round++) {
    const open = weights.map((w, i) => (out[i] < caps[i] && w > 0 ? i : -1)).filter((i) => i >= 0);
    if (open.length === 0) break;
    const wsum = open.reduce((s, i) => s + weights[i], 0);
    const raw = open.map((i) => (left * weights[i]) / wsum);
    const give = raw.map((r, k) => Math.min(Math.floor(r), caps[open[k]] - out[open[k]]));
    let used = give.reduce((s, g) => s + g, 0);
    open.forEach((i, k) => (out[i] += give[k]));
    const rest = left - used;
    const order = open
      .map((i, k) => ({ i, frac: raw[k] - Math.floor(raw[k]) }))
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    let r = rest;
    for (const { i } of order) {
      if (r <= 0) break;
      if (out[i] < caps[i]) {
        out[i]++;
        r--;
        used++;
      }
    }
    left = total - out.reduce((s, v) => s + v, 0);
    if (used === 0) break;
  }
  return out;
}

/**
 * Stations the selection must place before it spends anything on importance: every pinned file, and
 * on each line at least `minPerLine` stations (or all its eligible files when it has fewer).
 */
export function stationNeed(clustered: ClusteredGraph, pinned: Set<FileId>, excluded: Set<FileId>, minPerLine: number) {
  const eligible = clustered.lines.map((l) => l.files.filter((f) => !excluded.has(f)));
  const pinnedIn = clustered.lines.map((l) => l.files.filter((f) => pinned.has(f)));
  const minimum = eligible.map((e) => Math.min(minPerLine, e.length));
  const need = minimum.map((m, i) => Math.max(m, pinnedIn[i].length));
  return { eligible, pinnedIn, minimum, need, total: need.reduce((s, v) => s + v, 0) };
}

/** Stage E: hierarchical station budget (city > line > file) and representative selection. */
export function selectStations(graph: CleanGraph, clustered: ClusteredGraph, scored: ScoredGraph, cfg: SelectionConfig, prefer?: ReadonlySet<FileId>): SelectedGraph {
  const pinned = clean(cfg.pinned);
  const excluded = clean(cfg.excluded);
  const both = pinned.filter((f) => excluded.includes(f));
  if (both.length) throw new SelectionError('conflict', both);
  const known = new Set(graph.files.map((f) => f.id));
  const unknown = [...pinned, ...excluded].filter((f) => !known.has(f));
  if (unknown.length) throw new SelectionError('unknown-file', unknown);
  if (pinned.length > cfg.maxStations) throw new SelectionError('pinned-over-budget', pinned, pinned.length);

  const ex = new Set(excluded);
  const pin = new Set(pinned);
  const score = (f: FileId) => scored.scores[f]?.station ?? 0;
  // Growth (SYSTEM §4-7): on an equal score the neighbouring snapshot's stations go first.
  const preferred = (f: FileId) => (prefer?.has(f) ? 1 : 0);
  const byScore = (a: FileId, b: FileId) => score(b) - score(a) || preferred(b) - preferred(a) || cmp(a, b);

  const lines = clustered.lines;
  const { eligible, pinnedIn, minimum, need, total: needSum } = stationNeed(clustered, pin, ex, cfg.minStationsPerLine);
  if (needSum > cfg.maxStations) throw new SelectionError('minimum-over-budget', [], needSum);

  // City first, then line: each city gets a square-root share of what is left after the minimums,
  // then splits it across its lines the same way. With one city this is a single split over lines.
  const extra = new Array<number>(lines.length).fill(0);
  const cities = clustered.cities.length ? clustered.cities : [{ id: 'C1', lines: lines.map((l) => l.id) }];
  const members = cities.map((c) => lines.map((l, i) => (c.lines.includes(l.id) ? i : -1)).filter((i) => i >= 0));
  const cityShare =
    cities.length === 1
      ? [cfg.maxStations - needSum]
      : allocate(
          cfg.maxStations - needSum,
          members.map((m) => Math.sqrt(m.reduce((s, i) => s + eligible[i].length, 0))),
          members.map((m) => m.reduce((s, i) => s + eligible[i].length - need[i], 0)),
        );
  members.forEach((m, c) => {
    const part = allocate(
      cityShare[c],
      m.map((i) => Math.sqrt(eligible[i].length)),
      m.map((i) => eligible[i].length - need[i]),
    );
    m.forEach((i, k) => (extra[i] = part[k]));
  });
  const budget: Record<LineId, number> = {};
  lines.forEach((l, i) => (budget[l.id] = need[i] + extra[i]));

  const chosen = new Map<LineId, FileId[]>(lines.map((l) => [l.id, []]));
  const reasons: Record<FileId, SelectReason> = {};
  const take = (line: LineId, f: FileId, why: SelectReason) => {
    if (reasons[f]) return;
    chosen.get(line)!.push(f);
    reasons[f] = why;
  };
  lines.forEach((l, i) => pinnedIn[i].forEach((f) => take(l.id, f, 'pinned')));

  // Keep one representative file pair for each strongly connected line pair.
  const pairs = new Map<string, { la: LineId; lb: LineId; total: number; best: { a: FileId; b: FileId; w: number } }>();
  for (const e of graph.edges) {
    if (ex.has(e.source) || ex.has(e.target)) continue;
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la === lb) continue;
    const key = pairKey(la, lb);
    const rec = pairs.get(key) ?? { la, lb, total: 0, best: { a: e.source, b: e.target, w: -1 } };
    rec.total += e.weight;
    const w = e.weight * (1 + score(e.source) + score(e.target));
    const better =
      w > rec.best.w + 1e-12 ||
      (Math.abs(w - rec.best.w) <= 1e-12 && cmp(`${e.source}>${e.target}`, `${rec.best.a}>${rec.best.b}`) < 0);
    if (better) rec.best = { a: e.source, b: e.target, w };
    pairs.set(key, rec);
  }
  const transferCap = new Map(lines.map((l) => [l.id, Math.max(1, Math.floor(budget[l.id] * 0.6))]));
  const used = (line: LineId) => chosen.get(line)!.length;
  const ordered = [...pairs.entries()].sort((x, y) => y[1].total - x[1].total || cmp(x[0], y[0])).slice(0, cfg.maxTransferPairs);
  for (const [, p] of ordered) {
    const la = clustered.fileLine[p.best.a];
    const lb = clustered.fileLine[p.best.b];
    const needA = reasons[p.best.a] ? 0 : 1;
    const needB = reasons[p.best.b] ? 0 : 1;
    const fitsA = used(la) + needA <= Math.min(budget[la], transferCap.get(la)! + pinnedIn[lines.findIndex((l) => l.id === la)].length);
    const fitsB = used(lb) + needB <= Math.min(budget[lb], transferCap.get(lb)! + pinnedIn[lines.findIndex((l) => l.id === lb)].length);
    if (!fitsA || !fitsB) continue;
    take(la, p.best.a, 'transfer');
    take(lb, p.best.b, 'transfer');
  }

  lines.forEach((l, i) => {
    const rest = eligible[i].filter((f) => !reasons[f]).sort(byScore);
    for (const f of rest) {
      if (used(l.id) >= budget[l.id]) break;
      take(l.id, f, used(l.id) < minimum[i] ? 'minimum' : 'importance');
    }
  });

  const byLine: Record<LineId, FileId[]> = {};
  for (const l of lines) byLine[l.id] = [...chosen.get(l.id)!].sort(cmp);
  return {
    selected: Object.values(byLine).flat().sort(cmp),
    byLine,
    reasons,
    excluded,
    budget,
  };
}
