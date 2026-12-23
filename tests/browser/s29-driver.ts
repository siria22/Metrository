// Loaded after src/ui/main.ts by tests/browser/s29.slow.ts only. Waits for the SC2 map that `?repo=` builds (fake
// GitHub: s18-fake.ts), reads the identity card (Figma 173:4505) in Korean and in English, and posts what it measured
// to /__s29_result.
import { lineSet } from './lines';

type Measured = Record<string, unknown>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | null | undefined | false, ms = 30000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await wait(50);
  }
  throw new Error(`timed out after ${ms} ms`);
}
const $ = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel);
const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? '';
const box = (el: Element | null | undefined) => {
  const r = el?.getBoundingClientRect();
  return r ? { left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 } : null;
};

/** One reading of the card: titles, the texts of each item, and the complexity item's row of pictures (DF4). */
function card(): Measured {
  const items = [...document.querySelectorAll('.identity [data-slot]')];
  // Diff DF22: the comparison (heading, row of drawings, source) is the fifth card, under the 2×2 grid.
  const cx = $('.identity [data-slot="comparison"]');
  const row = cx?.querySelector('.city-row');
  const children = row ? [...row.children] : [];
  return {
    title: text($('#identity-title')),
    slots: items.map((el) => el.getAttribute('data-slot')),
    items: items.map((el) => ({
      slot: el.getAttribute('data-slot'),
      name: text(el.querySelector('.id-name')),
      value: text(el.querySelector('.id-value')),
      glosses: [...el.querySelectorAll('.id-gloss')].map(text),
      pictures: el.querySelectorAll('.pic svg').length,
      names: el.querySelectorAll('.id-name').length,
      box: (() => {
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
      })(),
    })),
    // Diff DF27: how the type item's value and gloss lines break, from each character's rect.
    typeValue: (() => {
      const v = $('.identity [data-slot="type"] .id-value');
      return v && lineSet(v);
    })(),
    typeLines: [...document.querySelectorAll('.identity [data-slot="type"] .id-gloss')].map(lineSet),
    // DF22: the complexity card's picture is the nearest city's drawing.
    scoreCity: $('.identity [data-slot="complexity"] .pic svg')?.getAttribute('data-city') ?? null,
    gridColumns: (() => {
      const g = $('.identity .id-grid');
      return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0;
    })(),
    complexity: cx && {
      // A v2 bar picture would be a `.pic` with a filled track; v3 has none (AC3-2).
      pics: cx.querySelectorAll('.pic, .pic-slot').length,
      strips: cx.querySelectorAll('.strip, .strip-card, .strip-mark, .strip-caption').length,
      pictures: children.length,
      svgs: row?.querySelectorAll('svg').length ?? 0,
      cities: children.map((c) => c.getAttribute('data-city')).filter(Boolean),
      names: [...cx.querySelectorAll('.city-name')].map(text),
      hereIndex: children.findIndex((c) => c.classList.contains('city-here')),
      hereMark: text(cx.querySelector('.city-here-mark')),
      hereLabel: cx.querySelector('.city-here-mark')?.getAttribute('aria-label') ?? '',
      hereTexts: cx.querySelectorAll('.city-here svg text').length,
      source: text(cx.querySelector('.city-source')),
      rowBox: box(row),
      rowScroll: row ? { scrollWidth: row.scrollWidth, clientWidth: row.clientWidth } : null,
      picBoxes: children.map((c) => box(c.querySelector('svg'))),
      itemBox: box(cx),
    },
    cardBox: box($('.identity')),
  };
}

async function main(): Promise<void> {
  const r: Measured = {};
  try {
    await until(() => $('.map-area svg') && $('.identity [data-slot="comparison"] .city-row'));
    await wait(300);
    r.page = { innerWidth, clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth };
    r.ko = card();
    $<HTMLButtonElement>('[data-key="locale-en"]')!.click();
    await wait(150);
    r.en = card();
  } catch (e) {
    r.failure = String(e);
  }
  r.errors = (window as unknown as { __s18Errors: string[] }).__s18Errors;
  await fetch('/__s29_result', { method: 'POST', body: JSON.stringify(r) });
}

void main();
