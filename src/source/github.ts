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
    /**
     * For `rate-limit`: when the primary limit resets (epoch ms, from api.github.com `x-ratelimit-reset`). Null for a
     * secondary limit (`retry-after`, or quota left) and whenever GitHub did not say (SYSTEM §4-1 v3, RISKS K6).
     */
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
  /** Bodies in flight at once. Defaults: 4 with a token (api.github.com, RISKS K2), 12 without (raw addresses). */
  concurrency?: number;
  /** How the token path waits out `retry-after`. Tests pass a fake; the default is a timer. */
  sleep?: (ms: number) => Promise<void>;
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
  /**
   * Chosen source files whose body could not be downloaded, left out of the graph (R21 「파일 n개를 받지 못해 빼고
   * 그렸어요」). Raw failures and token-path failures other than a limit both count here; a limit throws instead.
   */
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
/** Media type that makes `git/blobs/{sha}` return the file itself instead of base64 JSON. */
const RAW_TYPE = 'application/vnd.github.raw+json';

/** Token-path bodies in flight at once: about 4, to stay under GitHub's secondary limits (SYSTEM §4-1 v3, RISKS K2). */
export const TOKEN_CONCURRENCY = 4;
/** Raw-address bodies in flight at once (unchanged from v2). */
const RAW_CONCURRENCY = 12;
/** Retries of one token-path body after a `retry-after` answer, before the collection stops with `rate-limit`. */
export const RETRY_LIMIT = 2;
/** Longest `retry-after` the token path waits out; a longer one stops the collection with `rate-limit` at once. */
export const RETRY_AFTER_CAP_SECONDS = 60;
/** Commits per page of the commit list (GitHub's maximum, R24). */
export const COMMIT_PAGE_SIZE = 100;

const timer = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

/**
 * The reset time a limit answer may carry: only for the primary limit, that is `x-ratelimit-remaining: 0` and no
 * `retry-after`. A secondary limit comes with `retry-after` or with quota left, and its `x-ratelimit-reset` belongs
 * to the primary limit, so showing it would name the wrong time (SYSTEM §4-1 v3, RISKS K6).
 */
function limitResetAt(res: Response): number | null {
  if (res.headers.has('retry-after') || res.headers.get('x-ratelimit-remaining') !== '0') return null;
  const v = Number(res.headers.get('x-ratelimit-reset'));
  return Number.isFinite(v) && v > 0 ? v * 1000 : null;
}

function rateLimit(res: Response, url: string): CollectError {
  return new CollectError('rate-limit', url, limitResetAt(res));
}

/** Maps a failed GitHub response to a collection error (SYSTEM §3-1, §4-1). */
function failure(res: Response, url: string, token: string | undefined): CollectError {
  const s = res.status;
  if (s === 401) return new CollectError('bad-token', url);
  if (s === 429) return rateLimit(res, url);
  if (s === 403) {
    const limited = res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after');
    // With a token and quota left, 403 means the token may not open this repository
    // (an organization can refuse fine-grained tokens, RISKS K2).
    if (!limited && token) return new CollectError('bad-token', url);
    // Without a token a 403 stays rate-limit even with neither header: GitHub's secondary rate limit can answer
    // that way ("otherwise, wait for at least one minute"), and SYSTEM §3-1 maps 403 to rate-limit.
    return rateLimit(res, url);
  }
  if (s === 404 || s === 451) return new CollectError('not-found-or-private', url);
  if (s === 409) return new CollectError('empty', url);
  return new CollectError('network', `${s} ${url}`);
}

/** One API call with the JSON media type; a failed answer becomes a collection error. */
async function getOk(f: typeof fetch, url: string, token: string | undefined): Promise<Response> {
  let res: Response;
  try {
    res = await f(url, apiInit(JSON_TYPE, token));
  } catch (e) {
    throw new CollectError('network', String(e));
  }
  if (!res.ok) throw failure(res, url, token);
  return res;
}

async function getJson<T>(f: typeof fetch, url: string, token: string | undefined): Promise<T> {
  return (await (await getOk(f, url, token)).json()) as T;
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
  /** Blob sha from the tree: the token path asks `git/blobs/{sha}` by it. */
  sha?: string;
}

/** One body request and the files it answers: one path on the raw path, every path sharing the sha on the token path. */
interface BodyAsk {
  url: string;
  init?: RequestInit;
  jobs: Job[];
}

