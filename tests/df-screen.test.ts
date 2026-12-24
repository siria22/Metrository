// v3 morning review (docs/v3-screen-polish/ledger/diff.md): DF1 empty notice slot, DF6 and DF7 type item, DF10 minimum
// widths. The layout itself (no box, no gap, computed widths at 360 and 1440, ko and en) and DF2 zoom are measured on
// the real screen by tests/browser/zoom.slow.ts; this file holds the rules and the card lines.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { screenCopy } from '../src/design/copy';
import { identityPictures, pictureFor } from '../src/design/pictures';
import type { IdentityResult } from '../src/identity';
import type { RawGraph } from '../src/ir/types';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import type { CollectStats, CollectedSources } from '../src/source/github';
import { identityCard, typePicture } from '../src/ui/card';
import type { Collection } from '../src/ui/collect';
import { mapConfig, viewOf } from '../src/ui/state';
import { loadFixture } from './fixtures';

const CSS = readFileSync(fileURLToPath(new URL('../src/ui/style.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Top-level rules (outside any @media) and the rules inside `@media (max-width: 1023px)`, as selector → declarations. */
function rules(css: string): { top: Map<string, Record<string, string>>; narrow: Map<string, Record<string, string>> } {
  const top = new Map<string, Record<string, string>>();
  const narrow = new Map<string, Record<string, string>>();
  const put = (into: Map<string, Record<string, string>>, selectors: string, body: string) => {
    const decl: Record<string, string> = {};
    for (const d of body.split(';')) {
      const at = d.indexOf(':');
      if (at > 0) decl[d.slice(0, at).trim()] = d.slice(at + 1).trim();
    }
    for (const sel of selectors.split(',').map((x) => x.trim().replace(/\s+/g, ' '))) into.set(sel, { ...(into.get(sel) ?? {}), ...decl });
  };
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const head = css.slice(i, open).trim();
    if (head.startsWith('@')) {
      // Find the matching close of the at-rule block.
      let depth = 1;
      let j = open + 1;
      while (depth && j < css.length) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      if (/^@media \(max-width: 1023px\)$/.test(head)) {
        const inner = css.slice(open + 1, j - 1);
        for (const m of inner.matchAll(/([^{}]+)\{([^{}]*)\}/g)) put(narrow, m[1].trim(), m[2]);
      }
      i = j;
    } else {
      const close = css.indexOf('}', open);
      put(top, head, css.slice(open + 1, close));
      i = close + 1;
    }
  }
  return { top, narrow };
}

const { top, narrow } = rules(CSS);

describe('DF1: the empty notice slot takes no room and adds no gap (Figma 189:38)', () => {
  it('takes the empty slot out of the flow, keeps it in the page, and clips it to nothing', () => {
    const empty = top.get('.notice.notice-empty')!;
    expect(empty, '.notice.notice-empty rule').toBeDefined();
    // Absolutely placed children of a flex column are not flex items: no box in the column and no gap beside them.
    expect(empty.position).toBe('absolute');
    expect([empty.width, empty.height, empty['min-height']]).toEqual(['1px', '1px', '0']);
    expect(empty['clip-path']).toBe('inset(50%)');
    expect(empty.overflow).toBe('hidden');
    // Not display: none or visibility: hidden, which would drop it from the accessibility tree.
    expect(empty.display).toBeUndefined();
    expect(empty.visibility).toBeUndefined();
  });

  it('leaves a notice with content in the flow, above the header row, with the column gap', () => {
    expect(top.get('.notice')!.position).toBeUndefined();
    expect(top.get('.map-side')!.gap).toBe('var(--space-6)');
    expect(narrow.get('.notice.notice-empty')).toBeUndefined();
  });
});

describe('DF10: minimum widths (IA rule 「폭」)', () => {
  it('gives segment choices 64px with centred text, text buttons 80px, icon buttons 44px', () => {
    expect(top.get('.segment button')!['min-width']).toBe('64px');
    expect(top.get('.segment button')!['text-align']).toBe('center');
    expect(top.get('.btn')!['min-width']).toBe('80px');
    expect(top.get('.btn-icon')!['min-width']).toBe('44px');
  });

  it('fixes no width, so a longer name still widens its button', () => {
    for (const sel of ['.segment button', '.segment-control button', '.btn', '.btn-icon']) {
      const r = top.get(sel) ?? {};
      expect(r.width, sel).toBeUndefined();
      expect(r['max-width'], sel).toBeUndefined();
    }
  });

  it('does not lower a minimum under 1024px', () => {
    for (const [sel, decl] of narrow) {
      if (!/\b(btn|segment)\b/.test(sel) || decl['min-width'] === undefined) continue;
      expect(`${sel} ${decl['min-width']}`).toBe(`${sel} ${sel.includes('btn-icon') ? '44px' : sel.includes('segment') ? '64px' : '80px'}`);
    }
  });
});

const engine = createEngine();
const collectionOf = (raw: RawGraph): Collection => ({ raw, stats: {} as CollectStats, repo: { defaultBranch: 'main', isPrivate: false }, sources: {} as CollectedSources });
const ky = (() => {
  const raw = loadFixture('sindresorhus/ky');
  return viewOf(collectionOf(raw), drawMap(engine, raw, mapConfig())).identity;
})();

/** An unclassified result nearest to Modular Metropolis; `weak` as given. */
const unclassified = (weak: boolean): IdentityResult => ({
  ...ky,
  archetype: { primary: null, secondary: null, distances: ky.archetype.distances },
  combined: 'Unclassified',
  nearest: 'Modular Metropolis',
  second: 'Loop Network',
  similarity: weak ? 17 : 43,
  weak,
  degree: 'somewhat',
});
const classified: IdentityResult = { ...ky, archetype: { ...ky.archetype, primary: 'Hub City', secondary: null }, combined: 'Hub City', nearest: 'Hub City', degree: 'very', weak: false };

describe('DF6, DF7: the type item names a type and never says unclassified', () => {
  const lines = (id: IdentityResult, lang: 'ko' | 'en') => {
    const [type] = identityCard(id, screenCopy[lang], 'a/b');
    return [type.name, type.value, ...type.glosses];
  };

  it('classified: the type and its gloss sentence only, no closeness line (DF28), in Korean and English', () => {
    expect(lines(classified, 'ko')).toEqual(['유형', 'Hub City', '노선들이 허브 하나에 몰린 구조예요']);
    expect(lines(classified, 'en')).toEqual(['Type', 'Hub City', 'Lines gather at one hub']);
  });

  it('unclassified: the nearest type and one closeness line with its shape and no name, weak or not (DF39 over DF7, DF25)', () => {
    for (const weak of [true, false]) {
      expect(lines(unclassified(weak), 'ko'), `weak ${weak}`).toEqual(['유형', 'Modular Metropolis', '단단히 묶인 부분 여러 개로 나뉜 모양에 조금 가까워요']);
      expect(lines(unclassified(weak), 'en'), `weak ${weak}`).toEqual(['Type', 'Modular Metropolis', 'Somewhat close to a shape where stations form several close-knit groups']);
    }
  });

  it('writes the card sentences as COPY §3 card descriptions: one sentence, no period (DF39: the closeness line)', () => {
    for (const s of [screenCopy.ko.identity.closeToShape('Grid City', 'fairly'), screenCopy.en.identity.closeToShape('Grid City', 'fairly')]) {
      expect(s).not.toMatch(/[.!?]$/);
      expect(s.split(/[.!?] /)).toHaveLength(1);
    }
    expect(screenCopy.ko.identity.closeToShape('Grid City', 'fairly')).toMatch(/요$/);
    for (const lang of ['ko', 'en'] as const) expect(Object.keys(screenCopy[lang].identity)).not.toContain('unique');
  });

  it('no longer has the screen words for unclassified and the next-type line', () => {
    for (const lang of ['ko', 'en'] as const) {
      expect(Object.keys(screenCopy[lang].identity)).not.toContain('unclassified');
      expect(Object.keys(screenCopy[lang].identity)).not.toContain('weak');
    }
  });

  it('shows the nearest type\'s picture when no type fits, the type\'s own otherwise', () => {
    expect(typePicture(unclassified(true))).toBe('Modular Metropolis');
    expect(pictureFor('type', typePicture(unclassified(true)))).toBe(identityPictures.type['Modular Metropolis']);
    expect(pictureFor('type', typePicture(unclassified(true)))).not.toBe(identityPictures.type.Unclassified);
    expect(typePicture(classified)).toBe('Hub City');
  });

  it('the three unclassified fixtures read their nearest type in both languages', () => {
    for (const repo of ['sindresorhus/ky', 'honojs/hono', 'vitejs/vite']) {
      const raw = loadFixture(repo);
      const id = viewOf(collectionOf(raw), drawMap(engine, raw, mapConfig())).identity;
      expect(id.archetype.primary, repo).toBeNull();
      for (const lang of ['ko', 'en'] as const) {
        const [type] = identityCard(id, screenCopy[lang], repo);
        expect(type.value, `${repo} ${lang}`).toBe(id.nearest);
        expect(['미분류', 'Unclassified'], `${repo} ${lang}`).not.toContain(type.value);
        expect(type.glosses, `${repo} ${lang}`).toEqual([screenCopy[lang].identity.closeToShape(id.nearest, id.degree)]);
      }
    }
  });
});
