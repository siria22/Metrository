// Growth fixture (PRD §4 AC5-2 공통 조건, OPEN FB3, RISKS K12): a made-up TypeScript library with five
// releases, served by a fake GitHub. Nothing here talks to the real GitHub and no real repository is behind it.
// Deterministic: the history, every file body and every sha are the same on every run.
//
// History: v0.1.0 (26 files) -> v0.2.0 (43) -> v0.3.0 (70) -> v0.4.0 (92) -> v1.0.0 (110). Folders appear over
// time (http in v0.2.0, middleware and plugins in v0.3.0, devtools in v0.4.0); a file keeps its imports once its
// targets exist and changes its body now and then, so many blobs repeat between releases and some do not.
//
// Commit list (S30, PRD R24): each commit has a message, an author name and e-mail and an author date. With the
// `history` option filler commits spread over the five months bring the list to that many rows, so the newest 100 rows
// cover several releases and 「더 보기」 has more to show.

export const GROWTH_OWNER = 'growth-owner';
export const GROWTH_NAME = 'growth-fixture';
export const GROWTH_REPO = `${GROWTH_OWNER}/${GROWTH_NAME}`;
export const GROWTH_API = `https://api.github.com/repos/${GROWTH_OWNER}/${GROWTH_NAME}`;
export const GROWTH_RAW = `https://raw.githubusercontent.com/${GROWTH_OWNER}/${GROWTH_NAME}/`;

export interface GrowthVersion {
  tag: string;
  /** Commit date (the last commit of its month). */
  date: string;
  /** Release publication date, a little after the commit. */
  published: string;
  commit: string;
  /** Path -> body. `package.json` included. */
  files: Record<string, string>;
}

/** 32-bit FNV-1a, for made-up but stable shas. */
function fnv(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A 40-hex fake sha of `text`. */
export function fakeSha(text: string): string {
  let out = '';
  for (let k = 0; out.length < 40; k++) out += fnv(`${k}:${text}`, 0x811c9dc5 ^ (k * 0x9e3779b1)).toString(16).padStart(8, '0');
  return out.slice(0, 40);
}

/** Seeded generator (LCG) keyed by a string, so a file's choices do not depend on the other files. */
function chooser(key: string): () => number {
  let s = fnv(key) || 1;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) / 16777216;
  };
}

const TAGS = ['v0.1.0', 'v0.2.0', 'v0.3.0', 'v0.4.0', 'v1.0.0'];
const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];

/** Folder, files per release, and layer: a file imports only from its own folder and lower layers. */
const PLAN: { dir: string; counts: number[]; layer: number; names: string[] }[] = [
  { dir: 'src/errors', counts: [3, 3, 4, 4, 5], layer: 0, names: ['base', 'http-error', 'timeout', 'abort', 'validation'] },
  {
    dir: 'src/utils',
    counts: [6, 8, 10, 11, 12],
    layer: 0,
    names: ['merge', 'clone', 'is', 'url', 'encode', 'decode', 'time', 'retry-delay', 'once', 'debounce', 'path', 'queue'],
  },
  {
    dir: 'src/core',
    counts: [8, 10, 12, 14, 16],
    layer: 1,
    names: ['app', 'context', 'compose', 'request', 'response', 'headers', 'cookie', 'body', 'stream', 'state', 'config', 'lifecycle', 'events', 'cache', 'scheduler', 'signals'],
  },
  {
    dir: 'src/http',
    counts: [0, 6, 9, 11, 12],
    layer: 2,
    names: ['client', 'fetcher', 'retry', 'hooks', 'timeout', 'redirect', 'agent', 'pool', 'proxy', 'upload', 'download', 'progress'],
  },
  {
    dir: 'src/router',
    counts: [5, 7, 9, 10, 12],
    layer: 2,
    names: ['router', 'route', 'matcher', 'params', 'trie', 'group', 'mount', 'methods', 'static', 'wildcard', 'regexp', 'linear'],
  },
  {
    dir: 'src/middleware',
    counts: [0, 0, 8, 12, 14],
    layer: 3,
    names: ['cors', 'logger', 'etag', 'compress', 'auth', 'csrf', 'secure', 'timing', 'cache-control', 'jwt', 'session', 'limit', 'body-limit', 'request-id'],
  },
  {
    dir: 'src/plugins',
    counts: [0, 0, 6, 10, 14],
    layer: 3,
    names: ['registry', 'loader', 'json', 'form', 'graphql', 'websocket', 'sse', 'metrics', 'tracing', 'openapi', 'zod', 'i18n', 'cron', 'mailer'],
  },
  {
    dir: 'src/adapters',
    counts: [0, 4, 6, 8, 10],
    layer: 3,
    names: ['node', 'bun', 'deno', 'workers', 'lambda', 'vercel', 'netlify', 'fastly', 'azure', 'gcp'],
  },
  { dir: 'src/cli', counts: [4, 5, 6, 7, 8], layer: 4, names: ['main', 'args', 'init', 'serve', 'build', 'doctor', 'upgrade', 'help'] },
  { dir: 'src/devtools', counts: [0, 0, 0, 5, 7], layer: 4, names: ['panel', 'inspector', 'timeline', 'profiler', 'snapshot', 'diff', 'overlay'] },
];

