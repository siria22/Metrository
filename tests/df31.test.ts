// Diff DF31 (v3): SC2's rate-limited failures open the same 호출 한도 패널 as SC1 and SC4 (Figma 152:855). The state
// side: a scope toggle the limit blocked is kept so Enter in the panel's token field can try it again, a build clears
// it, and 「토큰 넣기」 opens that field once per map. The old one-line alert `errors['rate-limit']` is gone. The screen
// side is tests/browser/df31.slow.ts. Only fake tokens are used; nothing calls the real GitHub.
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { CollectError, type CollectedSources, type CollectStats } from '../src/source/github';
import { build, toggleScope, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import { initialState, mapConfig, mapReady, openMapLimitToken, viewOf, type AppState } from '../src/ui/state';
import { loadFixture } from './fixtures';

const engine = createEngine();
const ky = loadFixture('sindresorhus/ky');
const kyCollection: Collection = {
  raw: ky as RawGraph,
  stats: {} as CollectStats,
  repo: { defaultBranch: 'main', isPrivate: false },
  sources: { tree: { ref: { ref: undefined } } } as unknown as CollectedSources,
};
const kyView = viewOf(kyCollection, drawMap(engine, ky, mapConfig()));
const RESET = new Date(2026, 11, 24, 15, 42).getTime();

function store(start: AppState): Store {
  let state = start;
  return { get: () => state, set: (next) => void (state = next) };
}
const onMap = (): AppState => ({ ...initialState('ko'), screen: 'map', view: kyView, repoInput: 'sindresorhus/ky' });
const limited = async (): Promise<Collection> => {
  throw new CollectError('rate-limit', '403', RESET);
};

describe('DF31: the blocked action behind the SC2 panel', () => {
  it('a rate-limited scope toggle keeps the failure with its time and the toggle to try again', async () => {
    const s = store(onMap());
    await toggleScope(s, { engine, collectMore: limited }, { includeTests: true });
    expect(s.get().failure).toEqual({ code: 'rate-limit', repo: 'sindresorhus/ky', resetAt: RESET });
    expect(s.get().limitScope).toEqual({ includeTests: true });
    expect(s.get().view).toBe(kyView);
  });

  it('a build after it clears the toggle, so a rate-limited build is what Enter tries again', async () => {
    const s = store(onMap());
    await toggleScope(s, { engine, collectMore: limited }, { defaultExcludes: false });
    expect(s.get().limitScope).toEqual({ defaultExcludes: false });
    await build(s, { collect: limited, engine, frame: async () => {} });
    expect(s.get().failure?.code).toBe('rate-limit');
    expect(s.get().limitScope ?? null).toBeNull();
    expect(s.get().screen).toBe('map');
  });

  it('「토큰 넣기」 opens the panel token field once; a new map closes it', () => {
    const s = { ...onMap(), failure: { code: 'rate-limit' as const, repo: 'a/b' } };
    expect(s.limitToken).toBeFalsy();
    const opened = openMapLimitToken(s);
    expect(opened.limitToken).toBe(true);
    expect(openMapLimitToken(opened)).toBe(opened);
    expect(mapReady(opened, kyView).limitToken).toBeFalsy();
  });
});

describe('DF31: no new copy, the old alert removed', () => {
  it('errors has no rate-limit line in either language', () => {
    for (const c of [screenCopy.ko, screenCopy.en]) expect(Object.keys(c.errors)).not.toContain('rate-limit');
  });
});
