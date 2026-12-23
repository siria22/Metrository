// diff DF18 over DF9: the map image keeps a frame per repository. The frame is the image of the first map drawn for
// the repository (whatever its settings, automatic compression included) enlarged by the small FRAME_MARGIN; a later
// map that does not fit grows it just enough, a smaller one leaves it as it is (no shrink). A new repository, or a new
// build, starts over. A smaller drawing sits in the middle of the frame. Linear Town and growth snapshots keep their
// drawing's size; the map-only download is drawn in the screen's frame.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_ID, presetById } from '../src/design/presets';
import { createSeriesLayout } from '../src/growth';
import { DEFAULT_CONFIG, withConfig, type MetroConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { drawMap, type MapDraw } from '../src/pipeline/draw';
import { createEngine, type Engine } from '../src/pipeline/engine';
import { applyPreset, presetOf } from '../src/pipeline/preset';
import { renderArt } from '../src/render/poster';
import { FRAME_MARGIN, mapFrame, mapImageSize, renderSvg, type MapFrame } from '../src/render/render';
import type { CollectStats, CollectedSources } from '../src/source/github';
import { build, setCounts, setLook, toggleScope, type Store } from '../src/ui/actions';
import type { Collection } from '../src/ui/collect';
import { artInput, initialState, setRepoInput, type AppState } from '../src/ui/state';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const at = (lines: number, extra: Parameters<typeof withConfig>[0] = {}) =>
  withConfig({ ...extra, clustering: { maxLines: lines, ...extra.clustering }, compression: { auto: false } });
const sizeOf = (svg: string) => {
  const m = /<svg [^>]*width="([\d.]+)" height="([\d.]+)"/.exec(svg)!;
  return { width: Number(m[1]), height: Number(m[2]) };
};
/** The map body's translate: where the drawing's origin sits in the image. */
const bodyAt = (svg: string) => {
  const m = /<g transform="translate\(([-\d.]+) ([-\d.]+)\)">/.exec(svg)!;
  return { x: Number(m[1]), y: Number(m[2]) };
};
const ownOf = (d: MapDraw) => mapImageSize(d.result.layout, d.config.render, d.result.reduced.report);
const grown = (frame: MapFrame, own: MapFrame): MapFrame => ({ width: Math.max(frame.width, own.width), height: Math.max(frame.height, own.height) });

/** The screen's first draw: the default preset with automatic compression on (actions.ts `build`). */
function firstDraw(engine: Engine, raw: RawGraph): MapDraw {
  const p = presetById(DEFAULT_PRESET_ID);
  return drawMap(engine, raw, applyPreset(withConfig({ compression: { auto: true } }), { maxLines: p.maxLines, maxStations: p.maxStations, maxCities: p.maxCities }));
}

/** A redraw at `lines` from the counts of `prev`, without compression, passing the frame on (actions.ts `redraw`). */
function redrawAt(engine: Engine, raw: RawGraph, prev: MapDraw, lines: number): MapDraw {
  const cfg: MetroConfig = applyPreset(withConfig({ compression: { auto: false } }), { ...presetOf(prev.config), maxLines: lines });
  return drawMap(engine, raw, cfg, undefined, prev.frameBasis);
}

describe('map image frame (diff DF18)', () => {
  it('keeps a small margin: the first map nearly fills its frame', () => {
    expect(FRAME_MARGIN).toBeGreaterThan(1);
    expect(FRAME_MARGIN).toBeLessThanOrEqual(1.1);
  });

  for (const repo of FIXTURE_REPOS) {
    it(`${repo}: the frame is the first map's image times the margin, grows only to fit, and never shrinks`, () => {
      const raw = loadFixture(repo);
      const engine = createEngine();
      const first = firstDraw(engine, raw);
      const own = ownOf(first);
      const start = { width: Math.ceil(own.width * FRAME_MARGIN), height: Math.ceil(own.height * FRAME_MARGIN) };
      expect(first.result.frame, 'first draw').toEqual(start);
      expect(mapFrame(first.result.layout, first.config.render, first.result.reduced.report)).toEqual(start);
      expect(first.frameBasis).toEqual(start);
      // The first map fills the frame but for the margin, on both axes.
      expect(sizeOf(first.result.svg)).toEqual(start);
      let prev = first;
      let frame = start;
      // Up from the first line count, back down, and up again: the frame follows the largest map so far.
      const first0 = presetOf(first.config).maxLines;
      const sweep = [...Array.from({ length: 16 - first0 }, (_, i) => first0 + 1 + i), ...Array.from({ length: 14 }, (_, i) => 16 - i - 1), 6, 9];
      for (const lines of sweep) {
        const d = redrawAt(engine, raw, prev, lines);
        const mine = ownOf(d);
        const want = grown(frame, mine);
        expect(d.result.frame, `${lines} lines`).toEqual(want);
        expect(sizeOf(d.result.svg), `${lines} lines`).toEqual(want);
        expect(want.width, `${lines} lines: no shrink`).toBeGreaterThanOrEqual(frame.width);
        expect(want.height, `${lines} lines: no shrink`).toBeGreaterThanOrEqual(frame.height);
        frame = want;
        prev = d;
      }
    });
  }

  it('hono: compressed to 7 lines first, so the frame is the 7-line map plus the margin; 8 and 9 lines stay inside it', () => {
    const raw = loadFixture('honojs/hono');
    const engine = createEngine();
    const first = firstDraw(engine, raw);
    expect(first.compression.applied).toBe(true);
    expect(presetOf(first.config).maxLines).toBe(7);
    const frame = first.result.frame!;
    for (const lines of [8, 9]) {
      const d = redrawAt(engine, raw, first, lines);
      expect(d.result.frame, `${lines} lines`).toEqual(frame);
    }
    // The frame of DF9 (12 lines times 1.32) was larger on both axes than the first map's frame now.
    const twelve = createEngine({ frames: false }).run(raw, at(12));
    const old = mapImageSize(twelve.layout, DEFAULT_CONFIG.render, twelve.reduced.report);
    expect(frame.width).toBeLessThan(Math.ceil(old.width * 1.32));
    expect(frame.height).toBeLessThan(Math.ceil(old.height * 1.32));
  });

  it('a new repository, or a new build of the same one, starts over from its own first map', () => {
    const engine = createEngine();
    const hono = loadFixture('honojs/hono');
    const first = firstDraw(engine, hono);
    const big = redrawAt(engine, hono, redrawAt(engine, hono, first, 4), 5);
    expect(big.frameBasis!.width).toBeGreaterThan(first.frameBasis!.width);
    // Built again: no basis, so the frame is the first map's again, not the grown one.
    expect(firstDraw(engine, hono).result.frame).toEqual(first.result.frame);
    const vite = loadFixture('vitejs/vite');
    const v = firstDraw(engine, vite);
    expect(v.result.frame).toEqual({ width: Math.ceil(ownOf(v).width * FRAME_MARGIN), height: Math.ceil(ownOf(v).height * FRAME_MARGIN) });
  });

  it('puts a smaller drawing in the middle of the frame and lets a larger one grow it', () => {
    const raw = loadFixture('honojs/hono');
    const r = createEngine({ frames: false }).run(raw, at(12));
    const own = mapImageSize(r.layout, DEFAULT_CONFIG.render, r.reduced.report);
    const bare = renderSvg(r.layout, DEFAULT_CONFIG.render, r.reduced.report, { hitAreas: false });
    const big = { width: own.width + 200, height: own.height + 120 };
    const framed = renderSvg(r.layout, DEFAULT_CONFIG.render, r.reduced.report, { hitAreas: false, frame: big });
    expect(sizeOf(bare)).toEqual(own);
    expect(sizeOf(framed)).toEqual(big);
    const a = bodyAt(bare);
    const b = bodyAt(framed);
    expect(b.x - a.x).toBeCloseTo(100, 6);
    expect(b.y - a.y).toBeCloseTo(60, 6);
    // A frame smaller than the drawing changes nothing.
    expect(renderSvg(r.layout, DEFAULT_CONFIG.render, r.reduced.report, { hitAreas: false, frame: { width: 10, height: 10 } })).toBe(bare);
  });

  it('Linear Town follows its drawing: no frame, and the basis it was given passes on unchanged', () => {
    const raw = loadFixture('expressjs/express');
    const engine = createEngine();
    const basis = { width: 3000, height: 2000 };
    for (const lines of [4, 12]) {
      const d = drawMap(engine, raw, at(lines, { layout: { strategy: 'linear' } }), undefined, basis);
      expect(d.result.frame).toBeNull();
      expect(sizeOf(d.result.svg)).toEqual(mapImageSize(d.result.layout, DEFAULT_CONFIG.render, d.result.reduced.report));
      expect(d.frameBasis).toBe(basis);
    }
  });

  it('growth snapshots keep their own size: no frame', () => {
    const layoutOf = createSeriesLayout(withConfig({}), false);
    const r = layoutOf(loadFixture('sindresorhus/ky'))!;
    expect(r.frame).toBeNull();
    expect(sizeOf(r.svg)).toEqual(mapImageSize(r.layout, DEFAULT_CONFIG.render, r.reduced.report));
  });
});

describe('map image frame on the screen (diff DF18, actions.ts)', () => {
  function memoryStore(start: AppState): Store {
    let state = start;
    return { get: () => state, set: (next) => (state = next) };
  }
  const collectionOf = (raw: RawGraph): Collection => ({ raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources });

  async function built(repo: string, store: Store, engine: Engine) {
    store.set(setRepoInput(store.get(), repo));
    const err = await build(store, { collect: async () => collectionOf(loadFixture(repo)), engine, frame: async () => {} });
    expect(err).toBeNull();
    return store.get().view!;
  }

  it('more lines grow the frame, fewer keep it, a theme change keeps it, a new build starts over; the download uses it', async () => {
    const engine = createEngine();
    const store = memoryStore(initialState('ko'));
    const first = (await built('honojs/hono', store, engine)).draw.result.frame!;
    expect(setCounts(store, engine, { maxLines: 4 })).toBeNull();
    const four = store.get().view!.draw;
    expect(four.result.frame).toEqual(grown(first, ownOf(four)));
    expect(four.result.frame!.width).toBeGreaterThan(first.width);
    expect(setCounts(store, engine, { maxLines: 8 })).toBeNull();
    expect(store.get().view!.draw.result.frame).toEqual(four.result.frame);
    expect(setLook(store, engine, { theme: 'night' })).toBeNull();
    expect(store.get().view!.draw.result.frame).toEqual(four.result.frame);
    // The map-only download (English, auto aspect) is the screen's image without its hover areas: the same size.
    const view = store.get().view!;
    const art = renderArt(artInput(view), { theme: 'paper', aspect: 'auto', poster: false, shareLink: null, lastCommit: null, lang: 'en' });
    expect(sizeOf(art)).toEqual(sizeOf(view.draw.result.svg));
    // 노선도 만들기 again: the first map's frame, not the grown one.
    expect((await built('honojs/hono', store, engine)).draw.result.frame).toEqual(first);
  });

  it('a scope toggle keeps the frame of the same repository (not a new repository)', async () => {
    const engine = createEngine();
    const store = memoryStore(initialState('ko'));
    const first = (await built('vitejs/vite', store, engine)).draw.result.frame!;
    // 9 lines draw vite taller than its first map: the frame grows, and back at 12 lines it stays grown.
    expect(setCounts(store, engine, { maxLines: 9 })).toBeNull();
    expect(setCounts(store, engine, { maxLines: 12 })).toBeNull();
    const view = store.get().view!;
    const frame = view.draw.result.frame!;
    expect(frame.height).toBeGreaterThan(first.height);
    const raw = loadFixture('vitejs/vite');
    // A rebuilt graph object for the same repository, as fetchMoreRepository returns.
    const more = async (prev: Collection) => ({ ...prev, raw: { ...raw, files: [...raw.files] } });
    await toggleScope(store, { engine, collectMore: more }, { includeTests: true });
    const after = store.get().view!;
    expect(after.collection.raw).not.toBe(view.collection.raw);
    expect(after.draw.result.frame).toEqual(grown(frame, ownOf(after.draw)));
  });
});
