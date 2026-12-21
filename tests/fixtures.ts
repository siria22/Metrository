import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseRawGraph } from '../src/ir/graph-io';
import type { RawGraph } from '../src/ir/types';

/** Real repositories saved as graph JSON (paths and line counts only, no source text). */
export const FIXTURE_REPOS = ['sindresorhus/ky', 'honojs/hono', 'expressjs/express', 'vitejs/vite'];

export function fixturePath(repo: string): string {
  return fileURLToPath(new URL(`./fixtures/${repo.replace('/', '__')}.json`, import.meta.url));
}

export function loadFixture(repo: string): RawGraph {
  return parseRawGraph(readFileSync(fixturePath(repo), 'utf8'));
}