/** `retry-after` in seconds (GitHub sends seconds; an HTTP date is read too), null when absent or unreadable. */
function retryAfterSeconds(res: Response): number | null {
  const v = res.headers.get('retry-after');
  if (v === null) return null;
  const s = Number(v);
  if (v.trim() !== '' && Number.isFinite(s) && s >= 0) return s;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, (at - Date.now()) / 1000) : null;
}

/**
 * Downloads file bodies (SYSTEM §4-1 v3, RISKS K2, K6).
 * - Without a token: raw.githubusercontent.com per path, 12 at a time, as in v2.
 * - With a token: `git/blobs/{sha}` once per distinct sha, about 4 at a time. A 403 or 429 with `retry-after`
 *   pauses every request for that long and asks again (up to RETRY_LIMIT times, RETRY_AFTER_CAP_SECONDS at most);
 *   any other 403 or 429 stops the download with `rate-limit`. The tree call already used the same token, so a 403
 *   here is a limit, not a refused token.
 * Other failures (network, 404, a path with no sha) are counted as failed files by the caller, not thrown.
 */
async function download(
  jobs: Job[],
  tree: SourceTree,
  f: typeof fetch,
  token: string | undefined,
  opts: CollectOptions,
): Promise<{ sources: Map<string, string>; packages: SourceFile[] }> {
  const { owner, repo } = tree.ref;
  const asks: BodyAsk[] = [];
  if (token) {
    const bySha = new Map<string, Job[]>();
    for (const job of jobs) {
      if (!job.sha) continue;
      const same = bySha.get(job.sha);
      if (same) same.push(job);
      else bySha.set(job.sha, [job]);
    }
    for (const [sha, same] of bySha) {
      asks.push({ url: `${repoUrl(tree.ref)}/git/blobs/${encodeURIComponent(sha)}`, init: apiInit(RAW_TYPE, token), jobs: same });
    }
  } else {
    for (const job of jobs) asks.push({ url: `${RAW}/${owner}/${repo}/${encodePath(tree.branch)}/${encodePath(job.path)}`, jobs: [job] });
  }
  const concurrency = opts.concurrency ?? (token ? TOKEN_CONCURRENCY : RAW_CONCURRENCY);
  const sleep = opts.sleep ?? timer;
  const sources = new Map<string, string>();
  const packages: SourceFile[] = [];
  const total = jobs.length;
  // Paths with no sha get no token-path request; they are done (and failed) from the start.
  let done = total - asks.reduce((n, a) => n + a.jobs.length, 0);
  let cursor = 0;
  let gate: Promise<unknown> | null = null;
  let stop: CollectError | null = null;
  opts.onProgress?.({ phase: 'files', done, total });

  /** Holds every request back for `ms`, on top of any pause already running. */
  const pause = (ms: number) => {
    const mine: Promise<unknown> = Promise.all([gate, sleep(ms)]).then(() => {
      if (gate === mine) gate = null;
    });
    gate = mine;
  };

  const fetchBody = async (ask: BodyAsk): Promise<string | undefined> => {
    for (let retries = 0; ; retries++) {
      if (gate) await gate;
      if (stop) return undefined;
      try {
        const res = ask.init ? await f(ask.url, ask.init) : await f(ask.url);
        if (res.ok) return await res.text();
        if (token && (res.status === 403 || res.status === 429)) {
          const wait = retryAfterSeconds(res);
          if (wait !== null && wait <= RETRY_AFTER_CAP_SECONDS && retries < RETRY_LIMIT) {
            pause(wait * 1000);
            continue;
          }
          stop ??= rateLimit(res, ask.url);
        }
      } catch {
        // counted as failed by assemble()
      }
      return undefined;
    }
  };

  const worker = async () => {
    while (cursor < asks.length && !stop) {
      const ask = asks[cursor++];
      const content = await fetchBody(ask);
      if (content !== undefined) {
        for (const job of ask.jobs) {
          if (job.pkg) packages.push({ path: job.path, content });
          else sources.set(job.path, content);
        }
      }
      done += ask.jobs.length;
      opts.onProgress?.({ phase: 'files', done, total });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, asks.length) }, worker));
  if (stop) throw stop;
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
  const jobs = [
    ...sel.chosen.map((e) => ({ path: e.path, pkg: false, sha: e.sha })),
    ...packageFiles.map((e) => ({ path: e.path, pkg: true, sha: e.sha })),
  ];
  const got = await download(jobs, tree, f, token, opts);
  return assemble(meta, repo, tree, got.packages, sel, got.sources);
}

