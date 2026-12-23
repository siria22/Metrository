// S22: the strip of imaginary maps. Five synthetic repositories whose drawn maps score G near 5, 10, 20, 40 and 80,
// drawn by the engine (M3) and the strip-card renderer (M5) at build time and kept in M9 as static SVG strings.
// PRD R20, R30, AC3-2 (S22 part); SYSTEM §1 StripArt, §3-2, §4-6 v3, §4-10; OPEN YT-17; CASES E-4c, E-4h, I-1n.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { STRIP_FILE, STRIP_RECIPES, STRIP_TARGETS, buildStrip, stripModuleText, type BuiltCard } from '../scripts/strip/build';
import { STRIP_G, STRIP_SLOTS, fillStrip, stripArt } from '../src/design/strip';
import { STRIP_TEMPLATES } from '../src/design/strip-art';
import { tokens } from '../src/design/tokens';
import { complexityParts, gScore, repositoryComplexity, stripPosition } from '../src/identity';
import { createEngine } from '../src/pipeline/engine';
import { LINE_COLORS, THEMES } from '../src/render/render';
import { STRIP_CARD, STRIP_PAD, renderStripCard } from '../src/render/strip';
import { loadFixture } from './fixtures';

const COLOR_LITERAL = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\brgba?\(|\bhsla?\(/;
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const count = (svg: string, tag: string) => svg.split(`<${tag} `).length - 1;
/** Every value of a colour attribute in an SVG string. */
const colours = (svg: string) => [...svg.matchAll(/\b(?:fill|stroke)="([^"]*)"/g)].map((m) => m[1]).filter((v) => v !== 'none');

let built: BuiltCard[];
beforeAll(() => {
  built = buildStrip();
}, 60000);

describe('five cards near G 5, 10, 20, 40, 80 (OPEN YT-17)', () => {
  it('has the five targets, evenly spaced on a log scale', () => {
    expect(STRIP_TARGETS).toEqual([5, 10, 20, 40, 80]);
    expect(STRIP_RECIPES.map((r) => r.target)).toEqual([...STRIP_TARGETS]);
  });

  it('draws each card from a synthetic repository whose drawn map scores within 2% of its target', () => {
    expect(built).toHaveLength(5);
    built.forEach((c, i) => expect(Math.abs(Math.log(c.g / STRIP_TARGETS[i])), `card ${i + 1} G ${c.g}`).toBeLessThan(0.02));
  });

  it("gives each card the G of the map it draws, counted the way a repository's G is (SYSTEM §4-10)", () => {
    for (const c of built) {
      expect(c.parts).toEqual(complexityParts(c.layout.network));
      expect(c.g).toBe(gScore(c.parts));
      expect(c.parts.P, `${c.recipe.kind}: one connected map`).toBe(1);
    }
  });

  it('rises left to right: G, stations, lines and line pairs, drawn stations and lines all grow card by card (CASES E-4h)', () => {
    const rising = (xs: number[]) => xs.every((x, i) => i === 0 || x > xs[i - 1]);
    expect(rising(built.map((c) => c.g))).toBe(true);
    for (const k of ['S', 'L', 'K'] as const) expect(rising(built.map((c) => c.parts[k])), k).toBe(true);
    expect(rising(built.map((c) => count(c.svg, 'circle')))).toBe(true);
    expect(rising(built.map((c) => count(c.svg, 'path')))).toBe(true);
  });
});

describe('the stored strip matches a fresh build (OPEN YT-17)', () => {
  it('rebuilds src/design/strip-art.ts byte for byte', () => {
    expect(lf(readFileSync(fileURLToPath(STRIP_FILE), 'utf8'))).toBe(stripModuleText(built));
  });

  it('stores each card G and drawing as built, and STRIP_G in card order', () => {
    expect(STRIP_TEMPLATES).toHaveLength(5);
    STRIP_TEMPLATES.forEach((t, i) => expect({ g: t.g, parts: t.parts, svg: t.svg }).toEqual({ g: built[i].g, parts: built[i].parts, svg: built[i].svg }));
    expect(STRIP_G).toEqual(built.map((c) => c.g));
  });

  it('is frozen: no screen can change a card', () => {
    expect(Object.isFrozen(STRIP_TEMPLATES)).toBe(true);
    expect(STRIP_TEMPLATES.every((t) => Object.isFrozen(t) && Object.isFrozen(t.parts))).toBe(true);
    expect(Object.isFrozen(STRIP_G)).toBe(true);
  });
});

describe('a card is a small map without words (SYSTEM §4-6 v3)', () => {
  it(`is a ${STRIP_CARD.width} × ${STRIP_CARD.height} SVG (Figma 153:1876 card) with a rounded background first`, () => {
    for (const t of STRIP_TEMPLATES) {
      expect(t.svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="132" height="72" viewBox="0 0 132 72"><rect width="132" height="72" rx="3" fill="{bg}"/>`)).toBe(true);
      expect(t.svg.endsWith('</svg>')).toBe(true);
    }
  });

  it('holds no text, title or description, and no character data at all, stored or freshly drawn', () => {
    for (const svg of [...STRIP_TEMPLATES, ...built].map((c) => c.svg)) {
      expect(svg).not.toMatch(/<(text|tspan|title|desc|foreignObject)\b/);
      expect(svg).not.toMatch(/>[^<]+</);
    }
  });

  it('keeps every station inside the pad', () => {
    for (const t of STRIP_TEMPLATES) {
      const xs = [...t.svg.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
      expect(xs.length).toBe(count(t.svg, 'circle'));
      for (const [x, y] of xs) {
        expect(x).toBeGreaterThanOrEqual(STRIP_PAD - 0.05);
        expect(x).toBeLessThanOrEqual(STRIP_CARD.width - STRIP_PAD + 0.05);
        expect(y).toBeGreaterThanOrEqual(STRIP_PAD - 0.05);
        expect(y).toBeLessThanOrEqual(STRIP_CARD.height - STRIP_PAD + 0.05);
      }
    }
  });
});

describe('colours come from the token file (M9, v2 AC7-2)', () => {
  const slots = new Set([...Object.values(STRIP_SLOTS.theme), ...STRIP_SLOTS.lines]);

  it('stores colour slots, never a colour value', () => {
    for (const t of STRIP_TEMPLATES) {
      expect(t.svg).not.toMatch(COLOR_LITERAL);
      for (const c of colours(t.svg)) expect(slots.has(c), c).toBe(true);
    }
  });

  it('fills the slots with the paper or the night map theme and its line set', () => {
    const paper = new Set([...Object.values(tokens.palette.map.paper), ...tokens.palette.lines]);
    const night = new Set([...Object.values(tokens.palette.map.night), ...tokens.palette.nightLines]);
    for (const t of STRIP_TEMPLATES) {
      const p = fillStrip(t.svg, 'paper');
      const n = fillStrip(t.svg, 'night');
      expect(p).not.toMatch(/[{}]/);
      expect(n).not.toMatch(/[{}]/);
      for (const c of colours(p)) expect(paper.has(c), c).toBe(true);
      for (const c of colours(n)) expect(night.has(c), c).toBe(true);
    }
  });

  it('fills to the very string the renderer draws with the theme itself', () => {
    for (const c of built) {
      expect(fillStrip(c.svg, 'paper')).toBe(renderStripCard(c.layout, { theme: THEMES.paper, lines: LINE_COLORS }));
      expect(fillStrip(c.svg, 'night')).toBe(renderStripCard(c.layout, { theme: THEMES.night, lines: tokens.palette.nightLines }));
    }
  });

  it('refuses a slot the token file does not have', () => {
    expect(() => fillStrip('<rect fill="{gold}"/>')).toThrow(RangeError);
    expect(() => fillStrip('<rect fill="{line12}"/>')).toThrow(RangeError);
  });

  it('gives the screen and the poster five filled cards, paper by default', () => {
    const art = stripArt();
    expect(art.map((c) => c.g)).toEqual([...STRIP_G]);
    expect(art.map((c) => c.svg)).toEqual(STRIP_TEMPLATES.map((t) => fillStrip(t.svg, 'paper')));
    expect(stripArt('night').map((c) => c.svg)).toEqual(STRIP_TEMPLATES.map((t) => fillStrip(t.svg, 'night')));
  });
});

describe('STRIP_G places a repository on the strip (SYSTEM §4-10, S20 RC21)', () => {
  it('runs from the first card at 0 to the last at 1, the middle card near the middle', () => {
    expect(stripPosition(STRIP_G[0], STRIP_G)).toBe(0);
    expect(stripPosition(STRIP_G[4], STRIP_G)).toBe(1);
    expect(stripPosition(STRIP_G[2], STRIP_G)).toBeCloseTo(0.5, 2);
  });

  it('puts the fixtures between the cards their G falls between', () => {
    const engine = createEngine();
    const at = (repo: string) => repositoryComplexity(engine, loadFixture(repo), STRIP_G);
    // ky 7.676 between the 5 and the 10 card; hono 49.578 (diff DF30, uncapped) between the 40 and the 80 card;
    // express 3.275 below the first.
    const ky = at('sindresorhus/ky');
    expect(ky.position).toBeGreaterThan(0);
    expect(ky.position).toBeLessThan(0.25);
    const hono = at('honojs/hono');
    expect(hono.position).toBeGreaterThan(0.75);
    expect(hono.position).toBeLessThan(1);
    expect(at('expressjs/express').position).toBe(0);
  });
});
