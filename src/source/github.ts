import { isAuxPath, isConfigPath, isFetchableSource, isTestPath } from '../ir/paths';
import type { BuildInput, SourceFile } from '../ir/types';
import { cmp } from '../ir/util';

export type CollectErrorCode = 'bad-input' | 'not-found' | 'rate-limit' | 'empty' | 'no-source' | 'network';

export class CollectError extends Error {
  constructor(
    public code: CollectErrorCode,
    public detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'CollectError';
  }
}

export interface RepoRef {
  owner: string;
  repo: string;
  ref?: string;
}

export function parseRepoInput(input: string): RepoRef | null {
  let s = input.trim();
  if (s === '' || /\s/.test(s)) return null;
  s = s.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^github\.com\//, '');
  s = s.replace(/[?#].*$/, '').replace(/\/+$/, '');
  const segs = s.split('/');
  if (segs.length < 2) return null;
  const owner = segs[0];
  const repo = segs[1].replace(/\.git$/, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(owner)) return null;
  if (!/^[A-Za-z0-9._-]+$/.test(repo)) return null;
  if (segs[2] === 'tree' && segs.length > 3) return { owner, repo, ref: segs.slice(3).join('/') };
  if (segs.length > 2) return null;
  return { owner, repo };
}

export type CollectProgress =
  | { phase: 'repo' }
  | { phase: 'tree' }
  | { phase: 'files'; done: number; total: number };

export interface CollectOptions {
  fetch?: typeof fetch;
  maxFiles?: number;
  maxFileBytes?: number;
  concurrency?: number;
  /** Tests are left out of the download unless asked for; the default preprocessing drops them anyway. */
  includeTests?: boolean;
  onProgress?: (p: CollectProgress) => void;
}

export interface CollectStats {
  treeEntries: number;
  sourceFiles: number;
  /** Tests, configs and side folders not downloaded. */
  skippedOther: number;
  fetched: number;
  failed: number;
  skippedLarge: number;
  cappedFiles: number;
  truncatedTree: boolean;
}

/** What collection returns: the files for language analysis and the download counts. */
export interface CollectedSources {
  input: BuildInput;
  stats: CollectStats;
}

interface TreeEntry {
  path: string;
  type: string;
  size?: number;
}

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** Downloads a repository's source files. Turning them into a RawGraph is src/lang's job (SYSTEM §3-2). */
export async function fetchSources(input: string, opts: CollectOptions = {}): Promise<CollectedSources> {
  const ref = parseRepoInput(input);
  if (!ref) throw new CollectError('bad-input', input);
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const maxFiles = opts.maxFiles ?? 1500;
  const maxBytes = opts.maxFileBytes ?? 400_000;
  const concurrency = opts.concurrency ?? 12;

  const get = async (url: string, accept = 'application/vnd.github+json'): Promise<Response> => {
    let res: Response;
    try {
      res = await f(url, { headers: { Accept: accept } });
    } catch (e) {
      throw new CollectError('network', String(e));
    }
    if (res.ok) return res;
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new CollectError('rate-limit');
    }
    if (res.status === 404 || res.status === 451) throw new CollectError('not-found', url);
    if (res.status === 409) throw new CollectError('empty', url);
    throw new CollectError('network', `${res.status} ${url}`);
  };

  opts.onProgress?.({ phase: 'repo' });
  const repoJson = (await (await get(`${API}/repos/${ref.owner}/${ref.repo}`)).json()) as {
    name: string;
    owner: { login: string };
    default_branch: string;
  };
  const branch = ref.ref ?? repoJson.default_branch;

  opts.onProgress?.({ phase: 'tree' });
  const treeJson = (await (
    await get(`${API}/repos/${ref.owner}/${ref.repo}/git/trees/${encodePath(branch)}?recursive=1`)
  ).json()) as { sha: string; tree: TreeEntry[]; truncated: boolean };

  const blobs = treeJson.tree.filter((e) => e.type === 'blob');
  // Download only what the default preprocessing keeps: no tests, configs or side folders
  // (benchmarks, examples), unless dropping the side folders would leave almost nothing.
  const fetchable = blobs.filter((e) => isFetchableSource(e.path));
  const sourcesAll = fetchable.filter((e) => !isConfigPath(e.path));
  if (sourcesAll.length === 0) throw new CollectError('no-source');
  const wanted = sourcesAll.filter((e) => opts.includeTests || !isTestPath(e.path));
  const dropAux = wanted.filter((e) => !isAuxPath(e.path)).length >= 10;
  const candidates = wanted.filter((e) => !dropAux || !isAuxPath(e.path));
  if (candidates.length === 0) throw new CollectError('no-source');
  const small = candidates.filter((e) => (e.size ?? 0) <= maxBytes);
  const depth = (p: string) => p.split('/').length;
  const chosen = [...small]
    .sort(
      (a, b) =>
        Number(isTestPath(a.path)) - Number(isTestPath(b.path)) || depth(a.path) - depth(b.path) || cmp(a.path, b.path),
    )
    .slice(0, maxFiles)
    .sort((a, b) => cmp(a.path, b.path));
  const packageFiles = blobs.filter(
    (e) => (e.path === 'package.json' || e.path.endsWith('/package.json')) && !e.path.split('/').includes('node_modules'),
  );

  const rawUrl = (path: string) => `${RAW}/${ref.owner}/${ref.repo}/${encodePath(branch)}/${encodePath(path)}`;
  const jobs = [...chosen.map((e) => ({ path: e.path, pkg: false })), ...packageFiles.map((e) => ({ path: e.path, pkg: true }))];
  const sources: SourceFile[] = [];
  const packageJsons: SourceFile[] = [];
  let done = 0;
  let failed = 0;
  let cursor = 0;
  const total = jobs.length;
  opts.onProgress?.({ phase: 'files', done, total });

  const worker = async () => {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      try {
        const res = await f(rawUrl(job.path));
        if (res.ok) {
          const content = await res.text();
          (job.pkg ? packageJsons : sources).push({ path: job.path, content });
        } else if (!job.pkg) failed++;
      } catch {
        if (!job.pkg) failed++;
      }
      done++;
      opts.onProgress?.({ phase: 'files', done, total });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  if (sources.length === 0) throw new CollectError('network', 'no source file could be downloaded');

  return {
    input: {
      meta: { owner: repoJson.owner.login, name: repoJson.name, ref: branch, treeSha: treeJson.sha },
      sources,
      packageJsons,
    },
    stats: {
      treeEntries: treeJson.tree.length,
      sourceFiles: candidates.length,
      skippedOther: fetchable.length - candidates.length,
      fetched: sources.length,
      failed,
      skippedLarge: candidates.length - small.length,
      cappedFiles: small.length - chosen.length,
      truncatedTree: Boolean(treeJson.truncated),
    },
  };
}
