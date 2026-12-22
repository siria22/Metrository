import { isAuxPath, isConfigPath, isFetchableSource, isTestPath } from '../ir/paths';
import type { BuildInput, LastCommit, RepoMeta, RepositoryMetadata, SourceFile } from '../ir/types';
import { cmp } from '../ir/util';

export type { LastCommit, RepoMeta } from '../ir/types';

/** Collection error codes (SYSTEM §4-1). GitHub answers 404 for a private repository opened without a token, so the two cannot be told apart. */
export type CollectErrorCode =
  | 'bad-input'
  | 'not-found-or-private'
  | 'bad-token'
  | 'rate-limit'
  | 'empty'
  | 'no-source'
  | 'network';

export class CollectError extends Error {
  constructor(
    public code: CollectErrorCode,
    public detail = '',
    /** For `rate-limit`: when the limit resets (epoch ms, from `x-ratelimit-reset`), null when GitHub did not say. */
    public resetAt: number | null = null,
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
  /**
   * Token for a private repository. It lives only in this call: it goes into the Authorization header of
   * api.github.com requests and nowhere else. With a token every request goes to api.github.com, none to
   * raw.githubusercontent.com, which refuses the Authorization preflight (RISKS K2, E1).
   */
  token?: string;
  maxFiles?: number;
  maxFileBytes?: number;
  concurrency?: number;
  /** Tests are left out of the download unless asked for; the default preprocessing drops them anyway. */
  includeTests?: boolean;
  /** Tool configuration files (vite.config.ts and the like), left out by default (R9). */
  includeConfig?: boolean;
  /** Side folders (benchmarks, examples, docs). By default they are left out unless that would leave almost nothing (R9). */
  includeAux?: boolean;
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

/** One file of the tree. */
export interface TreeBlob {
  path: string;
  sha?: string;
  size?: number;
}

/** The tree of the first collection, kept in memory so a scope toggle downloads only the new paths (SYSTEM §4-1, RISKS K10). */
export interface SourceTree {
  ref: RepoRef;
  branch: string;
  treeSha: string;
  truncated: boolean;
  /** Number of tree entries, folders included. */
  entryCount: number;
  blobs: TreeBlob[];
}

/** What collection returns: the files for language analysis, the download counts, and what a later collection reuses. */
export interface CollectedSources {
  input: BuildInput;
  stats: CollectStats;
  repo: RepoMeta;
  tree: SourceTree;
  /** Downloaded source text by path, in memory only. */
  contents: ReadonlyMap<string, string>;
}

interface TreeEntry {
  path: string;
  type: string;
  sha?: string;
  size?: number;
}

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const JSON_TYPE = 'application/vnd.github+json';
/** contents API media type that returns the file itself instead of base64 JSON. */
const RAW_TYPE = 'application/vnd.github.raw+json';

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function repoUrl(ref: RepoRef): string {
  return `${API}/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
}

/** An empty token means a public repository. A header value must be visible ASCII, so anything else cannot be a token. */
function cleanToken(token: string | undefined): string | undefined {
  const t = token?.trim();
  if (!t) return undefined;
  if (!/^[\x21-\x7e]+$/.test(t)) throw new CollectError('bad-token');
  return t;
}

function apiInit(accept: string, token: string | undefined): RequestInit {
  const headers: Record<string, string> = { Accept: accept };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { headers };
}

function resetAt(res: Response): number | null {
  const v = Number(res.headers.get('x-ratelimit-reset'));
  return Number.isFinite(v) && v > 0 ? v * 1000 : null;
}

/** Maps a failed GitHub response to a collection error (SYSTEM §3-1, §4-1). */
function failure(res: Response, url: string, token: string | undefined): CollectError {
  const s = res.status;
  if (s === 401) return new CollectError('bad-token', url);
  if (s === 429) return new CollectError('rate-limit', url, resetAt(res));
  if (s === 403) {
    const limited = res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after');
    // With a token and quota left, 403 means the token may not open this repository
    // (an organization can refuse fine-grained tokens, RISKS K2).
    if (!limited && token) return new CollectError('bad-token', url);
    // Without a token a 403 stays rate-limit even with neither header: GitHub's secondary rate limit can answer
    // that way ("otherwise, wait for at least one minute"), and SYSTEM §3-1 maps 403 to rate-limit.
    return new CollectError('rate-limit', url, resetAt(res));
  }
  if (s === 404 || s === 451) return new CollectError('not-found-or-private', url);
  if (s === 409) return new CollectError('empty', url);
  return new CollectError('network', `${s} ${url}`);
}

async function getJson<T>(f: typeof fetch, url: string, token: string | undefined): Promise<T> {
  let res: Response;
  try {
    res = await f(url, apiInit(JSON_TYPE, token));
  } catch (e) {
    throw new CollectError('network', String(e));
  }
  if (!res.ok) throw failure(res, url, token);
  return (await res.json()) as T;
}

interface Selection {
  fetchable: number;
  candidates: TreeBlob[];
  small: TreeBlob[];
  chosen: TreeBlob[];
}

/**
 * Picks the files to download: what the default preprocessing keeps (no tests, configs or side folders,
 * unless dropping the side folders would leave almost nothing), plus what the scope toggles turn on.
 */
function selectSources(blobs: TreeBlob[], opts: CollectOptions): Selection {
  const maxFiles = opts.maxFiles ?? 1500;
  const maxBytes = opts.maxFileBytes ?? 400_000;
  const fetchable = blobs.filter((e) => isFetchableSource(e.path));
  const sourcesAll = fetchable.filter((e) => !isConfigPath(e.path));
  if (sourcesAll.length === 0) throw new CollectError('no-source');
  const scoped = opts.includeConfig ? fetchable : sourcesAll;
  const wanted = scoped.filter((e) => opts.includeTests || !isTestPath(e.path));
  const dropAux = !opts.includeAux && wanted.filter((e) => !isAuxPath(e.path) && !isConfigPath(e.path)).length >= 10;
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
  return { fetchable: fetchable.length, candidates, small, chosen };
}

interface Job {
  path: string;
  pkg: boolean;
}

/** Downloads file bodies: raw.githubusercontent.com without a token, the contents API with one. Failed files are counted, not thrown. */
async function download(
  jobs: Job[],
  tree: SourceTree,
  f: typeof fetch,
  token: string | undefined,
  opts: CollectOptions,
): Promise<{ sources: Map<string, string>; packages: SourceFile[] }> {
  const { owner, repo } = tree.ref;
  const fileUrl = (path: string) =>
    token
      ? `${repoUrl(tree.ref)}/contents/${encodePath(path)}?ref=${encodeURIComponent(tree.branch)}`
      : `${RAW}/${owner}/${repo}/${encodePath(tree.branch)}/${encodePath(path)}`;
  const concurrency = opts.concurrency ?? 12;
  const sources = new Map<string, string>();
  const packages: SourceFile[] = [];
  let done = 0;
  let cursor = 0;
  const total = jobs.length;
  opts.onProgress?.({ phase: 'files', done, total });

  const worker = async () => {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      try {
        const res = token ? await f(fileUrl(job.path), apiInit(RAW_TYPE, token)) : await f(fileUrl(job.path));
        if (res.ok) {
          const content = await res.text();
          if (job.pkg) packages.push({ path: job.path, content });
          else sources.set(job.path, content);
        }
      } catch {
        // counted as failed by assemble()
      }
      done++;
      opts.onProgress?.({ phase: 'files', done, total });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  packages.sort((a, b) => cmp(a.path, b.path));
  return { sources, packages };
}

function assemble(
  meta: RepositoryMetadata,
  repo: RepoMeta,
  tree: SourceTree,
  packageJsons: SourceFile[],
  sel: Selection,
  contents: Map<string, string>,
): CollectedSources {
  const sources: SourceFile[] = [];
  for (const e of sel.chosen) {
    const content = contents.get(e.path);
    if (content !== undefined) sources.push({ path: e.path, content });
  }
  if (sources.length === 0) throw new CollectError('network', 'no source file could be downloaded');
  return {
    input: { meta, sources, packageJsons },
    stats: {
      treeEntries: tree.entryCount,
      sourceFiles: sel.candidates.length,
      skippedOther: sel.fetchable - sel.candidates.length,
      fetched: sources.length,
      failed: sel.chosen.length - sources.length,
      skippedLarge: sel.candidates.length - sel.small.length,
      cappedFiles: sel.small.length - sel.chosen.length,
      truncatedTree: tree.truncated,
    },
    repo,
    tree,
    contents,
  };
}

/**
 * Downloads a repository's source files: repository info and tree from the API (2 calls), then the bodies.
 * Turning them into a RawGraph is src/lang's job (SYSTEM §3-2).
 */
export async function fetchSources(input: string, opts: CollectOptions = {}): Promise<CollectedSources> {
  const ref = parseRepoInput(input);
  if (!ref) throw new CollectError('bad-input', input);
  const token = cleanToken(opts.token);
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);

  opts.onProgress?.({ phase: 'repo' });
  const repoJson = await getJson<{ name: string; owner: { login: string }; default_branch: string; private?: boolean }>(
    f,
    repoUrl(ref),
    token,
  );
  const branch = ref.ref ?? repoJson.default_branch;

  opts.onProgress?.({ phase: 'tree' });
  const treeJson = await getJson<{ sha: string; tree: TreeEntry[]; truncated: boolean }>(
    f,
    `${repoUrl(ref)}/git/trees/${encodePath(branch)}?recursive=1`,
    token,
  );

  const tree: SourceTree = {
    ref,
    branch,
    treeSha: treeJson.sha,
    truncated: Boolean(treeJson.truncated),
    entryCount: treeJson.tree.length,
    blobs: treeJson.tree.filter((e) => e.type === 'blob').map(({ path, sha, size }) => ({ path, sha, size })),
  };
  const repo: RepoMeta = { defaultBranch: repoJson.default_branch, isPrivate: repoJson.private === true };
  const meta: RepositoryMetadata = { owner: repoJson.owner.login, name: repoJson.name, ref: branch, treeSha: treeJson.sha };

  const sel = selectSources(tree.blobs, opts);
  const packageFiles = tree.blobs.filter(
    (e) => /(^|\/)(package\.json|Cargo\.toml)$/.test(e.path) && !e.path.split('/').includes('node_modules'),
  );
  const jobs = [...sel.chosen.map((e) => ({ path: e.path, pkg: false })), ...packageFiles.map((e) => ({ path: e.path, pkg: true }))];
  const got = await download(jobs, tree, f, token, opts);
  return assemble(meta, repo, tree, got.packages, sel, got.sources);
}

/**
 * Additional collection after a scope toggle (tests, configs, side folders): picks again from the kept tree and
 * downloads only the paths not downloaded before (SYSTEM §4-1, R9). Turning a toggle off downloads nothing.
 * The token, when there is one, comes in again with the options; collection does not keep it.
 */
export async function fetchMoreSources(prev: CollectedSources, opts: CollectOptions = {}): Promise<CollectedSources> {
  const token = cleanToken(opts.token);
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const sel = selectSources(prev.tree.blobs, opts);
  const jobs = sel.chosen.filter((e) => !prev.contents.has(e.path)).map((e) => ({ path: e.path, pkg: false }));
  const got = await download(jobs, prev.tree, f, token, opts);
  const contents = new Map(prev.contents);
  for (const [path, text] of got.sources) contents.set(path, text);
  return assemble(prev.input.meta, prev.repo, prev.tree, prev.input.packageJsons, sel, contents);
}

/**
 * Reads the date of the last commit on the default branch with one call (`commit.committer.date`).
 * Any failure (403, 429, network, an empty repository) gives null instead of an error: the poster is then drawn
 * without the date line (SYSTEM §4-1, RISKS K1, OPEN D25).
 */
export async function fetchLastCommit(
  ref: RepoRef,
  opts: { token?: string; fetch?: typeof fetch } = {},
): Promise<LastCommit> {
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  try {
    const token = cleanToken(opts.token);
    const res = await f(`${repoUrl(ref)}/commits?per_page=1`, apiInit(JSON_TYPE, token));
    if (!res.ok) return null;
    const body = (await res.json()) as { commit?: { committer?: { date?: unknown } } }[];
    const date = Array.isArray(body) ? body[0]?.commit?.committer?.date : undefined;
    return typeof date === 'string' && date !== '' ? { date } : null;
  } catch {
    return null;
  }
}

/**
 * The screen calls the returned function each time the download dialog opens. The last-commit call goes out
 * once per repository; later opens, failures included, reuse the first answer. A private repository answers
 * 404 without a token, so an answer got without a token is not reused once a token is given (the key holds
 * whether there was a token, never the token).
 */
export function createLastCommitReader(opts: { fetch?: typeof fetch } = {}): (ref: RepoRef, token?: string) => Promise<LastCommit> {
  const seen = new Map<string, Promise<LastCommit>>();
  return (ref, token) => {
    const key = `${ref.owner}/${ref.repo}`.toLowerCase() + (token?.trim() ? ' with-token' : '');
    let answer = seen.get(key);
    if (!answer) {
      answer = fetchLastCommit(ref, { token, fetch: opts.fetch });
      seen.set(key, answer);
    }
    return answer;
  };
}

// ---- Growth history (SYSTEM §4-1 시점용, §4-7): tags, releases, commits at a date, and the files of one commit. ----

/**
 * File bodies by git blob sha, shared by every snapshot of one growth series, in memory only (SYSTEM §1 BlobCache).
 * A file that did not change between two snapshots keeps its blob sha, so it is downloaded once (RISKS K1).
 */
export type BlobCache = Map<string, string>;

/** One GitHub release: its tag and publication date. */
export interface ReleaseInfo {
  tag: string;
  date: string | null;
  draft: boolean;
}

/** One tag and the commit it points at. */
export interface TagInfo {
  name: string;
  commit: string;
}

export interface CommitInfo {
  sha: string;
  date: string;
}

export type HistoryOptions = Pick<CollectOptions, 'fetch' | 'token'>;

function historyContext(opts: HistoryOptions): { f: typeof fetch; token: string | undefined } {
  return { f: opts.fetch ?? globalThis.fetch.bind(globalThis), token: cleanToken(opts.token) };
}

/** The newest 100 releases (one call). Releases carry the date that orders the snapshots (RISKS K1). */
export async function fetchReleases(ref: RepoRef, opts: HistoryOptions = {}): Promise<ReleaseInfo[]> {
  const { f, token } = historyContext(opts);
  const list = await getJson<{ tag_name?: unknown; published_at?: unknown; created_at?: unknown; draft?: unknown }[]>(
    f,
    `${repoUrl(ref)}/releases?per_page=100`,
    token,
  );
  const out: ReleaseInfo[] = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (typeof r.tag_name !== 'string' || r.tag_name === '') continue;
    const date = typeof r.published_at === 'string' ? r.published_at : typeof r.created_at === 'string' ? r.created_at : null;
    out.push({ tag: r.tag_name, date, draft: r.draft === true });
  }
  return out;
}

/** The first 100 tags (one call). Tags carry the commit; they have no date. */
export async function fetchTags(ref: RepoRef, opts: HistoryOptions = {}): Promise<TagInfo[]> {
  const { f, token } = historyContext(opts);
  const list = await getJson<{ name?: unknown; commit?: { sha?: unknown } }[]>(f, `${repoUrl(ref)}/tags?per_page=100`, token);
  const out: TagInfo[] = [];
  for (const t of Array.isArray(list) ? list : []) {
    if (typeof t.name === 'string' && t.name !== '' && typeof t.commit?.sha === 'string') out.push({ name: t.name, commit: t.commit.sha });
  }
  return out;
}

/** Default branch and creation date of the repository (one call); the monthly snapshots start at the creation month. */
export async function fetchRepoInfo(ref: RepoRef, opts: HistoryOptions = {}): Promise<{ defaultBranch: string; createdAt: string | null }> {
  const { f, token } = historyContext(opts);
  const r = await getJson<{ default_branch: string; created_at?: unknown }>(f, repoUrl(ref), token);
  return { defaultBranch: r.default_branch, createdAt: typeof r.created_at === 'string' ? r.created_at : null };
}

/**
 * The newest commit of `branch`, or the newest one before `until` (ISO time, exclusive), with one call.
 * Null when the branch has no commit there.
 */
export async function fetchCommitAt(ref: RepoRef, branch: string, until: string | undefined, opts: HistoryOptions = {}): Promise<CommitInfo | null> {
  const { f, token } = historyContext(opts);
  const q = `sha=${encodeURIComponent(branch)}${until ? `&until=${encodeURIComponent(until)}` : ''}&per_page=1`;
  const list = await getJson<{ sha?: unknown; commit?: { committer?: { date?: unknown } } }[]>(f, `${repoUrl(ref)}/commits?${q}`, token);
  const c = Array.isArray(list) ? list[0] : undefined;
  const date = c?.commit?.committer?.date;
  return c && typeof c.sha === 'string' && typeof date === 'string' ? { sha: c.sha, date } : null;
}

/** Puts the bodies the main collection already downloaded into the cache, so the snapshot that matches it downloads nothing. */
export function seedBlobCache(cache: BlobCache, collected: CollectedSources): void {
  for (const b of collected.tree.blobs) {
    const text = b.sha ? collected.contents.get(b.path) : undefined;
    if (b.sha && text !== undefined && !cache.has(b.sha)) cache.set(b.sha, text);
  }
  const pkgSha = new Map(collected.tree.blobs.map((b) => [b.path, b.sha]));
  for (const p of collected.input.packageJsons) {
    const sha = pkgSha.get(p.path);
    if (sha && !cache.has(sha)) cache.set(sha, p.content);
  }
}

/** What one snapshot's collection returns. `reused` counts bodies the cache already held. */
export interface SnapshotSources {
  input: BuildInput;
  tree: SourceTree;
  fetched: number;
  reused: number;
  failed: number;
}

/**
 * The files of one commit for a growth snapshot: its tree (one call), then only the bodies whose blob sha the
 * cache does not hold yet, by commit sha (raw address without a token, contents API with one). The file choice
 * is the same as the first collection's, so the toggles mean the same thing at every snapshot.
 */
export async function fetchSnapshotSources(
  ref: RepoRef,
  commit: string,
  cache: BlobCache,
  opts: CollectOptions = {},
): Promise<SnapshotSources> {
  const token = cleanToken(opts.token);
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const treeJson = await getJson<{ sha: string; tree: TreeEntry[]; truncated: boolean }>(
    f,
    `${repoUrl(ref)}/git/trees/${encodeURIComponent(commit)}?recursive=1`,
    token,
  );
  const tree: SourceTree = {
    ref,
    branch: commit,
    treeSha: treeJson.sha,
    truncated: Boolean(treeJson.truncated),
    entryCount: treeJson.tree.length,
    blobs: treeJson.tree.filter((e) => e.type === 'blob').map(({ path, sha, size }) => ({ path, sha, size })),
  };
  const sel = selectSources(tree.blobs, opts);
  // Every source file over the size cap: nothing to draw at this commit, which is not a network failure.
  if (sel.chosen.length === 0) throw new CollectError('no-source', `${commit}: every source file is over the size cap`);
  const packageFiles = tree.blobs.filter(
    (e) => /(^|\/)(package\.json|Cargo\.toml)$/.test(e.path) && !e.path.split('/').includes('node_modules'),
  );
  const wanted = [...sel.chosen.map((e) => ({ blob: e, pkg: false })), ...packageFiles.map((e) => ({ blob: e, pkg: true }))];
  const missing = wanted.filter((w) => !(w.blob.sha && cache.has(w.blob.sha)));
  const got = await download(
    missing.map((w) => ({ path: w.blob.path, pkg: w.pkg })),
    tree,
    f,
    token,
    { ...opts, onProgress: undefined },
  );
  const byPath = new Map<string, string>(got.sources);
  for (const p of got.packages) byPath.set(p.path, p.content);
  for (const w of missing) {
    const text = byPath.get(w.blob.path);
    if (text !== undefined && w.blob.sha) cache.set(w.blob.sha, text);
  }
  const textOf = (b: TreeBlob) => (b.sha ? cache.get(b.sha) : undefined) ?? byPath.get(b.path);
  const sources: SourceFile[] = [];
  for (const e of sel.chosen) {
    const content = textOf(e);
    if (content !== undefined) sources.push({ path: e.path, content });
  }
  if (sources.length === 0) throw new CollectError('network', 'no source file could be downloaded');
  const packageJsons: SourceFile[] = [];
  for (const e of packageFiles) {
    const content = textOf(e);
    if (content !== undefined) packageJsons.push({ path: e.path, content });
  }
  packageJsons.sort((a, b) => cmp(a.path, b.path));
  const fetched = got.sources.size + got.packages.length;
  return {
    input: { meta: { owner: ref.owner, name: ref.repo, ref: commit, treeSha: treeJson.sha }, sources, packageJsons },
    tree,
    fetched,
    reused: wanted.length - missing.length,
    failed: missing.length - fetched,
  };
}
