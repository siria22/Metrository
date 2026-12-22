// M1 v3 against a fake GitHub (SYSTEM §4-1 v3, RISKS K1, K2, K6): the commit list page, token-path bodies by
// `git/blobs/{sha}`, the token-path concurrency, `retry-after`, and when a limit error carries a reset time.
// No test here talks to the real GitHub; the token is obviously fake.
import { describe, expect, it } from 'vitest';
import {
  COMMIT_PAGE_SIZE,
  CollectError,
  RETRY_AFTER_CAP_SECONDS,
  RETRY_LIMIT,
  TOKEN_CONCURRENCY,
  fetchCommitPage,
  fetchMoreSources,
  fetchSnapshotSources,
  fetchSources,
  type CommitPage,
} from '../src/source/github';
import { fetchRepository } from '../src/ui/collect';

const TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';
const API = 'https://api.github.com/repos/o/fixture';
const RAW = 'https://raw.githubusercontent.com/o/fixture/';
const RAW_TYPE = 'application/vnd.github.raw+json';
const REF = { owner: 'o', repo: 'fixture' };
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'fixture' }),
  'src/index.ts': `import { a } from './a';\nimport { b } from './b';\n`,
  'src/a.ts': `import { c } from './c';\nexport const a = c;\n`,
  'src/b.ts': `export const b = 2;\n`,
  'src/c.ts': `export const c = 3;\n`,
  // Same body as src/b.ts: the same blob sha, so the token path asks for it once.
  'src/copy/b.ts': `export const b = 2;\n`,
  'src/a.test.ts': `import { a } from './a';\n`,
};
for (let i = 0; i < 16; i++) FILES[`src/m${i}.ts`] = `import { c } from './c';\nexport const m${i} = c;\n`;

const SOURCES = Object.keys(FILES)
  .filter((p) => p.endsWith('.ts') && !p.endsWith('.test.ts'))
  .sort();

/** A fake blob sha per distinct body, so equal bodies share a sha as in git. */
function shaOf(body: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) h = Math.imul(h ^ body.charCodeAt(i), 0x01000193) >>> 0;
  return `blob${h.toString(16).padStart(8, '0')}`;
}

interface Call {
  url: string;
  headers: Record<string, string>;
}

interface CommitRow {
  sha: string;
  n: number;
}

interface FakeOptions {
  files?: Record<string, string>;
  /** The repository answers only requests carrying this token (404 otherwise), as GitHub does for private repositories. */
  privateToken?: string;
  /** Overrides the answer to a blob request. `nth` counts earlier requests for the same sha. Return null for the normal answer. */
  blob?: (sha: string, nth: number) => Response | 'offline' | null;
  /** Overrides the answer to a raw request. */
  raw?: (path: string) => Response | 'offline' | null;
  /** Overrides the answer to a commit list request. */
  commitsAnswer?: () => Response | null;
  /** Commits in the history, newest first. */
  commits?: number;
  /** Milliseconds each body answer takes, so concurrent requests overlap. */
  delay?: number;
}

