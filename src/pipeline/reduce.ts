import type { ReductionConfig } from '../ir/config';
import type { CleanGraph, ClusteredGraph, ModuleGraph, ReducedEdge, ReducedGraph, SelectedGraph } from '../ir/types';
import { cmp, pairKey } from '../ir/util';

/**
 * Stage F: keeps direct relations between selected files and folds paths through
 * omitted files into indirect edges (up to maxIndirectHops). It never invents an edge.
 */
export function reduceDependencies(
  graph: CleanGraph,
  modules: ModuleGraph,
  clustered: ClusteredGraph,
  selected: SelectedGraph,
  cfg: ReductionConfig,
): ReducedGraph {
  const S = new Set(selected.selected);
  const out = new Map<string, { target: string; id: string; weight: number }[]>();
  for (const e of graph.edges) {
    const list = out.get(e.source) ?? [];
    list.push({ target: e.target, id: e.id, weight: e.weight });
    out.set(e.source, list);
  }
  for (const list of out.values()) list.sort((a, b) => cmp(a.target, b.target));

  const edges: ReducedEdge[] = [];
  const direct = new Set<string>();
  for (const e of graph.edges) {
    if (!S.has(e.source) || !S.has(e.target)) continue;
    direct.add(`${e.source}>${e.target}`);
    edges.push({ id: `d:${e.source}>${e.target}`, source: e.source, target: e.target, kind: 'direct', via: [], provenance: [e.id], weight: e.weight });
  }
  const directKept = edges.length;

  for (const s of [...S].sort(cmp)) {
    const seen = new Set<string>([s]);
    let frontier: { node: string; via: string[]; prov: string[] }[] = [{ node: s, via: [], prov: [] }];
    const found = new Set<string>();
    let visited = 0;
    for (let hop = 1; hop <= cfg.maxIndirectHops && frontier.length; hop++) {
      const next: typeof frontier = [];
      for (const cur of frontier) {
        for (const { target, id } of out.get(cur.node) ?? []) {
          if (seen.has(target)) continue;
          if (S.has(target)) {
            if (hop >= 2 && !found.has(target) && !direct.has(`${s}>${target}`)) {
              found.add(target);
              edges.push({
                id: `i:${s}>${target}`,
                source: s,
                target,
                kind: 'indirect',
                via: cur.via,
                provenance: [...cur.prov, id],
                weight: 1 / hop,
              });
            }
            continue;
          }
          seen.add(target);
          if (++visited > cfg.maxVisitedPerSource) break;
          next.push({ node: target, via: [...cur.via, target], prov: [...cur.prov, id] });
        }
      }
      frontier = next;
    }
  }
  edges.sort((a, b) => cmp(a.id, b.id));

  const linePairs = new Set<string>();
  for (const e of graph.edges) {
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la !== lb) linePairs.add(pairKey(la, lb));
  }
  // A kept pair counts only when the two lines are related in the clean graph. An indirect chain can
  // join lines with no direct import between them; that is a derived relation, not a covered one.
  const keptPairs = new Set<string>();
  for (const e of edges) {
    const la = clustered.fileLine[e.source];
    const lb = clustered.fileLine[e.target];
    if (la !== lb && linePairs.has(pairKey(la, lb))) keptPairs.add(pairKey(la, lb));
  }

  return {
    stations: [...S].sort(cmp),
    edges,
    report: {
      rawFiles: graph.files.length + graph.removed.files,
      isolatedFiles: graph.isolated.length,
      files: graph.files.length,
      stations: S.size,
      // Lines are built from these modules; a city that splits a big module counts its parts (R35).
      modules: Math.max(modules.modules.length, new Set(clustered.lines.flatMap((l) => l.modules)).size),
      lines: clustered.lines.length,
      cities: clustered.cities.length,
      edges: graph.edges.length,
      directKept,
      indirectAdded: edges.length - directKept,
      interLinePairs: linePairs.size,
      interLinePairsKept: keptPairs.size,
      fileRatio: graph.files.length ? S.size / graph.files.length : 0,
      edgeRatio: graph.edges.length ? edges.length / graph.edges.length : 0,
    },
  };
}
