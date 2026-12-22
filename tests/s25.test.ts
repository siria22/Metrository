// S25 (v3): SC1 copy, the loading lock (PRD R4, AC1-3 state part) and the SC6 token guide state (PRD R3, AC1-2
// state part). The screen side (360px layout, overlay, focus, words not split) is tests/browser/s25.slow.ts.
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { CollectError, type CollectedSources, type CollectOptions, type CollectStats } from '../src/source/github';
import { build, openDownload, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import {
  LOCKED_WHILE_LOADING,
  closeGuide,
  initialState,
  isLocked,
  mapConfig,
  openGuide,
  setRepoInput,
  setToken,
  viewOf,
  type AppState,
} from '../src/ui/state';
import { loadFixture } from './fixtures';

const engine = createEngine();
const ky = loadFixture('sindresorhus/ky');
const kyCollection: Collection = { raw: ky as RawGraph, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources };
const kyView = viewOf(kyCollection, drawMap(engine, ky, mapConfig()));
const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';

function recordingStore(start: AppState): Store & { history: AppState[] } {
  let state = start;
  const history: AppState[] = [];
  return {
    history,
    get: () => state,
    set: (next) => {
      state = next;
      history.push(next);
    },
  };
}

/** A collection held until `release` (or `fail`) is called, like a GitHub answer kept waiting (AC1-3). */
function heldCollect() {
  let release: () => void = () => {};
  let fail: (e: Error) => void = () => {};
  const collect = (_input: string, opts: CollectOptions) =>
    new Promise<Collection>((resolve, reject) => {
      opts.onProgress?.({ phase: 'repo' });
      opts.onProgress?.({ phase: 'files', done: 3, total: 9 });
      release = () => resolve(kyCollection);
      fail = reject;
    });
  return { collect, release: () => release(), fail: (e: Error) => fail(e) };
}

describe('SC1 copy (PRD R1, ia.json SC1, OPEN YT-23)', () => {
  const ko = screenCopy.ko;
  it('has the frame title, three intro paragraphs, the supported-language line and the placeholder', () => {
    expect(ko.headline).toBe('내 저장소는 어떤 모습일까요?');
    expect(ko.intro).toEqual([
      '모든 저장소에는 저마다의 세계가 있어요.',
      '도시가 역과 노선으로 이어져 하나의 교통망을 이루듯, 수많은 코드와 모듈들도 서로 연결되어 하나의 프로젝트를 이뤄요.',
      'Metrository는 당신의 프로젝트를 세상에 단 하나뿐인 지하철 노선도로 표현해요.',
    ]);
    expect(ko.form.supported).toBe('지원 언어: TypeScript, JavaScript, Kotlin, Java, Python, Rust');
    expect(ko.form.repoHelp).toBe('owner/repo 형식이나 GitHub 저장소 주소를 입력해 보세요.');
    expect(ko.form.repoPlaceholder).toBe('https://github.com/user/metrository');
    expect(screenCopy.en.form.repoPlaceholder).toBe('https://github.com/user/metrository');
    expect(ko.form.tokenPlaceholder).toBe('github_pat_*******');
    expect(ko.form.guideLink).toBe('토큰은 어떻게 발급받나요?');
  });

  it('keeps three intro paragraphs in English too', () => {
    expect(screenCopy.en.intro).toHaveLength(3);
    for (const p of screenCopy.en.intro) expect(p).not.toMatch(/[\uAC00-\uD7A3]/);
  });
});

describe('SC6 token guide copy (PRD R3, AC1-2, ia.json SC6, OPEN D8)', () => {
  const MENU = ['Settings', 'Developer settings', 'Fine-grained tokens', 'Contents', 'Read-only'];
  it('has six steps in both languages, with the GitHub menu names in English', () => {
    for (const l of ['ko', 'en'] as const) {
      const g = screenCopy[l].tokenGuide;
      expect(g.steps).toHaveLength(6);
      expect(g.notes).toHaveLength(3);
      const text = g.steps.join('\n');
      for (const m of MENU) expect(text).toContain(m);
    }
    expect(screenCopy.ko.tokenGuide.steps[0]).toBe('1. GitHub 오른쪽 위 프로필을 눌러 Settings로 가요.');
    expect(screenCopy.ko.tokenGuide.title).toBe('토큰 발급 안내');
    for (const t of [screenCopy.en.tokenGuide.title, screenCopy.en.tokenGuide.intro, ...screenCopy.en.tokenGuide.steps, ...screenCopy.en.tokenGuide.notes]) expect(t).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  it('links the token page and the GitHub Docs page of the screen language', () => {
    expect(screenCopy.ko.tokenGuide.createUrl).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(screenCopy.en.tokenGuide.createUrl).toBe(screenCopy.ko.tokenGuide.createUrl);
    expect(screenCopy.ko.tokenGuide.docsUrl).toMatch(/^https:\/\/docs\.github\.com\/ko\/authentication\//);
    expect(screenCopy.en.tokenGuide.docsUrl).toMatch(/^https:\/\/docs\.github\.com\/en\/authentication\//);
  });
});

describe('loading lock (PRD R4, AC1-3 state part)', () => {
  it('names the five locked parts of R4', () => {
    expect([...LOCKED_WHILE_LOADING]).toEqual(['repo', 'token', 'build', 'growth', 'download']);
  });

  it('locks while the GitHub answer is held and unlocks when the map lands', async () => {
    const held = heldCollect();
    const store = recordingStore(setRepoInput(initialState('ko'), 'sindresorhus/ky'));
    const done = build(store, { collect: held.collect, engine, frame: async () => {} });
    const s = store.get();
    for (const part of LOCKED_WHILE_LOADING) expect(isLocked(s, part)).toBe(true);
    // Typing into a locked field changes nothing.
    expect(setRepoInput(s, 'other/repo')).toBe(s);
    expect(setToken(s, FAKE_TOKEN)).toBe(s);
    held.release();
    expect(await done).toBeNull();
    const end = store.get();
    expect(end.screen).toBe('map');
    for (const part of LOCKED_WHILE_LOADING) expect(isLocked(end, part)).toBe(false);
    expect(setToken(end, FAKE_TOKEN).token).toBe(FAKE_TOKEN);
  });

  it('unlocks when the build fails', async () => {
    const held = heldCollect();
    const store = recordingStore(setRepoInput(initialState('ko'), 'acme/secret'));
    const done = build(store, { collect: held.collect, engine, frame: async () => {} });
    expect(isLocked(store.get())).toBe(true);
    held.fail(new CollectError('bad-token'));
    expect(await done).toBeInstanceOf(CollectError);
    expect(isLocked(store.get())).toBe(false);
    expect(store.get().failure?.code).toBe('bad-token');
  });

  it('keeps 내려받기 shut while a map loads (S27 binds the button)', async () => {
    let asked = 0;
    const store = recordingStore({ ...initialState('ko'), screen: 'map', view: kyView, busy: true });
    await openDownload(store, async () => (asked++, null));
    expect(store.get().dialog).toBeNull();
    expect(asked).toBe(0);
  });
});

describe('SC6 token guide state (PRD R3)', () => {
  it('remembers the opening link and closes back to no guide', () => {
    const s = openGuide(initialState('ko'), 'guide-open-error');
    expect(s.guide).toEqual({ opener: 'guide-open-error' });
    expect(closeGuide(s).guide).toBeNull();
    const closed = initialState('ko');
    expect(closeGuide(closed)).toBe(closed);
  });
});
