import type { NetworkConfig } from '../ir/config';
import type {
  ClusteredGraph,
  CleanGraph,
  FileId,
  IntercityLink,
  LineId,
  MetroLine,
  MetroNetwork,
  ReducedEdge,
  ReducedGraph,
  ScoredGraph,
  Segment,
  SelectedGraph,
  Station,
  StationId,
  TransferLink,
} from '../ir/types';
import { basename, cmp, pairKey, stripExt } from '../ir/util';

const GENERIC = new Set(['index', 'main', 'mod', '__init__']);
const TRANSPARENT = new Set(['src', 'lib', 'source']);

/** Short station names: file stem, `index` files take their folder name, duplicates get a parent prefix (src/lib skipped). */
export function stationLabels(files: FileId[]): Record<FileId, string> {
  const base = (f: string, extra: number): string => {
    const segs = f.split('/');
    const stem = stripExt(basename(f));
    let dirs = segs.slice(0, -1);
    let head = stem;
    if (GENERIC.has(stem) && dirs.length) {
      // index.ts takes its folder name; src/lib folders are skipped when a better name exists.
      let k = dirs.length - 1;
      while (k > 0 && TRANSPARENT.has(dirs[k])) k--;
      head = dirs[k];
      dirs = dirs.slice(0, k);
    }
    const meaningful = dirs.filter((d) => !TRANSPARENT.has(d));
    const pool = extra <= meaningful.length ? meaningful : dirs;
    const prefix = extra > 0 ? pool.slice(Math.max(0, pool.length - extra)) : [];
    return [...prefix, head].join('/');
  };
  const out: Record<FileId, string> = {};
  const level = new Map<FileId, number>(files.map((f) => [f, 0]));
  for (let round = 0; round < 5; round++) {
    const labels = new Map<string, FileId[]>();
    for (const f of files) {
      const l = base(f, level.get(f)!);
      out[f] = l;
      labels.set(l, [...(labels.get(l) ?? []), f]);
    }
    let clash = false;
    for (const group of labels.values()) {
      if (group.length < 2) continue;
      clash = true;
      for (const f of group) level.set(f, level.get(f)! + 1);
    }
    if (!clash) break;
  }
  return out;
}

const sid = (f: FileId): StationId => `s:${f}`;

interface UEdge {
  a: FileId;
  b: FileId;
  w: number;
}

/** Orders a line's stations: the longest path of the maximum spanning tree is the spine, the rest attach to neighbours. */
export function orderLine(nodes: FileId[], edges: UEdge[], score: (f: FileId) => number): FileId[] {
  const byScore = (a: FileId, b: FileId) => score(b) - score(a) || cmp(a, b);
  if (nodes.length <= 2) return [...nodes].sort(byScore);
  const adjW = new Map<string, number>();
  for (const e of edges) adjW.set(pairKey(e.a, e.b), (adjW.get(pairKey(e.a, e.b)) ?? 0) + e.w);

  // Maximum spanning forest (Kruskal).
  const parent = new Map(nodes.map((n) => [n, n]));
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const tree = new Map<FileId, FileId[]>(nodes.map((n) => [n, []]));
  const sorted = [...adjW.entries()].sort((x, y) => y[1] - x[1] || cmp(x[0], y[0]));
  for (const [key] of sorted) {
    const [a, b] = key.split('\u0000');
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) continue;
    parent.set(ra, rb);
    tree.get(a)!.push(b);
    tree.get(b)!.push(a);
  }
  for (const list of tree.values()) list.sort(cmp);

  const bfs = (start: FileId) => {
    const dist = new Map<FileId, number>([[start, 0]]);
    const prev = new Map<FileId, FileId>();
    const q = [start];
    while (q.length) {
      const x = q.shift()!;
      for (const y of tree.get(x)!) {
        if (dist.has(y)) continue;
        dist.set(y, dist.get(x)! + 1);
        prev.set(y, x);
        q.push(y);
      }
    }
    let far = start;
    for (const [n, d] of dist) if (d > dist.get(far)! || (d === dist.get(far)! && cmp(n, far) < 0)) far = n;
    return { far, prev, size: dist.size };
  };

  // Spine: diameter of the biggest tree component.
  const ranked = [...nodes].sort(byScore);
  let start = ranked[0];
  let bestSize = -1;
  for (const n of ranked) {
    const s = bfs(n).size;
    if (s > bestSize) {
      bestSize = s;
      start = n;
    }
    if (bestSize === nodes.length) break;
  }
  const a = bfs(start).far;
  const { far: b, prev } = bfs(a);
  const order: FileId[] = [b];
  while (order[order.length - 1] !== a) order.push(prev.get(order[order.length - 1])!);

  const placed = new Set(order);
  const remaining = ranked.filter((n) => !placed.has(n));
  while (remaining.length) {
    let pick = -1;
    let anchor: FileId | null = null;
    for (let i = 0; i < remaining.length && pick < 0; i++) {
      let best: [FileId, number] | null = null;
      for (const p of order) {
        const w = adjW.get(pairKey(remaining[i], p));
        if (w && (!best || w > best[1] || (w === best[1] && cmp(p, best[0]) < 0))) best = [p, w];
      }
      if (best) {
        pick = i;
        anchor = best[0];
      }
    }
    if (pick < 0) {
      order.push(remaining.shift()!);
      continue;
    }
    const x = remaining.splice(pick, 1)[0];
    insertNear(order, x, anchor!);
  }
  return order;
}

