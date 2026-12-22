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
import { clampZoom, drag, MAX_ZOOM, NO_ZOOM, pinch } from '../src/ui/zoom';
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

describe('two-finger zoom and drag on the map (OPEN D6)', () => {
  const W = 300;
  const H = 260;
  const p = (x: number, y: number) => ({ x, y });

  it('spreading two fingers to twice the distance doubles the scale around their midpoint', () => {
    const z = pinch(NO_ZOOM, [p(100, 130), p(200, 130)], [p(50, 130), p(250, 130)], W, H);
    expect(z.s).toBeCloseTo(2);
    // The map point under the midpoint (150, 130) stays there: 150 = x + 150 * 2.
    expect(z.x).toBeCloseTo(-150);
    expect(z.y).toBeCloseTo(-130);
  });

  it('never zooms out past the fitted map, nor in past the maximum', () => {
    expect(pinch(NO_ZOOM, [p(100, 100), p(200, 100)], [p(140, 100), p(160, 100)], W, H)).toEqual(NO_ZOOM);
    expect(pinch(NO_ZOOM, [p(149, 100), p(151, 100)], [p(0, 100), p(300, 100)], W, H).s).toBe(MAX_ZOOM);
  });

  it('drags the zoomed map with one finger and stops at its edges; at scale 1 nothing moves', () => {
    const z = { x: -150, y: -130, s: 2 };
    expect(drag(z, p(100, 100), p(130, 90), W, H)).toEqual({ x: -120, y: -140, s: 2 });
    expect(drag(z, p(100, 100), p(400, 400), W, H)).toEqual({ x: 0, y: 0, s: 2 });
    expect(drag(z, p(100, 100), p(-400, -400), W, H)).toEqual({ x: -300, y: -260, s: 2 });
    expect(drag(NO_ZOOM, p(100, 100), p(130, 90), W, H)).toEqual(NO_ZOOM);
  });

  it('snaps back to no zoom at scale 1', () => {
    expect(clampZoom({ x: -20, y: -5, s: 1 }, W, H)).toEqual(NO_ZOOM);
  });
});
