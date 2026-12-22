// S18: dark tokens (R31, AC7-2), first-screen example maps (AC7-4), screen language (R27, AC7-3, OPEN YT-7),
// two-finger zoom on the map (OPEN D6). Layout at 360px and the zoom gesture in a real browser: tests/browser/s18.slow.ts.
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { cssDeclarations, themeCss, tokens } from '../src/design/tokens';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { EXAMPLE_INTERVAL_MS, EXAMPLES, nextExample, startRotation } from '../src/ui/examples';
import { initialState, localeOf, mapConfig, mapReady, setLocale, viewOf } from '../src/ui/state';
import type { Collection } from '../src/ui/collect';
import { clampZoom, drag, MAX_ZOOM, NO_ZOOM, pinch } from '../src/ui/zoom';
import { FIXTURE_REPOS, loadFixture } from './fixtures';

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const asset = (name: string) => fileURLToPath(new URL(`../src/ui/assets/${name}.svg`, import.meta.url));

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

describe('first-screen example maps (SC1.7, AC7-4)', () => {
  it('shows the four CC2 fixtures, one every five seconds, in a loop', () => {
    expect(EXAMPLES.map((e) => e.repo).sort()).toEqual([...FIXTURE_REPOS].sort());
    expect(EXAMPLE_INTERVAL_MS).toBe(5000);
    expect([0, 1, 2, 3].map(nextExample)).toEqual([1, 2, 3, 0]);
  });

  it('advances on each five-second tick only while the slot is on screen', () => {
    let tick: () => void = () => {};
    let every = 0;
    const shown: number[] = [];
    let active = true;
    const current = startRotation((i) => shown.push(i), () => active, {
      setInterval: (fn, ms) => {
        tick = fn;
        every = ms;
        return 1;
      },
    });
    expect(every).toBe(5000);
    expect(current()).toBe(0);
    tick();
    tick();
    active = false;
    tick();
    active = true;
    tick();
    tick();
    expect(shown).toEqual([1, 2, 3, 0]);
    expect(current()).toBe(0);
  });

  it('ships each example as a static SVG drawn from the fixture, in English, with no outside reference', () => {
    for (const ex of EXAMPLES) {
      const file = asset(ex.asset);
      const svg = readFileSync(file, 'utf8');
      expect(svg.startsWith('<svg'), ex.repo).toBe(true);
      expect(svg, ex.repo).toContain(ex.repo);
      expect(svg.match(/<circle class="st/g)?.length ?? 0, ex.repo).toBeGreaterThan(5);
      expect(HANGUL.test(svg), ex.repo).toBe(false);
      expect(svg, ex.repo).not.toMatch(/<script|<image|href="http/);
      expect(statSync(file).size, ex.repo).toBeLessThan(64 * 1024);
    }
  });

  it('matches what the map screen would draw for the fixture (station count)', () => {
    const engine = createEngine();
    const ex = EXAMPLES[0];
    const fresh = drawMap(engine, loadFixture(ex.repo), mapConfig()).result.svg;
    const count = (s: string) => s.match(/<circle class="st/g)?.length ?? 0;
    expect(count(readFileSync(asset(ex.asset), 'utf8'))).toBe(count(fresh));
  });

  it('names the slot in both screen languages', () => {
    expect(screenCopy.ko.example.title).toBe('예시 노선도');
    expect(screenCopy.en.example.title).toBe('Example maps');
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