function fakeGitHub(o: FakeOptions = {}) {
  const files = o.files ?? FILES;
  const bySha = new Map(Object.values(files).map((b) => [shaOf(b), b]));
  const calls: Call[] = [];
  const log: string[] = [];
  const asked = new Map<string, number>();
  let inFlight = 0;
  let maxInFlight = 0;
  let history: CommitRow[] = Array.from({ length: o.commits ?? 250 }, (_, k) => ({ sha: `c${(o.commits ?? 250) - k}`, n: (o.commits ?? 250) - k }));

  const commitJson = (c: CommitRow) => ({
    sha: c.sha,
    commit: {
      message: `Commit number ${c.n}\n\nLonger body.\n\nCo-Authored-By: Helper ${c.n} <helper${c.n}@example.com>`,
      author: { name: `Author ${c.n % 5}`, email: `author${c.n}@example.com`, date: `2026-11-${String(1 + (c.n % 28)).padStart(2, '0')}T10:00:00Z` },
      committer: { name: 'GitHub', email: 'noreply@github.com', date: '2026-12-01T00:00:00Z' },
    },
    author: { login: `user${c.n}`, email: `user${c.n}@example.com` },
    committer: { login: 'web-flow' },
    html_url: `https://github.com/o/fixture/commit/${c.sha}`,
  });

  const fn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url, headers });
    log.push(`req ${url}`);
    const respond = (status: number, body: string, h: Record<string, string> = {}) => new Response(body, { status, headers: h });
    const body = async (answer: Response | 'offline' | null, normal: () => Response) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((r) => setTimeout(r, o.delay ?? 0));
        if (answer === 'offline') throw new TypeError('Failed to fetch');
        return answer ?? normal();
      } finally {
        inFlight--;
      }
    };
    if (url.startsWith(RAW)) {
      if (headers.authorization) throw new TypeError('Failed to fetch (CORS preflight 403)');
      const path = decodeURIComponent(url.slice(RAW.length).split('/').slice(1).join('/'));
      return body(o.raw?.(path) ?? null, () => (path in files ? respond(200, files[path]) : respond(404, '404: Not Found')));
    }
    if (o.privateToken && headers.authorization !== `Bearer ${o.privateToken}`) return respond(404, '{"message":"Not Found"}');
    const u = new URL(url);
    const path = u.pathname.slice('/repos/o/fixture'.length);
    if (path === '') return respond(200, JSON.stringify({ name: 'fixture', owner: { login: 'o' }, default_branch: 'main', private: Boolean(o.privateToken) }));
    if (path === '/git/trees/main' || path.startsWith('/git/trees/')) {
      const tree = Object.keys(files).map((p) => ({ path: p, type: 'blob', size: files[p].length, sha: shaOf(files[p]) }));
      return respond(200, JSON.stringify({ sha: 'tree1', tree, truncated: false }));
    }
    if (path.startsWith('/git/blobs/')) {
      const sha = decodeURIComponent(path.slice('/git/blobs/'.length));
      const nth = asked.get(sha) ?? 0;
      asked.set(sha, nth + 1);
      return body(o.blob?.(sha, nth) ?? null, () =>
        headers.accept === RAW_TYPE && bySha.has(sha) ? respond(200, bySha.get(sha)!) : respond(404, '{"message":"Not Found"}'),
      );
    }
    if (path === '/commits') {
      const over = o.commitsAnswer?.();
      if (over) return over;
      const q = u.searchParams;
      const per = Number(q.get('per_page') ?? 30);
      const page = Number(q.get('page') ?? 1);
      const from = q.has('sha') ? history.findIndex((c) => c.sha === q.get('sha')) : 0;
      if (from < 0) return respond(404, '{"message":"No commit found for SHA"}');
      const list = history.slice(from);
      const items = list.slice((page - 1) * per, page * per);
      const last = Math.max(1, Math.ceil(list.length / per));
      const link = (p: number) => {
        const next = new URL(url);
        next.searchParams.set('page', String(p));
        return `<${next.href}>`;
      };
      const rels: string[] = [];
      if (page < last) rels.push(`${link(page + 1)}; rel="next"`, `${link(last)}; rel="last"`);
      if (page > 1) rels.push(`${link(1)}; rel="first"`, `${link(page - 1)}; rel="prev"`);
      return respond(200, JSON.stringify(items.map(commitJson)), rels.length ? { link: rels.join(', ') } : {});
    }
    return respond(404, '{"message":"Not Found"}');
  };
  return {
    fn: fn as unknown as typeof fetch,
    calls,
    log,
    maxInFlight: () => maxInFlight,
    /** A new commit lands on the default branch. */
    push: () => {
      const n = history[0].n + 1;
      history = [{ sha: `c${n}`, n }, ...history];
    },
  };
}

