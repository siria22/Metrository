import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { copy, imageCopy, screenCopy } from '../src/design/copy';
import { DEFAULT_PRESET_ID, PRESETS, presetById } from '../src/design/presets';
import { cssDeclarations, cssVarName, textStyles, tokens } from '../src/design/tokens';
import { DEFAULT_CONFIG } from '../src/ir/config';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const COLOR_LITERAL = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\brgba?\(|\bhsla?\(/g;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

type Tree = { [k: string]: unknown };

/** Every leaf of a copy tree as [dotted path, value]. */
function leaves(tree: Tree, prefix = ''): [string, unknown][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v !== null && typeof v === 'object' ? leaves(v as Tree, path) : [[path, v] as [string, unknown]];
  });
}

/** Shape of a leaf: strings and objects by kind, functions by kind and parameter count. */
const shape = (v: unknown) => (typeof v === 'function' ? `function/${v.length}` : typeof v);

/** Arguments to call each copy function with. Every function in the copy trees must have a row. */
const SAMPLES: Record<string, unknown[][]> = {
  'status.files': [[120, 201]],
  'status.done': [[48, 7], [1, 1]],
  'status.capped': [[1], [1500]],
  'errors.conflict': [[['src/a.ts', 'src/b.ts']]],
  'errors.unknown-file': [[['src/a.ts']]],
  'errors.pinned-over-budget': [[12]],
  'errors.minimum-over-budget': [[24]],
  'report.pairsValue': [[3, 4]],
  'report.archetypeValue': [
    ['Unclassified', null, null, 'Modular Metropolis'],
    ['Hub City', 'Hub City', null, 'Hub City'],
    ['Hub City + Loop Network', 'Hub City', 'Loop Network', 'Hub City'],
  ],
  'report.urbanValue': [['Single City']],
  'report.scaleValue': [['Town']],
  'report.ncsValue': [[63.4]],
  'report.cyclesValue': [[0, 0], [2, 5]],
  identity: [['Hub City', 'Single City', 'Town']],
  nearestType: [['Modular Metropolis', 17], ['Grid City', 43.4]],
  weakMatch: [['Loop Network']],
  lineName: [['src/pipeline', 0], ['src/pipeline', 2]],
  stats: [[201, 48, 7], [1, 1, 1]],
  lastCommit: [['2026-12-19']],
  complexityValue: [[63]],
};

/** Every string a copy tree can produce: plain strings and each function called with its samples. */
function texts(tree: Tree): [string, string][] {
  return leaves(tree).flatMap(([path, v]) => {
    if (typeof v === 'string') return [[path, v] as [string, string]];
    if (typeof v !== 'function') return [];
    const rows = SAMPLES[path];
    if (!rows) throw new Error(`no SAMPLES row for copy function ${path}`);
    return rows.map((args) => [path, String((v as (...a: unknown[]) => unknown)(...args))] as [string, string]);
  });
}