interface FileSpec {
  path: string;
  /** Release index where the file first appears. */
  born: number;
  /** Paths it imports in its final form, in order. */
  imports: string[];
  /** Body lines (loc grows with the version a little). */
  lines: number;
  /** Release indexes where the body changes. */
  edits: number[];
}

function relative(from: string, to: string): string {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let k = 0;
  while (k < a.length && k < b.length - 1 && a[k] === b[k]) k++;
  const up = a.length - k;
  const rest = b.slice(k).join('/').replace(/\.ts$/, '');
  return `${up === 0 ? './' : '../'.repeat(up)}${rest}`;
}

function buildSpecs(): FileSpec[] {
  const specs: FileSpec[] = [];
  const byDir = new Map<string, FileSpec[]>();
  for (const mod of PLAN) {
    const list: FileSpec[] = [];
    const total = mod.counts[mod.counts.length - 1];
    for (let i = 0; i < total; i++) {
      const born = mod.counts.findIndex((c) => c > i);
      const path = `${mod.dir}/${mod.names[i]}.ts`;
      const r = chooser(path);
      const imports: string[] = [];
      // Inside the folder: the folder's first file (a hub) and one or two older siblings.
      if (i > 0) imports.push(list[0].path);
      for (let k = 0; k < 2 && i > 1; k++) {
        const j = 1 + Math.floor(r() * (i - 1));
        if (!imports.includes(list[j].path)) imports.push(list[j].path);
      }
      // Lower layers: one to three files, the older ones more often.
      const lower = PLAN.filter((m) => m.layer < mod.layer);
      const picks = lower.length ? 1 + Math.floor(r() * Math.min(3, lower.length)) : 0;
      for (let k = 0; k < picks; k++) {
        const m = lower[Math.floor(r() * lower.length)];
        const pool = byDir.get(m.dir)!;
        const target = pool[Math.floor(r() * r() * pool.length)];
        if (!imports.includes(target.path)) imports.push(target.path);
      }
      const edits = [1, 2, 3, 4].filter((v) => v > born && r() < 0.3);
      const spec = { path, born, imports, lines: 8 + Math.floor(r() * 40), edits };
      list.push(spec);
      specs.push(spec);
    }
    byDir.set(mod.dir, list);
  }
  return specs;
}

function body(spec: FileSpec, version: number, exists: Set<string>): string {
  const imports = spec.imports.filter((p) => exists.has(p));
  const revision = spec.edits.filter((v) => v <= version).length;
  const name = spec.path.split('/').pop()!.replace(/\.ts$/, '').replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  const out: string[] = [];
  imports.forEach((p, k) => out.push(`import { value as dep${k} } from '${relative(spec.path, p)}';`));
  out.push('', `// ${spec.path}`, `export const revision = ${revision};`, `export function ${name}(input: number): number {`, '  let total = input;');
  for (let k = 0; k < spec.lines + revision * 2; k++) out.push(`  total += ${(k * 7 + revision) % 13};`);
  imports.forEach((_, k) => out.push(`  total += Number(dep${k});`));
  out.push('  return total;', '}', `export const value = ${name}(${revision});`, '');
  return out.join('\n');
}