const blobCalls = (calls: Call[]) => calls.filter((c) => c.url.includes('/git/blobs/'));
const isRaw = (c: Call) => c.url.startsWith('https://raw.githubusercontent.com');
const noSleep = async () => {};

async function codeOf(p: Promise<unknown>): Promise<CollectError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(CollectError);
    return e as CollectError;
  }
  throw new Error('expected a CollectError');
}

describe('M1 commit list page (SYSTEM §4-1 v3, RISKS K1, R24)', () => {
  it('the first page is one call of `commits?per_page=100` and pins the top sha', async () => {
    const gh = fakeGitHub();
    const page = await fetchCommitPage(REF, { fetch: gh.fn });
    expect(gh.calls.map((c) => c.url)).toEqual([`${API}/commits?per_page=100`]);
    expect(COMMIT_PAGE_SIZE).toBe(100);
    expect(page.items).toHaveLength(100);
    expect(page.page).toBe(1);
    expect(page.pinned).toBe('c250');
    expect(page.more).toBe(true);
    expect(page.items[0]).toEqual({ sha: 'c250', message: 'Commit number 250', author: 'Author 0', date: '2026-11-27T10:00:00Z' });
  });

  it('each item holds sha, message (first line), author name and author date only, and no e-mail anywhere', async () => {
    const gh = fakeGitHub();
    const page = await fetchCommitPage(REF, { fetch: gh.fn });
    for (const item of page.items) {
      expect(Object.keys(item).sort()).toEqual(['author', 'date', 'message', 'sha']);
      expect(item.message).not.toContain('\n');
    }
    expect(JSON.stringify(page)).not.toMatch(EMAIL);
  });

  it('「더 보기」 asks `sha=<pinned>&page=n` once per page, so a commit pushed in between neither repeats nor skips', async () => {
    const gh = fakeGitHub();
    const first = await fetchCommitPage(REF, { fetch: gh.fn });
    gh.push();
    gh.push();
    const second = await fetchCommitPage(REF, { fetch: gh.fn, after: first });
    const third = await fetchCommitPage(REF, { fetch: gh.fn, after: second });
    expect(gh.calls.map((c) => c.url)).toEqual([
      `${API}/commits?per_page=100`,
      `${API}/commits?sha=c250&per_page=100&page=2`,
      `${API}/commits?sha=c250&per_page=100&page=3`,
    ]);
    expect([second.pinned, third.pinned]).toEqual(['c250', 'c250']);
    expect([second.page, third.page]).toEqual([2, 3]);
    const all = [...first.items, ...second.items, ...third.items].map((c) => c.sha);
    expect(all).toEqual(Array.from({ length: 250 }, (_, k) => `c${250 - k}`));
    expect(third.items).toHaveLength(50);
    expect([second.more, third.more]).toEqual([true, false]);
  });

  it('a history that fits one page has no 「더 보기」', async () => {
    const gh = fakeGitHub({ commits: 37 });
    const page = await fetchCommitPage(REF, { fetch: gh.fn });
    expect(page.items).toHaveLength(37);
    expect(page.more).toBe(false);
  });

  it('with a token the list goes out with the Authorization header and the token is in no address', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const first = await fetchCommitPage(REF, { fetch: gh.fn, token: TOKEN });
    await fetchCommitPage(REF, { fetch: gh.fn, token: TOKEN, after: first });
    expect(gh.calls).toHaveLength(2);
    expect(gh.calls.every((c) => c.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(gh.calls.filter((c) => c.url.includes(TOKEN) || c.url.includes(TOKEN.slice(11)))).toHaveLength(0);
  });

  it('a branch named in the address lists that branch; failures map to the collection codes', async () => {
    const gh = fakeGitHub();
    await fetchCommitPage({ ...REF, ref: 'c200' }, { fetch: gh.fn });
    expect(gh.calls[0].url).toBe(`${API}/commits?sha=c200&per_page=100`);
    const empty = fakeGitHub({ commitsAnswer: () => new Response('{"message":"Git Repository is empty."}', { status: 409 }) });
    expect((await codeOf(fetchCommitPage(REF, { fetch: empty.fn }))).code).toBe('empty');
    const none = fakeGitHub({ commitsAnswer: () => new Response('[]', { status: 200 }) });
    expect((await codeOf(fetchCommitPage(REF, { fetch: none.fn }))).code).toBe('empty');
    const limited = fakeGitHub({
      commitsAnswer: () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798761600' } }),
    });
    const err = await codeOf(fetchCommitPage(REF, { fetch: limited.fn }));
    expect([err.code, err.resetAt]).toEqual(['rate-limit', 1798761600 * 1000]);
  });
});

describe('M1 token-path bodies by git/blobs (SYSTEM §4-1 v3, RISKS K2)', () => {
  it('every body request is `git/blobs/{sha}` with the raw media type; no contents API, no raw address', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    const bodies = gh.calls.filter((c) => !c.url.endsWith('/repos/o/fixture') && !c.url.includes('/git/trees/'));
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.every((c) => c.url.startsWith(`${API}/git/blobs/`))).toBe(true);
    expect(bodies.every((c) => c.headers.accept === RAW_TYPE && c.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(gh.calls.filter((c) => c.url.includes('/contents/'))).toHaveLength(0);
    expect(gh.calls.filter(isRaw)).toHaveLength(0);
    expect(res.input.sources.map((s) => s.path)).toEqual(SOURCES);
    expect(res.input.sources.every((s) => s.content === FILES[s.path])).toBe(true);
    expect(res.input.packageJsons).toEqual([{ path: 'package.json', content: FILES['package.json'] }]);
    expect(res.stats.failed).toBe(0);
  });

  it('asks for the same sha once: two paths with one body make one request and both get the text', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN });
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    const urls = blobCalls(gh.calls).map((c) => c.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toHaveLength(new Set([...SOURCES, 'package.json'].map((p) => shaOf(FILES[p]))).size);
    expect(urls).toHaveLength(SOURCES.length); // SOURCES.length + 1 paths, one shared body
    const text = new Map(res.input.sources.map((s) => [s.path, s.content]));
    expect(text.get('src/copy/b.ts')).toBe(FILES['src/b.ts']);
  });

  it('keeps at most TOKEN_CONCURRENCY (4) token-path requests in flight', async () => {
    const gh = fakeGitHub({ privateToken: TOKEN, delay: 3 });
    await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    expect(TOKEN_CONCURRENCY).toBe(4);
    expect(gh.maxInFlight()).toBe(TOKEN_CONCURRENCY);
    const snap = fakeGitHub({ privateToken: TOKEN, delay: 3 });
    await fetchSnapshotSources(REF, 'c9', new Map(), { fetch: snap.fn, token: TOKEN });
    expect(snap.maxInFlight()).toBeLessThanOrEqual(TOKEN_CONCURRENCY);
    expect(blobCalls(snap.calls).length).toBeGreaterThan(0);
  });

  it('the raw path keeps its own concurrency and its addresses', async () => {
    const gh = fakeGitHub({ delay: 3 });
    await fetchSources('o/fixture', { fetch: gh.fn });
    expect(gh.maxInFlight()).toBeGreaterThan(TOKEN_CONCURRENCY);
    expect(blobCalls(gh.calls)).toHaveLength(0);
    expect(gh.calls.filter(isRaw)).toHaveLength(SOURCES.length + 1);
  });

  it('an additional collection asks only for new shas; a new path whose body is already held costs nothing', async () => {
    const files: Record<string, string> = { ...FILES, 'src/z.test.ts': FILES['src/b.ts'] };
    const gh = fakeGitHub({ privateToken: TOKEN, files });
    const first = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    const mark = gh.calls.length;
    const more = await fetchMoreSources(first, { fetch: gh.fn, token: TOKEN, includeTests: true });
    expect(gh.calls.slice(mark).map((c) => c.url)).toEqual([`${API}/git/blobs/${shaOf(files['src/a.test.ts'])}`]);
    expect(more.input.sources.find((s) => s.path === 'src/z.test.ts')?.content).toBe(FILES['src/b.ts']);
    expect(more.stats.failed).toBe(0);
  });
});