describe('design tokens (M9, AC7-2 part)', () => {
  const lightKeys = Object.keys(tokens.light);

  it('holds the 40 variables of the Figma collection, the same keys in light and dark', () => {
    expect(lightKeys).toHaveLength(40);
    expect(Object.keys(tokens.dark)).toEqual(lightKeys);
    for (const k of lightKeys) expect(shape(tokens.dark[k as keyof typeof tokens.dark]), k).toBe(shape(tokens.light[k as keyof typeof tokens.light]));
  });

  it('names follow the Figma groups: colours are #RRGGBB, radius and space are px numbers', () => {
    for (const set of [tokens.light, tokens.dark]) {
      for (const [k, v] of Object.entries(set)) {
        if (k.startsWith('color/')) expect(v, k).toMatch(/^#[0-9A-F]{6}$/);
        else {
          expect(k, k).toMatch(/^(radius|space)\//);
          expect(typeof v, k).toBe('number');
          expect(v as number, k).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('spells CSS custom properties from the Figma names', () => {
    expect(cssVarName('space/4')).toBe('--space-4');
    expect(cssVarName('space/0-5')).toBe('--space-0-5');
    expect(cssVarName('color/text/on-primary/default')).toBe('--color-text-on-primary-default');
    const css = cssDeclarations(tokens.light).split('\n');
    expect(css).toHaveLength(40);
    expect(css).toContain('--space-4: 16px;');
    expect(css).toContain('--color-bg-canvas: #F9FAFC;');
    expect(cssDeclarations(tokens.dark).split('\n')).toContain('--radius-card: 6px;');
  });

  it('keeps the eight UI text styles', () => {
    expect(Object.keys(textStyles)).toHaveLength(8);
    for (const [name, s] of Object.entries(textStyles)) {
      expect(name).toMatch(/^UI\//);
      expect(s.size).toBeGreaterThan(0);
      expect(s.lineHeight).toBeGreaterThan(1);
    }
  });

  it('holds the map palette: 12 line colours and two map themes with the same keys', () => {
    expect(tokens.palette.lines).toHaveLength(12);
    for (const c of tokens.palette.lines) expect(c).toMatch(/^#[0-9A-F]{6}$/);
    const paper = tokens.palette.map.paper;
    const night = tokens.palette.map.night;
    expect(Object.keys(night)).toEqual(Object.keys(paper));
    for (const c of [...Object.values(paper), ...Object.values(night)]) expect(c).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('leaves no colour value in the renderer files; colours come from the token file', () => {
    const files = filesUnder(join(SRC, 'render')).filter((f) => /\.(ts|css)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const hits = files.flatMap((f) => (readFileSync(f, 'utf8').match(COLOR_LITERAL) ?? []).map((m) => `${f}: ${m}`));
    expect(hits).toEqual([]);
  });
});

describe('screen copy and image copy (M9, AC7-3 part, R24)', () => {
  it('gives Korean and English the same keys with the same kind of value', () => {
    const ko = leaves(screenCopy.ko).map(([p, v]) => `${p} ${shape(v)}`);
    const en = leaves(screenCopy.en).map(([p, v]) => `${p} ${shape(v)}`);
    expect(en).toEqual(ko);
    expect(ko.length).toBeGreaterThan(60);
  });

  it('produces no Hangul in English screen copy', () => {
    const hits = texts(screenCopy.en).filter(([, s]) => HANGUL.test(s));
    expect(hits).toEqual([]);
  });

  it('produces Korean screen copy for every sample without throwing', () => {
    expect(texts(screenCopy.ko).length).toBeGreaterThan(60);
  });

  it('writes image copy in English only', () => {
    const all = texts(imageCopy);
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter(([, s]) => HANGUL.test(s))).toEqual([]);
    expect(imageCopy.lastCommit('2026-12-19')).toBe('Last commit 2026-12-19');
    expect(imageCopy.stats(1, 2, 1500)).toBe('1 file, 2 stations, 1,500 lines');
  });

  it('counts English nouns in the singular for one', () => {
    expect(screenCopy.en.status.done(1, 1)).toBe('Drew the map with 1 station and 1 line.');
    expect(screenCopy.en.status.done(48, 7)).toBe('Drew the map with 48 stations and 7 lines.');
  });

  it('keeps the v1 copy object pointing at the Korean screen copy', () => {
    for (const k of Object.keys(screenCopy.ko) as (keyof typeof screenCopy.ko)[]) expect(copy[k], k).toBe(screenCopy.ko[k]);
  });

  it('names every preset in both screen languages', () => {
    const ids = PRESETS.map((p) => p.id);
    expect(Object.keys(screenCopy.ko.preset.names)).toEqual(ids);
    expect(Object.keys(screenCopy.en.preset.names)).toEqual(ids);
  });
});

describe('preset table (M9, OPEN D13)', () => {
  it('has simple 6/30/3, normal 9/50/4, detailed 12/80/6', () => {
    expect(PRESETS.map((p) => [p.id, p.maxLines, p.maxStations, p.maxCities])).toEqual([
      ['simple', 6, 30, 3],
      ['normal', 9, 50, 4],
      ['detailed', 12, 80, 6],
    ]);
  });

  it('starts at detailed, which holds the v1 default limits', () => {
    expect(DEFAULT_PRESET_ID).toBe('detailed');
    const d = presetById(DEFAULT_PRESET_ID);
    expect(d.maxLines).toBe(DEFAULT_CONFIG.clustering.maxLines);
    expect(d.maxStations).toBe(DEFAULT_CONFIG.selection.maxStations);
    expect(d.maxCities).toBe(DEFAULT_CONFIG.clustering.maxCities);
  });
});

describe('M9 is a leaf module', () => {
  it('imports nothing outside src/design', () => {
    const files = filesUnder(join(SRC, 'design'));
    const outside = files.flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]).filter((p) => !p.startsWith('./')).map((p) => `${f}: ${p}`),
    );
    expect(outside).toEqual([]);
  });
});