function insertNear(order: string[], x: string, anchor: string, protectedPairs?: Set<string>): boolean {
  const i = order.indexOf(anchor);
  if (i === order.length - 1) {
    order.push(x);
    return true;
  }
  if (i === 0) {
    order.unshift(x);
    return true;
  }
  if (!protectedPairs || !protectedPairs.has(pairKey(order[i], order[i + 1]))) {
    order.splice(i + 1, 0, x);
    return true;
  }
  if (!protectedPairs.has(pairKey(order[i - 1], order[i]))) {
    order.splice(i, 0, x);
    return true;
  }
  return false;
}

/** Stage: logical metro network. No coordinates or colours here. */
export function buildNetwork(
  graph: CleanGraph,
  clustered: ClusteredGraph,
  scored: ScoredGraph,
  selected: SelectedGraph,
  reduced: ReducedGraph,
  cfg: NetworkConfig,
): MetroNetwork {
  const score = (f: FileId) => scored.scores[f]?.station ?? 0;
  const labels = stationLabels(selected.selected);
  const loc = new Map(graph.files.map((f) => [f.id, f.loc]));
  const stations = new Map<StationId, Station>();
  for (const f of selected.selected) {
    stations.set(sid(f), {
      id: sid(f),
      file: f,
      label: labels[f],
      homeLine: clustered.fileLine[f],
      lines: [clustered.fileLine[f]],
      interchange: false,
      score: score(f),
      loc: loc.get(f) ?? 0,
    });
  }

  const reducedByPair = new Map<string, ReducedEdge>();
  const rank = (e: ReducedEdge) => (e.kind === 'direct' ? 2 : 1) * 1000 + e.weight;
  for (const e of reduced.edges) {
    const key = pairKey(e.source, e.target);
    const prev = reducedByPair.get(key);
    if (!prev || rank(e) > rank(prev) || (rank(e) === rank(prev) && cmp(e.id, prev.id) < 0)) reducedByPair.set(key, e);
  }

  const orders = new Map<LineId, FileId[]>();
  for (const line of clustered.lines) {
    const nodes = selected.byLine[line.id] ?? [];
    const inLine = new Set(nodes);
    const edges: UEdge[] = reduced.edges
      .filter((e) => inLine.has(e.source) && inLine.has(e.target))
      .map((e) => ({ a: e.source, b: e.target, w: e.kind === 'direct' ? 2 : 1 }));
    orders.set(line.id, orderLine(nodes, edges, score));
  }

  // Cross-line relations: shared interchange for hubs, transfer link otherwise.
  // Relations between cities become intercity rail instead (never shared stations or transfers).
  const cityOf = new Map(clustered.lines.map((l) => [l.id, l.city]));
  const crossLines = new Map<FileId, Set<LineId>>();
  const byLinePair = new Map<string, ReducedEdge[]>();
  const byCityPair = new Map<string, ReducedEdge[]>();
  for (const e of reducedByPair.values()) {
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la === lb) continue;
    if (cityOf.get(la) !== cityOf.get(lb)) {
      const key = pairKey(cityOf.get(la)!, cityOf.get(lb)!);
      byCityPair.set(key, [...(byCityPair.get(key) ?? []), e]);
      continue;
    }
    (crossLines.get(e.source) ?? crossLines.set(e.source, new Set()).get(e.source)!).add(lb);
    (crossLines.get(e.target) ?? crossLines.set(e.target, new Set()).get(e.target)!).add(la);
    const key = pairKey(la, lb);
    byLinePair.set(key, [...(byLinePair.get(key) ?? []), e]);
  }
  const best = (list: ReducedEdge[]) =>
    [...list].sort((x, y) => rank(y) - rank(x) || score(y.source) + score(y.target) - score(x.source) - score(x.target) || cmp(x.id, y.id))[0];
  const pairOrder = [...byLinePair.entries()].sort((x, y) => {
    const bx = best(x[1]);
    const by = best(y[1]);
    return rank(by) - rank(bx) || y[1].length - x[1].length || cmp(x[0], y[0]);
  });

  const protectedPairs = new Set<string>();
  const sharedSeg = new Map<string, ReducedEdge>();
  const transfers: TransferLink[] = [];
  const isHub = (f: FileId) => (crossLines.get(f)?.size ?? 0) >= 2;
  for (const [, list] of pairOrder) {
    const e = best(list);
    const tryShare = (hub: FileId, anchor: FileId): boolean => {
      const st = stations.get(sid(hub))!;
      const line = clustered.fileLine[anchor];
      if (!isHub(hub) || st.lines.includes(line) || st.lines.length >= cfg.maxLinesPerStation) return false;
      const order = orders.get(line)!;
      if (!insertNear(order, hub, anchor, protectedPairs)) return false;
      st.lines.push(line);
      protectedPairs.add(pairKey(hub, anchor));
      sharedSeg.set(`${line}|${pairKey(hub, anchor)}`, e);
      return true;
    };
    const hubFirst = score(e.target) >= score(e.source) ? [e.target, e.source] : [e.source, e.target];
    if (tryShare(hubFirst[0], hubFirst[1]) || tryShare(hubFirst[1], hubFirst[0])) continue;
    transfers.push({ a: sid(e.source), b: sid(e.target), provenance: e.provenance });
  }

  const lines: MetroLine[] = clustered.lines.map((l) => {
    const order = orders.get(l.id)!;
    const segments: Segment[] = [];
    for (let i = 0; i + 1 < order.length; i++) {
      const x = order[i];
      const y = order[i + 1];
      const sameLine = clustered.fileLine[x] === l.id && clustered.fileLine[y] === l.id;
      const r = sameLine ? reducedByPair.get(pairKey(x, y)) : sharedSeg.get(`${l.id}|${pairKey(x, y)}`);
      segments.push({
        line: l.id,
        a: sid(x),
        b: sid(y),
        kind: r ? r.kind : 'membership',
        provenance: r ? r.provenance : [],
      });
    }
    return { id: l.id, index: l.index, name: l.name, nameExtra: l.nameExtra, stations: order.map(sid), segments };
  });

  // One rail per related city pair, drawn on its strongest analysed relation.
  const cityImports = new Map<string, number>();
  for (const e of graph.edges) {
    const ca = cityOf.get(clustered.fileLine[e.source]);
    const cb = cityOf.get(clustered.fileLine[e.target]);
    if (ca !== cb) cityImports.set(pairKey(ca!, cb!), (cityImports.get(pairKey(ca!, cb!)) ?? 0) + 1);
  }
  const intercity: IntercityLink[] = [...byCityPair.entries()]
    .sort((x, y) => cmp(x[0], y[0]))
    .map(([key, list]) => {
      const e = best(list);
      const ca = cityOf.get(clustered.fileLine[e.source])!;
      const cb = cityOf.get(clustered.fileLine[e.target])!;
      const [cityA, cityB, a, b] = cmp(ca, cb) <= 0 ? [ca, cb, e.source, e.target] : [cb, ca, e.target, e.source];
      return { cityA, cityB, a: sid(a), b: sid(b), provenance: e.provenance, weight: cityImports.get(key) ?? 0 };
    });

  const transferEnds = new Set([...transfers, ...intercity].flatMap((t) => [t.a, t.b]));
  for (const s of stations.values()) {
    s.lines.sort(cmp);
    s.interchange = s.lines.length >= 2 || transferEnds.has(s.id);
  }
  return {
    meta: graph.meta,
    cities: clustered.cities,
    lines,
    stations: [...stations.values()].sort((a, b) => cmp(a.id, b.id)),
    transfers: transfers.sort((a, b) => cmp(`${a.a}|${a.b}`, `${b.a}|${b.b}`)),
    intercity,
  };
}