/**
 * Additional collection after a scope toggle (tests, configs, side folders): picks again from the kept tree and
 * downloads only the paths not downloaded before (SYSTEM §4-1, R9). Turning a toggle off downloads nothing.
 * With a token a new path whose blob sha is already held is filled from it without a request (RISKS K2).
 * The token, when there is one, comes in again with the options; collection does not keep it.
 */
export async function fetchMoreSources(prev: CollectedSources, opts: CollectOptions = {}): Promise<CollectedSources> {
  const token = cleanToken(opts.token);
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const sel = selectSources(prev.tree.blobs, opts);
  const contents = new Map(prev.contents);
  const held = new Map<string, string>();
  if (token) {
    for (const b of prev.tree.blobs) {
      const text = b.sha ? prev.contents.get(b.path) : undefined;
      if (b.sha && text !== undefined) held.set(b.sha, text);
    }
  }
  const jobs: Job[] = [];
  for (const e of sel.chosen) {
    if (contents.has(e.path)) continue;
    const text = e.sha ? held.get(e.sha) : undefined;
    if (text !== undefined) contents.set(e.path, text);
    else jobs.push({ path: e.path, pkg: false, sha: e.sha });
  }
  const got = await download(jobs, prev.tree, f, token, opts);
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

/**
 * One row of the commit list (SYSTEM §1 CommitItem, R24): the first line of the message, the author's name and the
 * author date. The response also carries e-mail addresses (author, committer, trailers in the message body); none of
 * them is kept (RISKS K1).
 */
export interface CommitItem {
  sha: string;
  message: string;
  author: string;
  date: string;
}

/**
 * One page of the commit list (SYSTEM §1 CommitPage). `pinned` is the top sha of the first page; every later page is
 * asked from it, so a commit pushed in between neither repeats nor skips a row (RISKS K1). `more` means 「더 보기」.
 */
export interface CommitPage {
  items: CommitItem[];
  pinned: string;
  page: number;
  more: boolean;
}

export interface CommitPageOptions extends HistoryOptions {
  /** The page shown last: 「더 보기」 asks the next page from its pinned sha. Without it, the first page. */
  after?: CommitPage;
}

/**
 * One page of up to 100 commits with one call (SYSTEM §4-1 v3). The first page is `commits?per_page=100`, the
 * default branch unless the address named a branch; 「더 보기」 is `commits?sha=<pinned>&per_page=100&page=<n>`.
 * An empty history is `empty`. Limit answers follow the same reset rule as every other call.
 */
export async function fetchCommitPage(ref: RepoRef, opts: CommitPageOptions = {}): Promise<CommitPage> {
  const { f, token } = historyContext(opts);
  const prev = opts.after;
  const page = prev ? prev.page + 1 : 1;
  const sha = prev ? prev.pinned : ref.ref;
  const q = `${sha ? `sha=${encodeURIComponent(sha)}&` : ''}per_page=${COMMIT_PAGE_SIZE}${page > 1 ? `&page=${page}` : ''}`;
  const url = `${repoUrl(ref)}/commits?${q}`;
  const res = await getOk(f, url, token);
  const list = (await res.json()) as {
    sha?: unknown;
    commit?: { message?: unknown; author?: { name?: unknown; date?: unknown } | null };
  }[];
  const items: CommitItem[] = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (typeof c.sha !== 'string' || c.sha === '') continue;
    const message = typeof c.commit?.message === 'string' ? c.commit.message.split(/\r?\n/, 1)[0].trim() : '';
    const name = c.commit?.author?.name;
    const date = c.commit?.author?.date;
    items.push({ sha: c.sha, message, author: typeof name === 'string' ? name : '', date: typeof date === 'string' ? date : '' });
  }
  if (!prev && items.length === 0) throw new CollectError('empty', url);
  // GitHub omits Link when everything fits one page, and names rel="next" while pages remain.
  const link = res.headers.get('link');
  const more = link !== null ? /rel="next"/.test(link) : items.length === COMMIT_PAGE_SIZE;
  return { items, pinned: prev ? prev.pinned : items[0].sha, page, more };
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
 * cache does not hold yet (raw address at the commit without a token, `git/blobs/{sha}` with one). The file choice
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
    missing.map((w) => ({ path: w.blob.path, pkg: w.pkg, sha: w.blob.sha })),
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
