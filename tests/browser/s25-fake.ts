// Loaded after tests/browser/s18-fake.ts and before src/ui/main.ts by tests/browser/s25.slow.ts only. Wraps the
// fixture GitHub of s18-fake: any request with an Authorization header answers 401 (a wrong token, AC1-2), and
// while `window.__s25Hold` is set every GitHub request waits for it (a held answer, AC1-3). Only the obvious fake
// token github_pat_FAKE_FOR_QA_ONLY is ever typed; nothing reaches the real GitHub.
export {};

interface HoldWindow {
  __s25Hold: Promise<void> | null;
  __s25Release: () => void;
}
const w = window as unknown as HoldWindow;
w.__s25Hold = null;
w.__s25Release = () => {};

/** Holds every GitHub answer until `__s25Release()`. */
(window as unknown as { __s25HoldOn: () => void }).__s25HoldOn = () => {
  w.__s25Hold = new Promise<void>((resolve) => {
    w.__s25Release = () => {
      w.__s25Hold = null;
      resolve();
    };
  });
};

const inner = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!/^https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//.test(url)) return inner(input, init);
  if (w.__s25Hold) await w.__s25Hold;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (headers.has('authorization')) return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401, headers: { 'content-type': 'application/json' } });
  return inner(input, init);
};
