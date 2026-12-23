// S18: dark tokens (R31, AC7-2), screen language (R27, AC7-3, OPEN YT-7), two-finger zoom on the map (OPEN D6).
// Layout at 360px and the zoom gesture in a real browser: tests/browser/s18.slow.ts. The first-screen example maps
// of S18 (v2 AC7-4) were replaced in v3 S26 (AC1-4, AC1-5): tests/s26.test.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { cssDeclarations, themeCss, tokens } from '../src/design/tokens';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { initialState, localeOf, mapConfig, mapReady, setLocale, viewOf } from '../src/ui/state';
import type { Collection } from '../src/ui/collect';
import { clampZoom, fitZoom, frameOf, MAX_ZOOM, pan, pinch, pointAt, viewBoxOf, zoomAt, ZOOM_STEP } from '../src/ui/zoom';
import { loadFixture } from './fixtures';


describe('dark screen tokens (R31, AC7-2)', () => {
  const css = themeCss();
  const at = css.indexOf('@media (prefers-color-scheme: dark)');
  const lightPart = css.slice(0, at);
  const darkPart = css.slice(at);

  it('puts the light set on :root and the dark set only inside prefers-color-scheme: dark', () => {
    expect(at).toBeGreaterThan(0);
    expect(css.match(/@media/g)).toHaveLength(1);
    for (const line of cssDeclarations(tokens.light).split('\n')) expect(lightPart).toContain(line);
    for (const line of cssDeclarations(tokens.dark).split('\n')) expect(darkPart).toContain(line);
  });

  it('uses no dark-only value outside the dark block', () => {
    const lightValues = new Set(Object.values(tokens.light).map(String));
    const darkOnly = Object.values(tokens.dark)
      .map(String)
      .filter((v) => !lightValues.has(v) && v.startsWith('#'));
    expect(darkOnly.length).toBeGreaterThan(10);
    for (const v of darkOnly) expect(lightPart, v).not.toContain(v);
  });

  it('gives style B: card radius 6, spacing at three quarters (IA rule 「색 모드」)', () => {
    expect(darkPart).toContain('--radius-card: 6px;');
    expect(lightPart).toContain('--radius-card: 10px;');
    expect(darkPart).toContain('--space-4: 12px;');
    expect(darkPart).toContain('--color-bg-canvas: #0D0E16;');
  });

  it('switches the browser colour scheme in the stylesheet, with no switch button in screen copy', () => {
    const style = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8');
    expect(style).toMatch(/@media \(prefers-color-scheme: dark\)\s*{\s*:root\s*{\s*color-scheme: dark;/);
    const keys = JSON.stringify(Object.keys(screenCopy.ko));
    expect(keys).not.toMatch(/theme|dark/i);
  });

  it('keeps the stylesheet balanced, so the narrow-width and dark blocks are not swallowed by an open rule', () => {
    const style = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    let depth = 0;
    for (const ch of style) {
      if (ch === '{') depth++;
      if (ch === '}') depth--;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
    expect(style).toMatch(/@media \(max-width: 1023px\)/);
  });
});

describe('screen language (R27, AC7-3, OPEN YT-7)', () => {
  it('starts from the browser language: Korean for ko*, English otherwise', () => {
    expect(localeOf('ko-KR')).toBe('ko');
    expect(localeOf('KO')).toBe('ko');
    expect(localeOf('en-US')).toBe('en');
    expect(localeOf('ja')).toBe('en');
    expect(localeOf(undefined)).toBe('en');
  });

  it('switching to English keeps the map: the same view and the same SVG string', () => {
    const ky = loadFixture('sindresorhus/ky');
    const collection: Collection = { raw: ky, stats: {} as Collection['stats'], repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as Collection['sources'] };
    const view = viewOf(collection, drawMap(createEngine(), ky, mapConfig()));
    const ko = mapReady(initialState('ko'), view);
    const svgBefore = ko.view!.draw.result.svg;
    const en = setLocale(ko, 'en');
    expect(en.locale).toBe('en');
    expect(en.view).toBe(ko.view);
    expect(en.view!.draw.result.svg).toBe(svgBefore);
    expect({ ...en, locale: 'ko' }).toEqual(ko);
  });
});

describe('zoom and pan on the map (OPEN D6, DF2): the displayed SVG viewBox', () => {
  // A 600 x 520 map in a 300 x 260 box: fitted at 0.5 px per map unit, no empty band.
  const F = { x: 0, y: 0, w: 600, h: 520 };
  const B = { w: 300, h: 260 };
  const fit = fitZoom(F);
  const p = (x: number, y: number) => ({ x, y });
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  };

  it('starts fitted: scale 1 around the middle, and keeps the map\'s own viewBox', () => {
    expect(fit).toEqual({ s: 1, cx: 300, cy: 260 });
    expect(viewBoxOf(fit, F, B)).toBeNull();
    expect(frameOf('0 0 600 520', 0, 0)).toEqual(F);
    expect(frameOf(null, 640, 480)).toEqual({ x: 0, y: 0, w: 640, h: 480 });
  });

  it('spreading two fingers to twice the distance doubles the scale; the map point under their midpoint stays', () => {
    const from: [{ x: number; y: number }, { x: number; y: number }] = [p(40, 60), p(80, 60)];
    const z = pinch(fit, from, [p(20, 60), p(100, 60)], F, B);
    expect(z.s).toBeCloseTo(2);
    near(pointAt(z, F, B, p(60, 60)), pointAt(fit, F, B, p(60, 60)));
    expect(z).toEqual({ s: 2, cx: 210, cy: 190 });
  });

  it('never zooms out past the fitted map, nor in past eight times', () => {
    expect(MAX_ZOOM).toBe(8);
    expect(pinch(fit, [p(100, 100), p(200, 100)], [p(140, 100), p(160, 100)], F, B)).toEqual(fit);
    expect(pinch(fit, [p(149, 100), p(151, 100)], [p(0, 100), p(300, 100)], F, B).s).toBe(MAX_ZOOM);
    let z = fit;
    for (let i = 0; i < 10; i++) z = zoomAt(z, ZOOM_STEP, p(150, 130), F, B);
    expect(z.s).toBe(MAX_ZOOM);
    for (let i = 0; i < 10; i++) z = zoomAt(z, 1 / ZOOM_STEP, p(150, 130), F, B);
    expect(z).toEqual(fit);
  });

  it('a Ctrl or ⌘ wheel notch zooms around the pointer, a button around the middle', () => {
    const z = zoomAt(fit, 1.22, p(40, 200), F, B);
    expect(z.s).toBeCloseTo(1.22);
    near(pointAt(z, F, B, p(40, 200)), pointAt(fit, F, B, p(40, 200)));
    expect(zoomAt(fit, ZOOM_STEP, p(150, 130), F, B)).toEqual({ s: ZOOM_STEP, cx: 300, cy: 260 });
  });

  it('pans the zoomed map with a drag and stops at its edges; at scale 1 nothing moves', () => {
    const z = { s: 2, cx: 300, cy: 260 };
    expect(pan(z, p(100, 100), p(130, 90), F, B)).toEqual({ s: 2, cx: 270, cy: 270 });
    expect(pan(z, p(100, 100), p(400, 400), F, B)).toEqual({ s: 2, cx: 150, cy: 130 });
    expect(pan(z, p(100, 100), p(-400, -400), F, B)).toEqual({ s: 2, cx: 450, cy: 390 });
    expect(pan(fit, p(100, 100), p(130, 90), F, B)).toEqual(fit);
    expect(viewBoxOf(z, F, B)).toBe('150 130 300 260');
  });

  it('fills the box when zoomed and never shows past the map, even with an empty band at the fitted size', () => {
    // A wide 1200 x 520 map in the same box: fitted at 0.25 px per unit, an empty band above and below.
    const wide = { x: 0, y: 0, w: 1200, h: 520 };
    const z = pan({ s: 2, cx: 600, cy: 260 }, p(0, 0), p(-900, -900), wide, B);
    // At twice the fit the box shows 600 x 520 units: the full height, centred, and the right edge of the map.
    expect(viewBoxOf(z, wide, B)).toBe('600 0 600 520');
    const box = viewBoxOf(pan({ s: 4, cx: 600, cy: 260 }, p(0, 0), p(900, 900), wide, B), wide, B)!.split(' ').map(Number);
    expect(box).toEqual([0, 0, 300, 260]);
  });

  it('snaps back to the fitted map at scale 1', () => {
    expect(clampZoom({ s: 1, cx: 20, cy: 5 }, F, B)).toEqual(fit);
  });
});
