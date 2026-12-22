// Loaded before src/ui/main.ts by tests/browser/s26.slow.ts only. The fake GitHub of S18 (CC2 fixtures, console
// error count), plus a list of every GitHub address the page asks for, so the run can show the first screen asks
// for none (SYSTEM §4-12: the examples never call GitHub).
import './s18-fake';

const asked: string[] = [];
(window as unknown as { __s26GitHub: string[] }).__s26GitHub = asked;
const inner = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (/github(usercontent)?\.com/.test(url)) asked.push(url);
  return inner(input, init);
};
