import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { imageCopies, imageCopy, localeNames, screenCopy } from '../src/design/copy';
import { DEFAULT_PRESET_ID, PRESETS, presetById } from '../src/design/presets';
import { cssDeclarations, cssVarName, textStyles, tokens } from '../src/design/tokens';
import { DEFAULT_CONFIG } from '../src/ir/config';
import { leaves, shape, texts } from './copy-samples';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const COLOR_LITERAL = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\brgba?\(|\bhsla?\(/g;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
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

  it('leaves no colour value in the renderer and screen files; colours come from the token file', () => {
    const files = [...filesUnder(join(SRC, 'render')), ...filesUnder(join(SRC, 'ui'))].filter((f) => /\.(ts|css)$/.test(f));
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
    expect(imageCopies.en).toBe(imageCopy);
  });

  it('writes Korean image copy with the same keys, every sentence in Hangul (diff DF11)', () => {
    const en = leaves(imageCopies.en);
    const ko = leaves(imageCopies.ko);
    expect(ko.map(([p, v]) => [p, shape(v)])).toEqual(en.map(([p, v]) => [p, shape(v)]));
    // The brand stays Metrository, the slogan stays the English sentence (diff DF14) and a line name is a repository
    // path in both languages.
    const same = new Set(['brand', 'slogan', 'lineName']);
    const all = texts(imageCopies.ko).filter(([p]) => !same.has(p));
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter(([, s]) => !HANGUL.test(s))).toEqual([]);
    expect(imageCopies.ko.brand).toBe('Metrository');
    expect(imageCopies.ko.slogan).toBe(imageCopies.en.slogan);
    expect(imageCopies.ko.lastCommit('2026-12-19')).toBe('마지막 커밋 2026-12-19');
    expect(imageCopies.ko.stats(1, 2, 1500)).toBe('파일 1개, 역 2개, 노선 1,500개');
    expect(imageCopies.ko.keys).toEqual({ interchange: '환승역', passage: '환승 통로', intercity: '광역 철도' });
  });

  it('counts English nouns in the singular for one', () => {
    expect(screenCopy.en.status.done(1, 1)).toBe('Drew the map with 1 station and 1 line.');
    expect(screenCopy.en.status.done(48, 7)).toBe('Drew the map with 48 stations and 7 lines.');
  });

  it('names both screen languages in their own language, outside the screen copy (OPEN FB15)', () => {
    expect(Object.keys(localeNames)).toEqual(Object.keys(screenCopy));
    expect(localeNames).toEqual({ ko: '한국어', en: 'English' });
  });

  it('lists the six analyzed languages on the supported-language line (OPEN W4, v3 IA SC1.5)', () => {
    for (const lang of ['TypeScript', 'JavaScript', 'Kotlin', 'Java', 'Python', 'Rust']) {
      expect(screenCopy.ko.form.supported).toContain(lang);
      expect(screenCopy.en.form.supported).toContain(lang);
    }
  });

  it('writes the SC1, SC2 and SC5 frame texts as the frames show them', () => {
    const ko = screenCopy.ko;
    expect(ko.status.files(120, 201)).toBe('소스 파일을 받는 중 (120/201)');
    expect(ko.map.folders('jsx', 3)).toBe('jsx 노선에 묶인 폴더 3개');
    expect(`${ko.map.notFound('vitejs/vitee')} ${ko.map.keptPrevious}`).toBe(
      'vitejs/vitee 저장소를 찾지 못했어요. 주소를 확인하거나, 비공개 저장소면 토큰 칸에 토큰을 넣어 주세요. 아래는 이전 노선도예요.',
    );
    // DF39: the unique-shape line (DF7) is gone; an Unclassified type item says the nearest type's shape alone.
    expect(ko.identity.closeToShape('Grid City', 'somewhat')).toBe('연결이 고르게 퍼진 모양에 조금 가까워요');
    expect(ko.export.pngFailed(2400, 3600)).toBe('PNG를 만들지 못했어요. 브라우저가 2400×3600 크기의 이미지를 처리하지 못했어요. SVG로 내려받거나 다시 시도해 주세요.');
    expect(screenCopy.en.map.folders('jsx', 3)).toBe('Folders on the jsx line: 3');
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