describe('M1 retry-after on the token path (SYSTEM §4-1 v3, RISKS K2)', () => {
  const secondary = (seconds: string) =>
    new Response('{"message":"You have exceeded a secondary rate limit."}', {
      status: 403,
      headers: { 'retry-after': seconds, 'x-ratelimit-remaining': '4321', 'x-ratelimit-reset': '1798761600' },
    });

  it('waits retry-after seconds before any new request, then carries on with nothing lost', async () => {
    const target = shaOf(FILES['src/m3.ts']);
    const gh = fakeGitHub({ privateToken: TOKEN, delay: 1, blob: (sha, nth) => (sha === target && nth === 0 ? secondary('7') : null) });
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
      gh.log.push(`sleep ${ms}`);
      await new Promise((r) => setTimeout(r, 5));
      gh.log.push('wake');
    };
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN, sleep });
    expect(waits).toEqual([7000]);
    const from = gh.log.indexOf('sleep 7000');
    const to = gh.log.indexOf('wake');
    expect(gh.log.slice(from, to).filter((l) => l.startsWith('req '))).toEqual([]);
    expect(blobCalls(gh.calls).filter((c) => c.url.endsWith(target))).toHaveLength(2);
    expect(res.stats.failed).toBe(0);
    expect(res.input.sources.map((s) => s.path)).toEqual(SOURCES);
  });

  it('a 429 with retry-after is waited out the same way', async () => {
    const target = shaOf(FILES['src/a.ts']);
    const gh = fakeGitHub({
      privateToken: TOKEN,
      blob: (sha, nth) => (sha === target && nth === 0 ? new Response('{}', { status: 429, headers: { 'retry-after': '2' } }) : null),
    });
    const waits: number[] = [];
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN, sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([2000]);
    expect(res.stats.failed).toBe(0);
  });

  it(`gives up after ${RETRY_LIMIT} retries of one body, or at once when retry-after is over ${RETRY_AFTER_CAP_SECONDS} s, with no reset time`, async () => {
    const target = shaOf(FILES['src/c.ts']);
    const always = fakeGitHub({ privateToken: TOKEN, blob: (sha) => (sha === target ? secondary('1') : null) });
    const waits: number[] = [];
    const err = await codeOf(fetchSources('o/fixture', { fetch: always.fn, token: TOKEN, sleep: async (ms) => void waits.push(ms) }));
    expect([err.code, err.resetAt]).toEqual(['rate-limit', null]);
    expect(waits).toEqual(Array(RETRY_LIMIT).fill(1000));
    expect(blobCalls(always.calls).filter((c) => c.url.endsWith(target))).toHaveLength(RETRY_LIMIT + 1);

    const long = fakeGitHub({ privateToken: TOKEN, blob: (sha) => (sha === target ? secondary(String(RETRY_AFTER_CAP_SECONDS + 1)) : null) });
    const none: number[] = [];
    const err2 = await codeOf(fetchSources('o/fixture', { fetch: long.fn, token: TOKEN, sleep: async (ms) => void none.push(ms) }));
    expect([err2.code, err2.resetAt]).toEqual(['rate-limit', null]);
    expect(none).toEqual([]);
  });

  it('a body that hits the primary limit stops the collection with the reset time', async () => {
    const gh = fakeGitHub({
      privateToken: TOKEN,
      blob: (_sha, nth) =>
        nth === 0 ? new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798761600' } }) : null,
    });
    const err = await codeOf(fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN, sleep: noSleep }));
    expect([err.code, err.resetAt]).toEqual(['rate-limit', 1798761600 * 1000]);
    expect(`${err.message}`).not.toContain(TOKEN.slice(11));
  });
});

