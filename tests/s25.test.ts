// S25 (v3): SC1 copy, the loading lock (PRD R4, AC1-3 state part) and the SC6 token guide state (PRD R3, AC1-2
// state part). The screen side (360px layout, overlay, focus, words not split) is tests/browser/s25.slow.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { APP_VERSION } from '../src/design/version';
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

  it('names the token field GitHub 토큰 (PAT) and says what a token opens and raises (diff DF32)', () => {
    expect(ko.form.tokenLabel).toBe('GitHub 토큰 (PAT)');
    expect(screenCopy.en.form.tokenLabel).toBe('GitHub token (PAT)');
    expect(ko.form.tokenHelp).toBe(
      '비공개 저장소는 Contents 읽기 권한이 있는 fine-grained 토큰이 있어야 열려요. 공개 저장소도 토큰을 넣으면 호출 한도가 시간당 60회에서 5,000회로 늘어나요. 토큰은 이 탭에서만 쓰고, 절대 수집하지 않아요.',
    );
    expect(screenCopy.en.form.tokenHelp).toBe(
      'A private repository needs a fine-grained token with Contents read access. For a public repository, a token raises the rate limit from 60 to 5,000 calls an hour. The token is used only in this tab and is never collected.',
    );
    // The two limits are the 호출 한도 패널's (S31), so the help line cannot drift from the panel.
    expect(ko.form.tokenHelp).toContain(`시간당 ${ko.rateLimit.anonymous.match(/시간당 ([\d,]+)회/)![1]}회에서 ${ko.rateLimit.token.match(/시간당 ([\d,]+)회/)![1]}회로`);
    // The panel's own field keeps its short label (DF32 changes the form field only).
    expect([ko.rateLimit.tokenLabel, screenCopy.en.rateLimit.tokenLabel]).toEqual(['토큰', 'Token']);
  });

  it('keeps three intro paragraphs in English too', () => {
    expect(screenCopy.en.intro).toHaveLength(3);
    for (const p of screenCopy.en.intro) expect(p).not.toMatch(/[\uAC00-\uD7A3]/);
  });
});

describe('SC6 token guide copy (PRD R3, AC1-2, ia.json SC6, OPEN D8, diff DF29)', () => {
  // AC1-2 names, plus the GitHub names DF29 added (buttons and fields of today's token page).
  const MENU = ['Settings', 'Developer settings', 'Fine-grained tokens', 'Contents', 'Read-only', 'Generate new token', 'Token name', 'Description', 'All repositories', 'Add permissions'];
  it('has seven steps in both languages, with the GitHub menu names in English', () => {
    for (const l of ['ko', 'en'] as const) {
      const g = screenCopy[l].tokenGuide;
      expect(g.steps).toHaveLength(7);
      expect(g.notes).toHaveLength(3);
      const text = g.steps.join('\n');
      for (const m of MENU) expect(text).toContain(m);
    }
    expect(screenCopy.ko.tokenGuide.steps[0]).toBe('1. GitHub 오른쪽 위 프로필을 눌러 Settings로 가요.');
    expect(screenCopy.ko.tokenGuide.title).toBe('토큰 발급 안내');
    for (const t of [screenCopy.en.tokenGuide.title, screenCopy.en.tokenGuide.intro, ...screenCopy.en.tokenGuide.steps, ...screenCopy.en.tokenGuide.notes]) expect(t).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  it('writes the DF29 intro, seven steps and third note in Korean and English', () => {
    const ko = screenCopy.ko.tokenGuide;
    const en = screenCopy.en.tokenGuide;
    expect(ko.intro).toBe('비공개 저장소를 열려면 GitHub의 fine-grained personal access token(PAT)이 필요해요.');
    expect(ko.steps).toEqual([
      '1. GitHub 오른쪽 위 프로필을 눌러 Settings로 가요.',
      '2. 왼쪽 메뉴 맨 아래 Developer settings에서 Personal access tokens > Fine-grained tokens를 눌러요.',
      '3. Generate new token 버튼을 눌러요.',
      '4. Token name과 Description은 자유롭게 적고, 만료 기간(Expiration)은 되도록 짧게 정해요.',
      '5. Repository access에서 Only select repositories를 고르고 열 저장소를 골라요. 모든 저장소를 열려면 All repositories를 골라요.',
      '6. Permissions에서 Add permissions 버튼을 누르고 Contents를 Read-only로 정해요.',
      '7. Generate token을 누른 뒤 토큰을 복사해 토큰 칸에 붙여 넣어요. 이 토큰은 GitHub에서 다시 볼 수 없어요.',
    ]);
    expect(ko.notes[2]).toBe('토큰은 이 탭에만 있고 api.github.com으로만 가요. 절대 수집하지 않아요.');
    expect(en.intro).toBe('To open a private repository, you need a GitHub fine-grained personal access token (PAT).');
    expect(en.steps).toEqual([
      '1. Click your profile picture at the top right of GitHub and go to Settings.',
      '2. At the bottom of the left menu, open Developer settings > Personal access tokens > Fine-grained tokens.',
      '3. Click Generate new token.',
      '4. Fill in Token name and Description as you like, and keep the Expiration as short as you can.',
      '5. Under Repository access, choose Only select repositories and pick the repositories to open. To open every repository, choose All repositories.',
      '6. Under Permissions, click Add permissions and set Contents to Read-only.',
      '7. Click Generate token, copy the token and paste it into the token field. GitHub does not show this token again.',
    ]);
    expect(en.notes[2]).toBe('The token stays in this tab, goes only to api.github.com, and is never collected.');
    // Notes 1 and 2 stay as they were.
    expect(ko.notes.slice(0, 2)).toEqual(['조직 저장소는 조직이 fine-grained 토큰을 허용해야 열려요.', '다 쓴 토큰은 GitHub에서 지워 주세요.']);
    expect(en.notes.slice(0, 2)).toEqual(['An organization repository opens only if the organization allows fine-grained tokens.', 'Delete the token on GitHub when you are done with it.']);
  });

  it('links the token page and the GitHub Docs page of the screen language', () => {
    expect(screenCopy.ko.tokenGuide.createUrl).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(screenCopy.en.tokenGuide.createUrl).toBe(screenCopy.ko.tokenGuide.createUrl);
    expect(screenCopy.ko.tokenGuide.docsUrl).toMatch(/^https:\/\/docs\.github\.com\/ko\/authentication\//);
    expect(screenCopy.en.tokenGuide.docsUrl).toMatch(/^https:\/\/docs\.github\.com\/en\/authentication\//);
  });
});

describe('top bar version label (diff DF33)', () => {
  it('shows major.minor of package.json as (v1.0), the same in both languages, from src/design/version.ts', () => {
    const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
    expect(screenCopy.ko.top.version('1.0.0')).toBe('(v1.0)');
    expect(screenCopy.en.top.version('12.3.4')).toBe('(v12.3)');
    const label = `(v${pkg.version.split('.').slice(0, 2).join('.')})`;
    expect(label).toMatch(/^\(v\d+\.\d+\)$/);
    expect(screenCopy.ko.top.version(APP_VERSION)).toBe(label);
    expect(screenCopy.en.top.version(APP_VERSION)).toBe(label);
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