function buildVersions(): GrowthVersion[] {
  const specs = buildSpecs();
  return TAGS.map((tag, v) => {
    const alive = specs.filter((s) => s.born <= v);
    const exists = new Set(alive.map((s) => s.path));
    const files: Record<string, string> = {
      'package.json': `${JSON.stringify({ name: GROWTH_NAME, version: tag.slice(1), type: 'module', main: './src/core/app.ts' }, null, 2)}\n`,
      'README.md': `# ${GROWTH_NAME}\n\nRelease ${tag}.\n`,
    };
    for (const s of alive) files[s.path] = body(s, v, exists);
    return {
      tag,
      date: `${MONTHS[v]}-27T10:00:00Z`,
      published: `${MONTHS[v]}-27T12:00:00Z`,
      commit: fakeSha(`commit:${tag}`),
      files,
    };
  });
}

/** The five releases, oldest first. */
export const GROWTH_VERSIONS: GrowthVersion[] = buildVersions();

/** Source paths of a release (what collection downloads with the default toggles), sorted. */
export function sourcePaths(v: GrowthVersion): string[] {
  return Object.keys(v.files)
    .filter((p) => p.endsWith('.ts'))
    .sort();
}

export const blobSha = (body: string) => fakeSha(`blob:${body}`);

/** Every distinct blob sha of the given releases' source files and manifests. */
export function distinctBlobs(versions: GrowthVersion[]): Set<string> {
  const out = new Set<string>();
  for (const v of versions) for (const [p, b] of Object.entries(v.files)) if (p.endsWith('.ts') || p === 'package.json') out.add(blobSha(b));
  return out;
}

export interface FakeCommit {
  sha: string;
  /** Author date (the fake gives the committer the same one). */
  date: string;
  /** Release whose files the commit has. */
  version: number;
  /** Full message: a subject line, and a trailer with an e-mail address in the body (RISKS K1). */
  message: string;
  author: string;
  email: string;
}

/** Made-up authors; the e-mail addresses are in the API answer and must never reach the screen. */
const AUTHORS: [string, string][] = [
  ['Mina Kim', 'mina.kim@example.com'],
  ['Joon Lee', 'joon@example.org'],
  ['Sara Park', 'sara.park@example.net'],
  ['Ho Choi', 'ho@example.com'],
];

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

/**
 * Commits newest first: each release commit is the last of its month, with one earlier commit in the month. With
 * `history` above those nine, filler commits spread evenly from 2026-01-06 to 2026-05-26 fill the list up to `history`
 * rows; a filler has the files of the newest release dated before it (the first release before January's).
 */