describe('M1 reset time only from the primary limit (SYSTEM §4-1 v3, RISKS K6)', () => {
  const answer = (status: number, headers: Record<string, string>) => fakeGitHub({ commitsAnswer: () => new Response('{}', { status, headers }) });
  const reset = { 'x-ratelimit-reset': '1798761600' };

  it('403 or 429 with remaining 0 and no retry-after carries x-ratelimit-reset', async () => {
    for (const status of [403, 429]) {
      const err = await codeOf(fetchCommitPage(REF, { fetch: answer(status, { ...reset, 'x-ratelimit-remaining': '0' }).fn }));
      expect([err.code, err.resetAt]).toEqual(['rate-limit', 1798761600 * 1000]);
    }
  });

  it('a secondary limit (retry-after, or remaining above 0) is rate-limit with resetAt null', async () => {
    const cases: Record<string, string>[] = [
      { ...reset, 'x-ratelimit-remaining': '4999', 'retry-after': '60' },
      { ...reset, 'x-ratelimit-remaining': '0', 'retry-after': '60' },
      { ...reset, 'x-ratelimit-remaining': '57' },
      { 'retry-after': '30' },
      {},
    ];
    for (const status of [403, 429]) {
      for (const headers of cases) {
        const err = await codeOf(fetchCommitPage(REF, { fetch: answer(status, headers).fn }));
        expect([status, err.code, err.resetAt]).toEqual([status, 'rate-limit', null]);
      }
    }
  });

  it('with a token, a 403 that has quota left and no retry-after stays bad-token on the first calls (v2 RC13)', async () => {
    const gh = fakeGitHub({ commitsAnswer: () => new Response('{}', { status: 403, headers: { ...reset, 'x-ratelimit-remaining': '4999' } }) });
    expect((await codeOf(fetchCommitPage(REF, { fetch: gh.fn, token: TOKEN }))).code).toBe('bad-token');
  });
});

