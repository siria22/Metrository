// diff DF19 (over ledger RC240): the growth view's snapshot maps write their head in the screen language, like the SC2
// map does since DF13. A snapshot carries its counts and render settings, so the screen draws it again per language
// from its layout; switching the language fetches nothing and keeps the series. The real SC4 DOM is measured by
// tests/browser/growth.slow.ts.
import { describe, expect, it } from 'vitest';
import { imageCopies, imageCopy } from '../src/design/copy';
import { buildGrowthSeries, type GrowthSeries, type PickedCommit } from '../src/growth';
import { withConfig } from '../src/ir/config';
import { renderSvg } from '../src/render/render';
import { snapshotSvg } from '../src/ui/controls';
import { growthReady, initialState, setLocale, type AppState, type MapView } from '../src/ui/state';
import { commitList, GROWTH_REPO, GROWTH_VERSIONS, growthGitHub } from './fixtures/growth';

const HANGUL = /[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/;
const picked = GROWTH_VERSIONS.map((v): PickedCommit => {
  const c = commitList().find((x) => x.sha === v.commit)!;
  return { sha: c.sha, date: c.date, message: c.message.split('\n')[0] };
});
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const textsOf = (svg: string) => [...svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((m) => ({ cls: /class="([^"]*)"/.exec(m[1])?.[1] ?? '', text: unescape(m[2]) }));
const headLegend = (svg: string) => {
  const from = svg.indexOf('<g class="hd-legend"');
  return textsOf(svg.slice(from, svg.indexOf('\n<g transform=', from))).map((t) => t.text);
};
const stations = (svg: string) => [...svg.matchAll(/<circle class="st(?:-x)?" [^>]*cx="([-\d.]+)" cy="([-\d.]+)"/g)].map((m) => `${m[1]},${m[2]}`);

async function series(): Promise<{ series: GrowthSeries; calls: string[] }> {
  const gh = growthGitHub();
  const s = await buildGrowthSeries(GROWTH_REPO, { fetch: gh.fetch, config: withConfig({ compression: { auto: true } }), picked });
  return { series: s, calls: gh.calls };
}

describe('DF19 growth snapshot maps follow the screen language', () => {
  it('a snapshot carries what its map was drawn from: drawing it again in English gives the series string', async () => {
    const { series: s } = await series();
    expect(s.snapshots.length).toBe(GROWTH_VERSIONS.length);
    for (const snap of s.snapshots) {
      expect(renderSvg(snap.layout, snap.render, snap.report), snap.label).toBe(snap.svg);
      expect(snapshotSvg(snap, 'en'), snap.label).toBe(snap.svg);
    }
  });

  it('a Korean screen shows each snapshot with the Korean head: 노선, Korean stats, the English slogan, the same map', async () => {
    const { series: s } = await series();
    for (const snap of s.snapshots) {
      const ko = snapshotSvg(snap, 'ko');
      const legend = headLegend(ko);
      expect(legend[0], snap.label).toBe('노선');
      expect(legend, snap.label).not.toContain('Lines');
      const texts = textsOf(ko);
      expect(texts.find((t) => t.cls === 'hd-stats')!.text).toBe(imageCopies.ko.stats(snap.report.files, snap.report.stations, snap.report.lines));
      expect(texts.find((t) => t.cls === 'hd-slogan')!.text).toBe(imageCopy.slogan);
      // The commit's short sha stays the second head line.
      expect(texts.find((t) => t.cls === 'hd-branch')!.text).toBe(snap.commit.slice(0, 7));
      expect(stations(ko)).toEqual(stations(snap.svg));
      // The English string keeps no Hangul in its head.
      expect(textsOf(snap.svg).filter((t) => t.cls.startsWith('hd') && HANGUL.test(t.text))).toEqual([]);
      // Once per snapshot and language.
      expect(snapshotSvg(snap, 'ko')).toBe(ko);
    }
  });

  it('switching the screen language keeps the series and fetches nothing', async () => {
    const { series: s, calls } = await series();
    const view = { owner: 'growth-owner', name: 'growth-fixture' } as unknown as MapView;
    let state: AppState = { ...initialState('ko'), screen: 'map', view, growth: { view, busy: true } as AppState['growth'] };
    state = growthReady(state, view, s);
    const before = calls.length;
    const shown = (st: AppState) => st.growth!.series!.snapshots.map((snap) => snapshotSvg(snap, st.locale));
    const ko = shown(state);
    state = setLocale(state, 'en');
    expect(state.growth!.series).toBe(s);
    expect(shown(state)).toEqual(s.snapshots.map((snap) => snap.svg));
    state = setLocale(state, 'ko');
    expect(state.growth!.series).toBe(s);
    expect(shown(state)).toEqual(ko);
    expect(calls.length).toBe(before);
  });
});
