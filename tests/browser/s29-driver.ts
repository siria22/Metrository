// Loaded after src/ui/main.ts by tests/browser/s29.slow.ts only. Waits for the SC2 map that `?repo=` builds (fake
// GitHub: s18-fake.ts), reads the identity card (Figma 173:4505) in Korean and in English, and posts what it measured
// to /__s29_result.
type Measured = Record<string, unknown>;
export {};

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

/** One reading of the card: titles, the texts of each item, and the complexity item's strip. */
function card(): Measured {
  const items = [...document.querySelectorAll('.identity [data-slot]')];
  const cx = $('.identity [data-slot="complexity"]');
  const strip = cx?.querySelector('.strip');
  const children = strip ? [...strip.children] : [];
  return {
    title: text($('#identity-title')),
    slots: items.map((el) => el.getAttribute('data-slot')),
    items: items.map((el) => ({
      slot: el.getAttribute('data-slot'),
      name: text(el.querySelector('.id-name')),
      value: text(el.querySelector('.id-value')),
      glosses: [...el.querySelectorAll('.id-gloss')].map(text),
      pictures: el.querySelectorAll('.pic svg').length,
    })),
    complexity: cx && {
      // A v2 bar picture would be a `.pic` with a filled track; v3 has none (AC3-2).
      pics: cx.querySelectorAll('.pic, .pic-slot').length,
      cards: children.filter((c) => c.classList.contains('strip-card')).length,
      cardSvgs: cx.querySelectorAll('.strip-card svg').length,
      marks: cx.querySelectorAll('.strip-mark').length,
      markIndex: children.findIndex((c) => c.classList.contains('strip-mark')),
      repo: text(cx.querySelector('.strip-repo')),
      caption: text(cx.querySelector('.strip-caption')),
      source: text(cx.querySelector('.strip-source')),
      stripBox: box(strip),
      stripScroll: strip ? { scrollWidth: strip.scrollWidth, clientWidth: strip.clientWidth } : null,
      cardBoxes: children.filter((c) => c.classList.contains('strip-card')).map(box),
      bar: box(cx.querySelector('.strip-bar')),
      itemBox: box(cx),
    },
    cardBox: box($('.identity')),
  };
}

async function main(): Promise<void> {
  const r: Measured = {};
  try {
    await until(() => $('.map-area svg') && $('.identity [data-slot="complexity"] .strip'));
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
