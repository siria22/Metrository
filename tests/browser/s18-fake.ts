/// <reference types="vite/client" />
// Loaded before src/ui/main.ts by tests/browser/s18.slow.ts only. Answers GitHub requests from the CC2 fixtures
// (QA note S5 N1): repository info, the tree from the fixture's file list, and for each file a body that imports
// exactly its fixture edges. Also counts console errors for the AC7-4 check. Never reaches the real GitHub.
const graphs = import.meta.glob('../fixtures/*__*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

interface Graph {
  meta: { owner: string; name: string };
  files: { id: string; loc: number }[];
  edges: { source: string; target: string }[];
}

const byRepo = new Map<string, Graph>();
for (const text of Object.values(graphs)) {
  const g = JSON.parse(text) as Graph;
  byRepo.set(`${g.meta.owner}/${g.meta.name}`.toLowerCase(), g);
}

const errors: string[] = [];
(window as unknown as { __s18Errors: string[] }).__s18Errors = errors;
const realError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  errors.push(args.map(String).join(' '));
  realError(...args);
};
addEventListener('error', (e) => errors.push(`error: ${e.message}`));
addEventListener('unhandledrejection', (e) => errors.push(`rejection: ${String(e.reason)}`));

function relative(from: string, to: string): string {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  const up = a.length - i;
  return (up === 0 ? './' : '../'.repeat(up)) + b.slice(i).join('/');
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const api = url.match(/^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/?]+)(.*)$/);
  const raw = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/[^/]+\/(.+)$/);
  if (!api && !raw) return realFetch(input, init);
  const [owner, repo] = [decodeURIComponent((api ?? raw)![1]), decodeURIComponent((api ?? raw)![2])];
  const g = byRepo.get(`${owner}/${repo}`.toLowerCase());
  if (!g) return json({ message: 'Not Found' }, 404);
  if (raw) {
    const path = decodeURIComponent(raw[3]);
    const lines = g.edges.filter((e) => e.source === path).map((e) => `import '${relative(path, e.target)}';`);
    return new Response(`${lines.join('\n')}\n`, { status: 200 });
  }
  const rest = api![3];
  if (rest === '') return json({ name: g.meta.name, owner: { login: g.meta.owner }, default_branch: 'main', private: false });
  if (rest.startsWith('/git/trees/'))
    return json({ sha: 'fixture', truncated: false, tree: g.files.map((f) => ({ path: f.id, type: 'blob', sha: f.id, size: f.loc * 30 })) });
  if (rest.startsWith('/commits')) return json([{ commit: { committer: { date: '2026-12-19T09:00:00Z' } } }]);
  return json({ message: 'Not Found' }, 404);
};
