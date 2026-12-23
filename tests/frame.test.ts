// diff DF9: the map image keeps a frame per repository, the image at the default line count (12) enlarged by
// FRAME_MARGIN, so changing the line count does not resize the image. A smaller drawing sits in the middle of the
// frame; only a larger one grows it. Linear Town and growth snapshots keep their drawing's size.
import { describe, expect, it } from 'vitest';
import { createSeriesLayout } from '../src/growth';
import { DEFAULT_CONFIG, withConfig } from '../src/ir/config';
import { createEngine } from '../src/pipeline/engine';
import { FRAME_MARGIN, mapFrame, mapImageSize, renderSvg } from '../src/render/render';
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

describe('map image frame (diff DF9)', () => {
  it('keeps the margin inside 1.25 to 1.35', () => {
    expect(FRAME_MARGIN).toBeGreaterThanOrEqual(1.25);
    expect(FRAME_MARGIN).toBeLessThanOrEqual(1.35);
  });

  for (const repo of FIXTURE_REPOS) {
    it(`${repo}: the frame is the 12-line image times the margin, and every line count from 4 to 16 keeps that size`, () => {
      const raw = loadFixture(repo);
      const engine = createEngine();
      const plain = createEngine({ frames: false });
      const twelve = plain.run(raw, at(DEFAULT_CONFIG.clustering.maxLines));
      const own = mapImageSize(twelve.layout, DEFAULT_CONFIG.render, twelve.reduced.report);
      const frame = { width: Math.ceil(own.width * FRAME_MARGIN), height: Math.ceil(own.height * FRAME_MARGIN) };
      expect(mapFrame(twelve.layout, DEFAULT_CONFIG.render, twelve.reduced.report)).toEqual(frame);
      for (let lines = 4; lines <= 16; lines++) {
        const r = engine.run(raw, at(lines));
        expect(r.frame, `${lines} lines`).toEqual(frame);
        const natural = mapImageSize(r.layout, DEFAULT_CONFIG.render, r.reduced.report);
        const size = sizeOf(r.svg);
        // Content inside the frame keeps the frame's size; content past it grows the image only that far.
        expect(size, `${lines} lines`).toEqual({ width: Math.max(frame.width, natural.width), height: Math.max(frame.height, natural.height) });
        expect(natural.width, `${lines} lines`).toBeLessThanOrEqual(frame.width);
        expect(natural.height, `${lines} lines`).toBeLessThanOrEqual(frame.height);
        expect(sizeOf(r.svg), `${lines} lines`).toEqual(frame);
      }
    });
  }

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

  it('makes the frame once per repository and settings: a line count change reuses it, a station count change makes a new one', () => {
    const raw = loadFixture('vitejs/vite');
    const engine = createEngine();
    const a = engine.run(raw, at(8));
    const b = engine.run(raw, at(15));
    expect(b.frame).toBe(a.frame);
    const fewer = engine.run(raw, at(8, { selection: { maxStations: 40 } }));
    expect(fewer.frame).not.toEqual(a.frame);
    // Back to the first settings: the kept frame, not a new one.
    expect(engine.run(raw, at(4)).frame).toBe(a.frame);
  });

  it('Linear Town follows its drawing: no frame, the image at the drawing size', () => {
    const raw = loadFixture('expressjs/express');
    const engine = createEngine();
    for (const lines of [4, 12]) {
      const r = engine.run(raw, at(lines, { layout: { strategy: 'linear' } }));
      expect(r.frame).toBeNull();
      expect(sizeOf(r.svg)).toEqual(mapImageSize(r.layout, DEFAULT_CONFIG.render, r.reduced.report));
    }
  });

  it('growth snapshots keep their own size: no frame', () => {
    const layoutOf = createSeriesLayout(withConfig({}), false);
    const r = layoutOf(loadFixture('sindresorhus/ky'))!;
    expect(r.frame).toBeNull();
    expect(sizeOf(r.svg)).toEqual(mapImageSize(r.layout, DEFAULT_CONFIG.render, r.reduced.report));
  });
});
