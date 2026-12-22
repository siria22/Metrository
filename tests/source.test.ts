// M1 collection against a fake GitHub (SYSTEM §2 M1, §4-1). No test here talks to the real GitHub.
import { describe, expect, it } from 'vitest';
import {
  CollectError,
  createLastCommitReader,
  fetchLastCommit,
  fetchMoreSources,
  fetchSources,
  type CollectedSources,
} from '../src/source/github';
import { fetchMoreRepository, fetchRepository } from '../src/ui/collect';

/** Obviously fake; never a real credential. */
const TOKEN = 'github_pat_FAKE_TEST_TOKEN_0000000000_not_real';
const API = 'https://api.github.com/repos/o/fixture';
const RAW = 'https://raw.githubusercontent.com/o/fixture/main/';
const RAW_TYPE = 'application/vnd.github.raw+json';

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'fixture' }),
  'src/index.ts': `import { a } from './a';\nimport { b } from './b';\n`,
  'src/a.ts': `import { c } from './c';\nexport const a = c;\n`,
  'src/b.ts': `export const b = 2;\n`,
  'src/c.ts': `export const c = 3;\n`,
  'src/a.test.ts': `import { a } from './a';\n`,
  'vite.config.ts': `export default {};\n`,
  'examples/demo.ts': `import { a } from '../src/a';\n`,
};
// Ten more product files, so the side folder is dropped by default (the rule keeps it when fewer than 10 would remain).
for (let i = 0; i < 10; i++) FILES[`src/m${i}.ts`] = `import { c } from './c';\nexport const m${i} = c;\n`;

const SOURCE_PATHS = Object.keys(FILES).filter((p) => p.endsWith('.ts'));
const DEFAULT_PATHS = SOURCE_PATHS.filter((p) => !/a\.test|vite\.config|examples/.test(p)).sort();

interface Call {
  url: string;
  headers: Record<string, string>;
}

interface FakeOptions {
  /** The repository answers only requests carrying this token; anything else gets 404, as GitHub does for private repositories. */
  privateToken?: string;
  /** Every request gets this status. */
  status?: number;
  headers?: Record<string, string>;
  /** Every request throws, as fetch does when the network is down. */
  offline?: boolean;
  commits?: unknown;
  files?: Record<string, string>;
}

function fakeGitHub(o: FakeOptions = {}) {
  const files = o.files ?? FILES;
  const calls: Call[] = [];
  const fn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url, headers });
    if (o.offline) throw new TypeError('Failed to fetch');
    const respond = (status: number, body: string, h: Record<string, string> = {}) => new Response(body, { status, headers: h });
    if (o.status) return respond(o.status, '{}', o.headers);
    if (url.startsWith(RAW)) {
      // raw.githubusercontent.com refuses the Authorization preflight (RISKS E1): the browser's fetch throws.
      if (headers.authorization) throw new TypeError('Failed to fetch (CORS preflight 403)');
      if (o.privateToken) return respond(404, '404: Not Found');
      const path = decodeURIComponent(url.slice(RAW.length));
      return path in files ? respond(200, files[path]) : respond(404, '404: Not Found');
    }
    if (o.privateToken && headers.authorization !== `Bearer ${o.privateToken}`) return respond(404, '{"message":"Not Found"}');
    if (url === API) {
      return respond(200, JSON.stringify({ name: 'fixture', owner: { login: 'o' }, default_branch: 'main', private: Boolean(o.privateToken) }));
    }
    if (url === `${API}/git/trees/main?recursive=1`) {
      const tree = Object.keys(files).map((path) => ({ path, type: 'blob', size: files[path].length, sha: `sha-${path}` }));
      tree.push({ path: 'src', type: 'tree', size: 0, sha: 'tree-src' });
      tree.push({ path: 'README.md', type: 'blob', size: 10, sha: 'sha-readme' });
      return respond(200, JSON.stringify({ sha: 'tree1', tree, truncated: false }));
    }
    if (url.startsWith(`${API}/git/blobs/`)) {
      // The tree names each blob `sha-<path>` (v3 token path, SYSTEM §4-1 v3).
      const path = decodeURIComponent(url.slice(`${API}/git/blobs/`.length)).replace(/^sha-/, '');
      if (headers.accept === RAW_TYPE && path in files) return respond(200, files[path]);
      return respond(404, '{"message":"Not Found"}');
    }
    if (url === `${API}/commits?per_page=1`) {
      const body = o.commits ?? [{ sha: 'c1', commit: { committer: { date: '2026-12-20T09:30:00Z' } } }];
      return respond(200, JSON.stringify(body));
    }
    return respond(404, '{"message":"Not Found"}');
  };
  return { fn: fn as unknown as typeof fetch, calls };
}

