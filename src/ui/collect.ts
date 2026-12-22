// Collection then language analysis. src/source may not import src/lang (SYSTEM §3-2), so the screen joins them here.
import type { RawGraph, RepoMeta } from '../ir/types';
import { buildRawGraph } from '../lang/build';
import { fetchMoreSources, fetchSources, type CollectedSources, type CollectOptions, type CollectStats } from '../source/github';

/** A collected repository: the graph, the counts, RepoMeta, and the kept sources a scope toggle builds on. */
export interface Collection {
  raw: RawGraph;
  stats: CollectStats;
  repo: RepoMeta;
  sources: CollectedSources;
}

export async function fetchRepository(
  input: string,
  opts: CollectOptions = {},
): Promise<Collection> {
  const collected = await fetchSources(input, opts);
  return { raw: buildRawGraph(collected.input), stats: collected.stats, repo: collected.repo, sources: collected };
}

/** After a tests or default-exclude toggle: downloads only the new paths and rebuilds the graph (R9, SYSTEM §4-1). */
export async function fetchMoreRepository(prev: Collection, opts: CollectOptions = {}): Promise<Collection> {
  const collected = await fetchMoreSources(prev.sources, opts);
  return { raw: buildRawGraph(collected.input), stats: collected.stats, repo: collected.repo, sources: collected };
}