describe('M1 files that could not be fetched (R21, AC4-2 part)', () => {
  const failThree = new Set(['src/a.ts', 'src/m4.ts', 'src/m9.ts']);

  it('raw failures are counted, not thrown: 3 failed files give stats.failed 3 through the screen seam', async () => {
    const gh = fakeGitHub({ raw: (p) => (failThree.has(p) ? 'offline' : null) });
    const res = await fetchRepository('o/fixture', { fetch: gh.fn });
    expect(res.stats.failed).toBe(3);
    expect(res.stats.fetched).toBe(SOURCES.length - 3);
    expect(res.raw.files.map((f) => f.id)).not.toContain('src/a.ts');
  });

  it('token-path body failures other than a limit are counted the same way', async () => {
    const shas = new Set([...failThree].map((p) => shaOf(FILES[p])));
    const gh = fakeGitHub({
      privateToken: TOKEN,
      blob: (sha) => (!shas.has(sha) ? null : sha === shaOf(FILES['src/a.ts']) ? 'offline' : new Response('{}', { status: 404 })),
    });
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    expect(res.stats.failed).toBe(3);
  });

  it('one shared body that fails counts every path that needed it', async () => {
    const shared = shaOf(FILES['src/b.ts']);
    const gh = fakeGitHub({ privateToken: TOKEN, blob: (sha) => (sha === shared ? new Response('{}', { status: 404 }) : null) });
    const res = await fetchSources('o/fixture', { fetch: gh.fn, token: TOKEN });
    expect(res.stats.failed).toBe(2);
  });
});

// Type check only: the page shape SYSTEM §1 names.
const _shape: CommitPage = { items: [{ sha: 'x', message: 'm', author: 'a', date: 'd' }], pinned: 'x', page: 1, more: false };
void _shape;