const isRaw = (c: Call) => c.url.startsWith('https://raw.githubusercontent.com');
const isApi = (c: Call) => c.url.startsWith('https://api.github.com');

/** Every string reachable from a value, Map entries included. */
function strings(value: unknown, out: string[] = [], seen = new Set<unknown>()): string[] {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value);
    const items = value instanceof Map ? [...value.keys(), ...value.values()] : Object.values(value);
    for (const item of items) strings(item, out, seen);
  }
  return out;
}

async function codeOf(p: Promise<unknown>): Promise<CollectError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(CollectError);
    return e as CollectError;
  }
  throw new Error('expected a CollectError');
}

describe('M1 token path (AC1-2 part, RISKS K2)', () => {
  it('with a token, tree and bodies all come from api.github.com and raw gets 0 requests', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    expect(gh.calls.filter(isRaw)).toHaveLength(0);
    expect(gh.calls.every(isApi)).toBe(true);
    expect(gh.calls.every((c) => c.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    const bodies = gh.calls.filter((c) => c.url.includes('/git/blobs/'));
    expect(bodies).toHaveLength(DEFAULT_PATHS.length + 1); // sources and package.json
    expect(bodies.every((c) => c.headers.accept === RAW_TYPE)).toBe(true);
    expect(res.input.sources.map((s) => s.path)).toEqual(DEFAULT_PATHS);
    expect(res.input.sources.every((s) => s.content === FILES[s.path])).toBe(true);
    expect(res.input.packageJsons).toEqual([{ path: 'package.json', content: FILES['package.json'] }]);
    expect(res.stats.failed).toBe(0);
  });

  it('puts the token in no request address', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    await fetchMoreSources(res, { fetch: gh.fn, token: TOKEN, includeTests: true, includeConfig: true, includeAux: true });
    await fetchLastCommit({ owner: 'o', repo: 'fixture' }, { fetch: gh.fn, token: TOKEN });
    expect(gh.calls.length).toBeGreaterThan(DEFAULT_PATHS.length);
    const fragments = [TOKEN, encodeURIComponent(TOKEN), TOKEN.slice(11)];
    expect(gh.calls.filter((c) => fragments.some((t) => c.url.includes(t)))).toHaveLength(0);
  });

  it('keeps the token nowhere in what collection returns', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const first = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    const more = await fetchMoreSources(first, { fetch: gh.fn, token: TOKEN, includeTests: true });
    const repo = await fetchRepository('o/fixture', { fetch: gh.fn, token: TOKEN });
    for (const value of [first, more, repo]) expect(strings(value).filter((s) => s.includes(TOKEN.slice(11)))).toHaveLength(0);
  });

  it('reads RepoMeta from the repository info response', async () => {
    const priv = fakeGitHub({ privateToken: TOKEN });
    expect((await fetchSources('o/fixture', { fetch: priv.fn, token: TOKEN })).repo).toEqual({ defaultBranch: 'main', isPrivate: true });
    const pub = fakeGitHub();
    const res = await fetchRepository('o/fixture', { fetch: pub.fn });
    expect(res.repo).toEqual({ defaultBranch: 'main', isPrivate: false });
  });

  it('without a token: bodies from raw, no Authorization header, 2 API calls', async () => {
    for (const token of [undefined, '', '   ']) {
      const gh = fakeGitHub();
      const res = await fetchSources('o/fixture', { fetch: gh.fn, token });
      expect(gh.calls.filter(isApi)).toHaveLength(2);
      expect(gh.calls.filter(isRaw)).toHaveLength(DEFAULT_PATHS.length + 1);
      expect(gh.calls.filter((c) => 'authorization' in c.headers)).toHaveLength(0);
      expect(res.input.sources.map((s) => s.path)).toEqual(DEFAULT_PATHS);
    }
  });
});