export function commitList(history = 0): FakeCommit[] {
  const out: FakeCommit[] = [];
  const who = (k: number) => AUTHORS[k % AUTHORS.length];
  GROWTH_VERSIONS.forEach((v, i) => {
    if (i > 0) {
      const [author, email] = who(2 * i);
      out.push({ sha: fakeSha(`commit:mid:${v.tag}`), date: `${MONTHS[i]}-10T09:00:00Z`, version: i - 1, message: `Prepare ${v.tag}`, author, email });
    }
    const [author, email] = who(2 * i + 1);
    out.push({ sha: v.commit, date: v.date, version: i, message: `Release ${v.tag}\n\nCo-Authored-By: ${AUTHORS[0][0]} <${AUTHORS[0][1]}>`, author, email });
  });
  const fillers = Math.max(0, history - out.length);
  const start = Date.parse('2026-01-06T15:30:00Z');
  const span = Date.parse('2026-05-26T15:30:00Z') - start;
  for (let k = 0; k < fillers; k++) {
    const ms = start + Math.round((k * span) / Math.max(1, fillers - 1) / DAY) * DAY + (k % 7) * 60_000;
    const date = iso(ms);
    const released = GROWTH_VERSIONS.filter((v) => v.date <= date).length;
    const [author, email] = who(k);
    const dir = PLAN[k % PLAN.length].dir.replace('src/', '');
    out.push({
      sha: fakeSha(`commit:filler:${k}`),
      date,
      version: Math.max(0, released - 1),
      message: `Update ${dir} (${k + 1})\n\nSigned-off-by: ${author} <${email}>`,
      author,
      email,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export interface GrowthFakeOptions {
  /** Serve releases (default true). Off: the tag list orders by version. */
  releases?: boolean;
  /** Serve tags (default true). Off together with releases: monthly snapshots. */
  tags?: boolean;
  /** Extra patch releases `v1.0.1`…`v1.0.n` on the v1.0.0 commit, dated a day apart after it (for the cap). */
  extraReleases?: number;
  /** Every api.github.com request after this many answers 403 with an exhausted limit (raw requests are not counted). */
  limitAfter?: number;
  /** api.github.com requests must carry this token, as for a private repository; raw requests are refused. */
  token?: string;
  /** Rows of the commit list (S30): filler commits bring the nine release-month commits up to this many. */
  history?: number;
}

/** Reset time the fake limit reports (epoch seconds). */
export const FAKE_RESET = 1798761600;

/**
 * A fake GitHub for the growth fixture: repository info, the default-branch tree, releases, tags, commits
 * (newest, or newest before `until`), trees by commit, raw bodies by commit or branch, and blobs by sha (the token path).
 * `calls` records every requested URL in order.
 */
export function growthGitHub(o: GrowthFakeOptions = {}) {
  const calls: string[] = [];
  const commits = commitList(o.history);
  const latest = GROWTH_VERSIONS.length - 1;
  const extra = Array.from({ length: o.extraReleases ?? 0 }, (_, k) => ({
    tag: `v1.0.${k + 1}`,
    published: new Date(Date.parse(GROWTH_VERSIONS[latest].published) + (k + 1) * 86_400_000).toISOString().replace('.000Z', 'Z'),
  }));
  const versionOfRef = (ref: string): number | undefined => {
    if (ref === 'main') return latest;
    const v = GROWTH_VERSIONS.findIndex((x) => x.commit === ref);
    if (v >= 0) return v;
    return commits.find((c) => c.sha === ref)?.version;
  };
  let apiCalls = 0;
  const blobs = new Map<string, string>();
  for (const v of GROWTH_VERSIONS) for (const body of Object.values(v.files)) blobs.set(blobSha(body), body);

  const fn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    const headers = new Headers(init?.headers);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const text = (body: string, status = 200) => new Response(body, { status });

    if (url.startsWith(GROWTH_RAW)) {
      if (headers.has('authorization')) throw new TypeError('Failed to fetch (CORS preflight 403)');
      if (o.token) return text('404: Not Found', 404);
      const rest = url.slice(GROWTH_RAW.length);
      const cut = rest.indexOf('/');
      const v = versionOfRef(decodeURIComponent(rest.slice(0, cut)));
      const path = rest
        .slice(cut + 1)
        .split('/')
        .map(decodeURIComponent)
        .join('/');
      const file = v === undefined ? undefined : GROWTH_VERSIONS[v].files[path];
      return file === undefined ? text('404: Not Found', 404) : text(file);
    }
    if (!url.startsWith(GROWTH_API)) return json({ message: 'Not Found' }, 404);
    apiCalls++;
    if (o.limitAfter !== undefined && apiCalls > o.limitAfter) {
      return new Response('{"message":"API rate limit exceeded"}', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(FAKE_RESET) },
      });
    }
    if (o.token && headers.get('authorization') !== `Bearer ${o.token}`) return json({ message: 'Not Found' }, 404);

    const [path, query = ''] = url.slice(GROWTH_API.length).split('?');
    const q = new URLSearchParams(query);
    if (path === '') {
      return json({ name: GROWTH_NAME, owner: { login: GROWTH_OWNER }, default_branch: 'main', private: Boolean(o.token), created_at: '2026-01-05T08:00:00Z' });
    }
    if (path === '/releases') {
      if (o.releases === false) return json([]);
      const list = [
        ...GROWTH_VERSIONS.map((v) => ({ tag_name: v.tag, published_at: v.published, draft: false, prerelease: false })),
        ...extra.map((e) => ({ tag_name: e.tag, published_at: e.published, draft: false, prerelease: false })),
      ];
      return json(list.reverse());
    }
    if (path === '/tags') {
      if (o.tags === false) return json([]);
      const list = [
        ...GROWTH_VERSIONS.map((v) => ({ name: v.tag, commit: { sha: v.commit } })),
        ...extra.map((e) => ({ name: e.tag, commit: { sha: GROWTH_VERSIONS[latest].commit } })),
      ];
      return json(list.reverse());
    }
    if (path === '/commits') {
      // `sha` is the branch, or the pinned top commit of the first page (「더 보기」, SYSTEM §4-1 v3).
      const until = q.get('until');
      const from = q.get('sha') ?? 'main';
      const top = from === 'main' ? 0 : commits.findIndex((c) => c.sha === from);
      if (top < 0) return json({ message: 'Not Found' }, 404);
      const pick = commits.slice(top).filter((c) => !until || c.date < until);
      const n = Number(q.get('per_page') ?? 30);
      const page = Number(q.get('page') ?? 1);
      const rows = pick.slice((page - 1) * n, page * n).map((c) => ({
        sha: c.sha,
        commit: {
          message: c.message,
          author: { name: c.author, email: c.email, date: c.date },
          committer: { name: c.author, email: c.email, date: c.date },
        },
        author: { login: c.author.toLowerCase().replace(/ /g, '-') },
      }));
      // GitHub sends Link only when the list has more than one page; the last page has no rel="next".
      const pages = Math.ceil(pick.length / n);
      const at = (k: number) => `<${GROWTH_API}/commits?sha=${encodeURIComponent(from)}&per_page=${n}&page=${k}>`;
      const links = [page < pages && `${at(page + 1)}; rel="next"`, page < pages && `${at(pages)}; rel="last"`, page > 1 && `${at(1)}; rel="first"`, page > 1 && `${at(page - 1)}; rel="prev"`];
      const link = links.filter(Boolean).join(', ');
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json', ...(pages > 1 ? { link } : {}) } });
    }
    if (path.startsWith('/git/trees/')) {
      const v = versionOfRef(decodeURIComponent(path.slice('/git/trees/'.length)));
      if (v === undefined) return json({ message: 'Not Found' }, 404);
      const files = GROWTH_VERSIONS[v].files;
      const entries = Object.keys(files)
        .sort()
        .map((p) => ({ path: p, type: 'blob', sha: blobSha(files[p]), size: files[p].length }));
      const dirs = [...new Set(Object.keys(files).flatMap((p) => p.split('/').slice(0, -1).map((_, k, a) => a.slice(0, k + 1).join('/'))))].sort();
      for (const d of dirs) entries.push({ path: d, type: 'tree', sha: fakeSha(`tree:${v}:${d}`), size: 0 });
      return json({ sha: fakeSha(`root:${GROWTH_VERSIONS[v].tag}`), tree: entries, truncated: false });
    }
    if (path.startsWith('/git/blobs/')) {
      // Token-path bodies by blob sha (SYSTEM §4-1 v3, RISKS K2), raw media type only.
      const file = blobs.get(decodeURIComponent(path.slice('/git/blobs/'.length)));
      return file === undefined || headers.get('accept') !== 'application/vnd.github.raw+json' ? json({ message: 'Not Found' }, 404) : text(file);
    }
    return json({ message: 'Not Found' }, 404);
  };
  return { fetch: fn as typeof fetch, calls };
}
