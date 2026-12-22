import { describe, expect, it } from 'vitest';
import { POSTER_PNG, pngBlob, pngPlan, svgBlob, svgSize, type PngEnv } from '../src/export';

const svgOf = (w: number | string, h: number | string, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"${extra}><rect width="${w}" height="${h}" fill="#fff"/><text x="10" y="20">Type</text></svg>`;

describe('M7 svgSize', () => {
  it('reads width and height of the root svg element, not of inner elements', () => {
    expect(svgSize(svgOf(1200, 1800))).toEqual({ width: 1200, height: 1800 });
    expect(svgSize(`<?xml version="1.0"?>\n${svgOf(853.5, 640)}`)).toEqual({ width: 853.5, height: 640 });
  });

  it('falls back to the viewBox when width or height is missing', () => {
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="9" height="9"/></svg>')).toEqual({ width: 400, height: 600 });
  });

  it('rejects a string without a sized svg root', () => {
    expect(() => svgSize('<div></div>')).toThrow();
    expect(() => svgSize('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toThrow();
  });
});

describe('M7 pngPlan', () => {
  it('poster on: canvas is 2400x3600 and the 2:3 artwork fills it', () => {
    for (const [w, h] of [
      [1200, 1800],
      [800, 1200],
      [1600, 2400],
    ]) {
      const p = pngPlan(svgOf(w, h), { poster: true });
      expect(p.canvas).toEqual({ width: 2400, height: 3600 });
      expect(p.canvas.width * 3).toBe(p.canvas.height * 2);
      expect(p.draw).toEqual({ x: 0, y: 0, width: 2400, height: 3600 });
    }
    expect(POSTER_PNG).toEqual({ width: 2400, height: 3600 });
  });

  it('poster on with an artwork that is not 2:3: canvas stays 2400x3600 and the artwork is centred without stretching', () => {
    const p = pngPlan(svgOf(1200, 1200), { poster: true });
    expect(p.canvas).toEqual({ width: 2400, height: 3600 });
    expect(p.draw.width / p.draw.height).toBeCloseTo(1, 9);
    expect(p.draw).toEqual({ x: 0, y: 600, width: 2400, height: 2400 });
  });

  it('poster off: PNG is twice the SVG width and height, so the aspect is the chosen map aspect', () => {
    const cases: [number, number][] = [
      [1200, 800], // landscape
      [900, 900], // square
      [1043, 761], // auto
    ];
    for (const [w, h] of cases) {
      const p = pngPlan(svgOf(w, h), { poster: false });
      expect(p.canvas).toEqual({ width: 2 * w, height: 2 * h });
      expect(p.canvas.width * h).toBe(p.canvas.height * w);
      expect(p.draw).toEqual({ x: 0, y: 0, width: 2 * w, height: 2 * h });
    }
  });

  it('poster off with fractional SVG size rounds the canvas to whole pixels', () => {
    const p = pngPlan(svgOf(853.5, 640.25), { poster: false });
    expect(p.canvas).toEqual({ width: 1707, height: 1281 });
  });
});

/** A fake browser that records what the PNG path asks of it. */
function fakeEnv(opts: { failLoad?: boolean; nullBlob?: boolean } = {}) {
  const log = {
    urls: [] as string[],
    revoked: [] as string[],
    imgSrc: '',
    canvas: { width: 0, height: 0 },
    draws: [] as number[][],
    toBlobType: '',
    blobText: '',
  };
  let n = 0;
  const env: PngEnv = {
    createObjectURL: (b) => {
      const url = `blob:http://localhost/${++n}`;
      log.urls.push(url);
      void b.text().then((t) => (log.blobText = t));
      return url;
    },
    revokeObjectURL: (u) => void log.revoked.push(u),
    loadImage: async (src) => {
      log.imgSrc = src;
      if (opts.failLoad) throw new Error('image');
      return { tag: 'img' } as unknown as CanvasImageSource;
    },
    createCanvas: (w, h) => {
      log.canvas = { width: w, height: h };
      return {
        getContext: () => ({ drawImage: (_img: unknown, ...a: number[]) => void log.draws.push(a) }),
        toBlob: (cb: (b: Blob | null) => void, type?: string) => {
          log.toBlobType = type ?? '';
          cb(opts.nullBlob ? null : new Blob(['png'], { type: 'image/png' }));
        },
      };
    },
  };
  return { env, log };
}

describe('M7 pngBlob (fake browser)', () => {
  it('draws a same-page blob URL image onto a 2400x3600 canvas for a poster and returns a PNG blob', async () => {
    const svg = svgOf(1200, 1800);
    const { env, log } = fakeEnv();
    const blob = await pngBlob(svg, { poster: true }, env);
    expect(blob.type).toBe('image/png');
    expect(log.imgSrc).toBe(log.urls[0]);
    expect(log.imgSrc.startsWith('blob:')).toBe(true);
    expect(log.canvas).toEqual({ width: 2400, height: 3600 });
    expect(log.draws).toEqual([[0, 0, 2400, 3600]]);
    expect(log.toBlobType).toBe('image/png');
    expect(log.revoked).toEqual(log.urls);
    await Promise.resolve();
    expect(log.blobText).toBe(svg);
  });

  it('uses twice the SVG size when the poster is off', async () => {
    const { env, log } = fakeEnv();
    await pngBlob(svgOf(1200, 800), { poster: false }, env);
    expect(log.canvas).toEqual({ width: 2400, height: 1600 });
    expect(log.draws).toEqual([[0, 0, 2400, 1600]]);
  });

  it('releases the blob URL and rejects when the image fails to load or toBlob gives nothing', async () => {
    const a = fakeEnv({ failLoad: true });
    await expect(pngBlob(svgOf(10, 15), { poster: true }, a.env)).rejects.toThrow();
    expect(a.log.revoked).toEqual(a.log.urls);
    const b = fakeEnv({ nullBlob: true });
    await expect(pngBlob(svgOf(10, 15), { poster: true }, b.env)).rejects.toThrow();
  });
});

describe('M7 svgBlob', () => {
  it('downloads the SVG string as is', async () => {
    const svg = svgOf(1200, 1800);
    const b = svgBlob(svg);
    expect(b.type).toBe('image/svg+xml');
    expect(await b.text()).toBe(svg);
  });
});