describe('M1 error codes (AC1-1 part, SYSTEM §4-1)', () => {
  it('a private repository opened without a token is not-found-or-private', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    expect((await codeOf(fetchSources('o/fixture', { fetch: gh.fn }))).code).toBe('not-found-or-private');
    expect((await codeOf(fetchRepository('o/missing', { fetch: fakeGitHub().fn }))).code).toBe('not-found-or-private');
  });

  it('maps every failure to one of the seven codes', async () => {
    const cases: [string, () => Promise<unknown>][] = [
      ['bad-input', () => fetchSources('not a repo', { fetch: fakeGitHub().fn })],
      ['not-found-or-private', () => fetchSources('o/fixture', { fetch: fakeGitHub({ status: 404 }).fn })],
      ['bad-token', () => fetchSources('o/fixture', { fetch: fakeGitHub({ status: 401 }).fn, token: 'github_pat_FAKE_wrong' })],
      [
        'bad-token',
        () =>
          fetchSources('o/fixture', {
            fetch: fakeGitHub({ status: 403, headers: { 'x-ratelimit-remaining': '4999' } }).fn,
            token: 'github_pat_FAKE_no_access',
          }),
      ],
      ['rate-limit', () => fetchSources('o/fixture', { fetch: fakeGitHub({ status: 429 }).fn })],
      ['rate-limit', () => fetchSources('o/fixture', { fetch: fakeGitHub({ status: 403 }).fn })],
      ['empty', () => fetchSources('o/fixture', { fetch: fakeGitHub({ status: 409 }).fn })],
      ['no-source', () => fetchSources('o/fixture', { fetch: fakeGitHub({ files: { 'main.go': 'package main', 'README.md': '#' } }).fn })],
      ['network', () => fetchSources('o/fixture', { fetch: fakeGitHub({ offline: true }).fn })],
      ['network', () => fetchSources('o/fixture', { fetch: fakeGitHub({ status: 500 }).fn })],
    ];
    const got = [];
    for (const [, run] of cases) got.push((await codeOf(run())).code);
    expect(got).toEqual(cases.map(([code]) => code));
    expect(new Set(got).size).toBe(7);
  });

  it('a rate-limit error carries the reset time', async () => {
    const gh = fakeGitHub({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1767225600' } });
    const err = await codeOf(fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN }));
    expect(err.code).toBe('rate-limit');
    expect(err.resetAt).toBe(1767225600 * 1000);
  });

  it('a token that cannot be a header value is bad-token before any request', async () => {
    const gh = fakeGitHub();
    expect((await codeOf(fetchSources('o/fixture', { fetch: gh.fn, token: '토큰값' }))).code).toBe('bad-token');
    expect(gh.calls).toHaveLength(0);
  });

  it('error messages never hold the token', async () => {
    for (const status of [401, 403, 404, 409, 429, 500]) {
      const err = await codeOf(fetchSources('o/fixture', { fetch: fakeGitHub({ status }).fn, token: TOKEN }));
      expect(`${err.message} ${err.detail}`).not.toContain(TOKEN.slice(11));
    }
  });
});

