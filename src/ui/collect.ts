// Collection then language analysis. src/source may not import src/lang (SYSTEM §3-2), so the screen joins them here.
import type { RawGraph } from '../ir/types';
import { buildRawGraph } from '../lang/build';
import { fetchSources, type CollectOptions, type CollectStats } from '../source/github';

export async function fetchRepository(
  input: string,
  opts: CollectOptions = {},
): Promise<{ raw: RawGraph; stats: CollectStats }> {
  const collected = await fetchSources(input, opts);
  return { raw: buildRawGraph(collected.input), stats: collected.stats };
}
