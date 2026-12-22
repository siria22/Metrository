// S31 (v3): the 호출 한도 패널 (PRD R26, AC6-1; SYSTEM §4-9 v3; ia.json SC1 오류, SC4 오류). Copy, the refill time,
// the failure that carries it, the SC4 notice that opens the panel and its token field, and the retry with a token
// (same picks, same blob cache). The screen side is tests/browser/s31.slow.ts (SC1) and tests/browser/growth.slow.ts
// (SC4). Only the fake token github_pat_FAKE_FOR_QA_ONLY is used; nothing calls the real GitHub.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import type { GrowthOptions, GrowthSeries } from '../src/growth';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { CollectError, type CollectedSources, type CollectStats, type CommitPage } from '../src/source/github';
import { build, buildGrowth, openGrowth, type GrowthDeps, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import {
  failureOf,
  growthModel,
  initialState,
  mapConfig,
  noticeLimit,
  openLimitToken,
  setToken,
  togglePick,
  viewOf,
  type AppState,
  type GrowthNotice,
} from '../src/ui/state';
import { loadFixture } from './fixtures';

const ko = screenCopy.ko;
const en = screenCopy.en;
const FAKE_TOKEN = 'github_pat_FAKE_FOR_QA_ONLY';
const engine = createEngine();
const ky = loadFixture('sindresorhus/ky');
const kyCollection: Collection = {
  raw: ky as RawGraph,
  stats: {} as CollectStats,
  repo: { defaultBranch: 'main', isPrivate: false },
  sources: { tree: { ref: { ref: undefined } } } as unknown as CollectedSources,
};
const kyView = viewOf(kyCollection, drawMap(engine, ky, mapConfig()));

/** An epoch-ms instant at the given local hour and minute (the panel shows local time, CASES H-1e). */
const at = (hours: number, minutes: number) => new Date(2026, 11, 23, hours, minutes).getTime();

function store(start: AppState): Store {
  let state = start;
  return { get: () => state, set: (next) => void (state = next) };
}

describe('panel copy (ia.json SC1 오류, SC4 오류; Figma 152:855)', () => {
  const ia = JSON.parse(readFileSync('docs/v3-screen-polish/ia.json', 'utf8'));
  const screens = ia.screens as { id?: string; copy: Record<string, string[]> }[];
  const sc1 = screens[0].copy['오류'];
  const sc4 = screens[3].copy['오류'];

  it('has the alert, the title, the 60 and 5,000 lines and both links of the frames', () => {
    for (const frame of [sc1, sc4]) {
      expect(frame).toContain(ko.rateLimit.alert);
      expect(frame).toContain(ko.rateLimit.title);
      expect(frame).toContain(ko.rateLimit.anonymous);
      expect(frame).toContain(ko.rateLimit.token);
      expect(frame).toContain(ko.rateLimit.addToken);
      expect(frame).toContain(ko.form.guideLink);
    }
    expect(ko.rateLimit.alert).toBe('현재 환경에서의 호출 한도를 모두 소모했어요.');
    expect(ko.rateLimit.anonymous).toBe('토큰 없이 부르면 IP 주소마다 시간당 60회예요. 같은 IP를 쓰는 사람끼리 나눠 써요.');
    expect(ko.rateLimit.token).toBe('토큰을 넣으면 그 계정마다 시간당 5,000회로 늘어나요.');
  });

  it('writes the refill time as the frame does, 「한도는 오후 3:42에 다시 차요.」, in local time', () => {
    expect(sc1).toContain(ko.rateLimit.refill(at(15, 42)));
    expect(ko.rateLimit.refill(at(15, 42))).toBe('한도는 오후 3:42에 다시 차요.');
    expect(ko.rateLimit.refill(at(9, 5))).toBe('한도는 오전 9:05에 다시 차요.');
    expect(ko.rateLimit.refill(at(0, 7))).toBe('한도는 오전 12:07에 다시 차요.');
    expect(ko.rateLimit.refill(at(12, 0))).toBe('한도는 오후 12:00에 다시 차요.');
    expect(en.rateLimit.refill(at(15, 42))).toBe('The limit refills at 3:42 PM.');
    expect(en.rateLimit.refill(at(0, 7))).toBe('The limit refills at 12:07 AM.');
  });

  it('says no time when GitHub gave none (a secondary limit, SYSTEM §4-9 v3)', () => {
    for (const line of [ko.rateLimit.refill(null), en.rateLimit.refill(null)]) expect(line).not.toMatch(/\d:\d\d/);
    expect(ko.rateLimit.refill(null)).toMatch(/^한도가 다시 차는 시각은 GitHub가 알려 주지 않았어요\./);
  });

  it('English has the same numbers and no Hangul', () => {
    const r = en.rateLimit;
    const all = [r.alert, r.title, r.anonymous, r.token, r.refill(at(15, 42)), r.refill(null), r.addToken, r.tokenLabel, r.tokenHelp].join(' ');
    expect(all).not.toMatch(/[\u3131-\u318E\uAC00-\uD7A3]/);
    expect(r.anonymous).toContain('60 requests an hour');
    expect(r.token).toContain('5,000 requests an hour');
  });
});

describe('SC1: a rate-limited build keeps the refill time for the panel (PRD AC6-1)', () => {
  it('failureOf carries resetAt for a primary limit and none for a secondary one', () => {
    const reset = at(15, 42);
    expect(failureOf(new CollectError('rate-limit', '', reset), 'a/b')).toEqual({ code: 'rate-limit', repo: 'a/b', resetAt: reset });
    expect(failureOf(new CollectError('rate-limit'), 'a/b')).toEqual({ code: 'rate-limit', repo: 'a/b' });
    expect(failureOf(new CollectError('network'), 'a/b')).toEqual({ code: 'network', repo: 'a/b' });
  });

  it('노선도 만들기 that hits the limit leaves SC1 with the failure and its time', async () => {
    const reset = at(15, 42);
    const s = store({ ...initialState('ko'), repoInput: 'honojs/hono' });
    await build(s, {
      collect: async () => {
        throw new CollectError('rate-limit', '403', reset);
      },
      engine,
      frame: async () => {},
    });
    expect(s.get().screen).toBe('first');
    expect(s.get().busy).toBe(false);
    expect(s.get().failure).toEqual({ code: 'rate-limit', repo: 'honojs/hono', resetAt: reset });
  });
});

describe('SC4: the notices that open the panel, its token field and the retry (PRD R26; SYSTEM §4-7 v3)', () => {
  const failure = (code: 'rate-limit' | 'network', resetAt?: number) => ({ code, repo: 'a/b', ...(resetAt ? { resetAt } : {}) });

  it('a rate limit in any notice opens the panel; other notices do not', () => {
    const cases: [GrowthNotice | null, number | null | undefined][] = [
      [null, undefined],
      [{ kind: 'progress', done: 1, total: 2 }, undefined],
      [{ kind: 'stopped', code: 'rate-limit', picked: 3, made: 2, resetAt: 1000 }, 1000],
      [{ kind: 'stopped', code: 'rate-limit', picked: 3, made: 2, resetAt: null }, null],
      [{ kind: 'stopped', code: 'network', picked: 3, made: 2, resetAt: null }, undefined],
      [{ kind: 'list', failure: failure('rate-limit', 2000) }, 2000],
      [{ kind: 'list', failure: failure('rate-limit') }, null],
      [{ kind: 'failure', failure: failure('rate-limit', 3000) }, 3000],
      [{ kind: 'failure', failure: failure('network') }, undefined],
    ];
    for (const [n, want] of cases) expect(noticeLimit(n)).toBe(want);
  });

  const page: CommitPage = {
    items: [
      { sha: 'c3', message: 'three', author: 'kim', date: '2024-03-03T00:00:00Z' },
      { sha: 'c2', message: 'two', author: 'lee', date: '2024-02-02T00:00:00Z' },
      { sha: 'c1', message: 'one', author: 'park', date: '2024-01-01T00:00:00Z' },
    ],
    more: false,
  } as CommitPage;

  it('「토큰 넣기」 opens the token field once; 다시 시도 with the token takes the same picks and the same blob cache', async () => {
    const calls: { picked: string[]; cache: unknown; token?: string }[] = [];
    const limited: GrowthSeries = { snapshots: [], picked: 2, skipped: [], stoppedBy: { code: 'rate-limit', resetAt: 5000 } };
    const deps: GrowthDeps = {
      commits: async () => page,
      series: async (_ref, opts: GrowthOptions) => {
        calls.push({ picked: opts.picked.map((p) => p.sha), cache: opts.cache, token: opts.token });
        return limited;
      },
    };
    const s = store({ ...initialState('ko'), screen: 'map', view: kyView });
    await openGrowth(s, deps);
    s.set(togglePick(togglePick(s.get(), 'c3'), 'c1'));
    await buildGrowth(s, deps);
    expect(noticeLimit(growthModel(s.get().growth!).notice)).toBe(5000);
    expect(s.get().growth!.limitToken).toBeFalsy();

    const opened = openLimitToken(s.get());
    expect(opened.growth!.limitToken).toBe(true);
    expect(openLimitToken(opened)).toBe(opened);
    s.set(setToken(opened, FAKE_TOKEN));
    await buildGrowth(s, deps);

    expect(calls).toHaveLength(2);
    expect(calls[1].picked).toEqual(calls[0].picked);
    expect(calls[1].picked).toEqual(['c1', 'c3']);
    expect(calls[1].cache).toBe(calls[0].cache);
    expect([calls[0].token, calls[1].token]).toEqual([undefined, FAKE_TOKEN]);
    // The token stays in the state's memory field only; the growth state does not copy it.
    expect(s.get().token).toBe(FAKE_TOKEN);
    expect(JSON.stringify({ ...s.get().growth, view: undefined, cache: undefined })).not.toContain(FAKE_TOKEN);
  });
});