describe('M1 last commit date (SYSTEM §4-1, OPEN D25, RISKS K1)', () => {
  const ref = { owner: 'o', repo: 'fixture' };
  const commitCalls = (calls: Call[]) => calls.filter((c) => c.url.includes('/commits'));

  it('first open makes 1 call, the second open 0', async () => {
    const gh = fakeGitHub();
    const read = createLastCommitReader({ fetch: gh.fn });
    expect(await read(ref)).toEqual({ date: '2026-12-20T09:30:00Z' });
    expect(commitCalls(gh.calls).map((c) => c.url)).toEqual(['https://api.github.com/repos/o/fixture/commits?per_page=1']);
    expect(await read(ref)).toEqual({ date: '2026-12-20T09:30:00Z' });
    expect(await read({ owner: 'O', repo: 'Fixture' })).toEqual({ date: '2026-12-20T09:30:00Z' });
    expect(commitCalls(gh.calls)).toHaveLength(1);
    await read({ owner: 'o', repo: 'other' });
    expect(commitCalls(gh.calls)).toHaveLength(2);
  });

  it('403, 429 and network errors give null without an error, and are not asked again', async () => {
    const failing: FakeOptions[] = [
      { status: 403, headers: { 'x-ratelimit-remaining': '0' } },
      { status: 429 },
      { offline: true },
      { commits: [] },
      { commits: { message: 'Git Repository is empty.' } },
    ];
    for (const o of failing) {
      const gh = fakeGitHub(o);
      const read = createLastCommitReader({ fetch: gh.fn });
      await expect(read(ref)).resolves.toBeNull();
      await expect(read(ref)).resolves.toBeNull();
      expect(commitCalls(gh.calls)).toHaveLength(1);
    }
  });

  it('an answer got without a token is asked again once a token is given', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const read = createLastCommitReader({ fetch: gh.fn });
    expect(await read(ref)).toBeNull();
    expect(await read(ref, TOKEN)).toEqual({ date: '2026-12-20T09:30:00Z' });
    expect(await read(ref, TOKEN)).toEqual({ date: '2026-12-20T09:30:00Z' });
    expect(commitCalls(gh.calls)).toHaveLength(2);
  });

  it('sends the token in the header only', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    expect(await fetchLastCommit(ref, { fetch: gh.fn, token: TOKEN })).toEqual({ date: '2026-12-20T09:30:00Z' });
    expect(gh.calls).toHaveLength(1);
    expect(gh.calls[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(gh.calls[0].url).not.toContain(TOKEN.slice(11));
  });
});

describe('M1 additional collection (AC2-3 part, R9, RISKS K10)', () => {
  const after = (calls: Call[], from: number) => calls.slice(from).map((c) => decodeURIComponent(c.url));

  it('turning tests on downloads only the test files', async () => {
    const gh = fakeGitHub();
    const first = await fetchSources('o/fixture', { fetch: gh.fn });
    const mark = gh.calls.length;
    const more = await fetchMoreSources(first, { fetch: gh.fn, includeTests: true });
    expect(after(gh.calls, mark)).toEqual([`${RAW}src/a.test.ts`]);
    expect(more.input.sources.map((s) => s.path)).toEqual([...DEFAULT_PATHS, 'src/a.test.ts'].sort());
  });

  it('turning default excludes off downloads only the config and side-folder files, and the analysed file count grows', async () => {
    const gh = fakeGitHub();
    const first = await fetchRepository('o/fixture', { fetch: gh.fn });
    const mark = gh.calls.length;
    const more = await fetchMoreRepository(first, { fetch: gh.fn, includeConfig: true, includeAux: true });
    expect(after(gh.calls, mark).sort()).toEqual([`${RAW}examples/demo.ts`, `${RAW}vite.config.ts`]);
    expect(more.raw.files.map((f) => f.id)).toEqual(expect.arrayContaining(['examples/demo.ts', 'vite.config.ts']));
    expect(more.raw.files.length).toBeGreaterThan(first.raw.files.length);
    expect(more.stats.fetched).toBe(first.stats.fetched + 2);
    expect(more.raw.edges.some((e) => e.source === 'examples/demo.ts' && e.target === 'src/a.ts')).toBe(true);
  });

  it('turning toggles back off downloads nothing and leaves the earlier result as it was', async () => {
    const gh = fakeGitHub();
    const first = await fetchSources('o/fixture', { fetch: gh.fn });
    const size = first.contents.size;
    const all = await fetchMoreSources(first, { fetch: gh.fn, includeTests: true, includeConfig: true, includeAux: true });
    const mark = gh.calls.length;
    const back = await fetchMoreSources(all, { fetch: gh.fn });
    expect(gh.calls.length).toBe(mark);
    expect(back.input.sources).toEqual(first.input.sources);
    expect(first.contents.size).toBe(size);
  });

  it('with a token the additional collection stays on api.github.com', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const first: CollectedSources = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    const mark = gh.calls.length;
    await fetchMoreSources(first, { fetch: gh.fn, token: TOKEN, includeTests: true });
    const added = gh.calls.slice(mark);
    expect(added.map((c) => decodeURIComponent(c.url))).toEqual([`${API}/git/blobs/sha-src/a.test.ts`]);
    expect(added.every((c) => c.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
  });
});
