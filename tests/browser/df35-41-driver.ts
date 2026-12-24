// Loaded after src/ui/main.ts by tests/browser/df35-41.slow.ts only. Waits for the SC2 map that `?repo=` builds (fake
// GitHub: s18-fake.ts), measures what diff rows DF35 to DF43 change on the identity card and in the controls panel,
// in the day theme and the night theme, in Korean and in English, and posts it to /__df3541_result.
import { tokens } from '../../src/design/tokens';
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
const r1 = (n: number) => Math.round(n * 10) / 10;
const box = (el: Element | null | undefined) => {
  const r = el?.getBoundingClientRect();
  return r ? { left: r1(r.left), top: r1(r.top), right: r1(r.right), bottom: r1(r.bottom), width: r1(r.width), height: r1(r.height) } : null;
};
const colours = (el: Element | null | undefined) =>
  el ? [...new Set([...el.querySelectorAll('[fill], [stroke]')].flatMap((n) => [n.getAttribute('fill'), n.getAttribute('stroke')]).filter((c): c is string => !!c && c.startsWith('#')))] : [];

const LINE_INKS = new Set(Object.values(tokens.palette.identity.lines));

/** On-screen width of the first line drawn in a picture in a picture line ink: its stroke-width times the svg's scale. */
function lineWidth(svg: SVGSVGElement | null): number | null {
  if (!svg) return null;
  const path = [...svg.querySelectorAll('path')].find((p) => p.getAttribute('fill') === 'none' && LINE_INKS.has(p.getAttribute('stroke') ?? ''));
  const vb = svg.viewBox.baseVal;
  if (!path || !vb?.width) return null;
  return Math.round(((Number(path.getAttribute('stroke-width')) * svg.getBoundingClientRect().width) / vb.width) * 100) / 100;
}

function measure(): Measured {
  const cmp = $('.identity [data-slot="comparison"]');
  const heading = cmp?.querySelector(':scope > .id-value');
  const row = cmp?.querySelector('.city-row');
  const cx = $('.identity [data-slot="complexity"]');
  const value = cx?.querySelector('.id-value');
  const citySvg = cx?.querySelector<SVGSVGElement>('.pic svg') ?? null;
  const typeSvg = $<SVGSVGElement>('.identity [data-slot="type"] .pic svg');
  const button = (key: string) => {
    const b = $<HTMLButtonElement>(`[data-key="${key}"]`);
    const i = b?.querySelector('.icon');
    const cs = b ? getComputedStyle(b) : null;
    return b && {
      box: box(b),
      label: b.getAttribute('aria-label'),
      title: b.getAttribute('title'),
      text: text(b),
      pressed: b.getAttribute('aria-pressed'),
      icon: i && { box: box(i), mask: getComputedStyle(i).maskImage || getComputedStyle(i).getPropertyValue('-webkit-mask-image'), bg: getComputedStyle(i).backgroundColor },
      color: cs!.color,
      background: cs!.backgroundColor,
    };
  };
  return {
    page: { clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth },
    // DF35: from the comparison sentence's box to the row of drawings under it.
    heading: text(heading),
    headingBox: box(heading),
    rowBox: box(row),
    // DF40: the complexity value, its lines and its box.
    value: text(value),
    valueLines: value ? lineSet(value) : null,
    valueScroll: value ? { scrollWidth: value.scrollWidth, clientWidth: value.clientWidth } : null,
    phrases: value ? [...value.querySelectorAll('.phrase')].map((p) => ({ text: p.textContent, box: box(p) })) : [],
    itemBox: box(cx),
    // DF42: the complexity card's city picture, the comparison row's day drawing inside a picture tile.
    city: citySvg && {
      id: citySvg.getAttribute('data-city'),
      tile: citySvg.querySelector('rect')?.getAttribute('fill'),
      colours: colours(citySvg),
      artColours: colours(citySvg.querySelector(':scope > g')),
      svgCount: citySvg.querySelectorAll('svg').length + 1,
      lineWidth: lineWidth(citySvg),
      box: box(citySvg),
    },
    // DF43: the four picture boxes of the grid cards and their computed corner radius.
    pictures: ['type', 'urban', 'scale', 'complexity'].map((slot) => {
      const svg = $<SVGSVGElement>(`.identity [data-slot="${slot}"] .pic svg`);
      const cs = svg ? getComputedStyle(svg) : null;
      return { slot, box: box(svg), radius: cs ? [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius] : null };
    }),
    type: typeSvg && { colours: colours(typeSvg), lineWidth: lineWidth(typeSvg), box: box(typeSvg) },
    // DF37: the comparison row's drawings (map theme colours).
    rowColours: colours(row),
    rowCities: row ? [...row.children].map((c) => c.getAttribute('data-city')).filter(Boolean) : [],
    // DF41: the map background and the two theme buttons.
    mapBg: $('.map-area svg')?.querySelector('rect')?.getAttribute('fill') ?? null,
    paper: button('theme-paper'),
    night: button('theme-night'),
  };
}

async function main(): Promise<void> {
  const r: Measured = {};
  try {
    await until(() => $('.map-area svg') && $('.identity [data-slot="comparison"] .city-row'));
    // Under 1024px the controls are a panel behind 「노선도 설정」: open it to read the theme buttons.
    const open = $<HTMLButtonElement>('[data-key="controls-open"]');
    if (open && open.getBoundingClientRect().width > 0) open.click();
    await wait(300);
    r.koDay = measure();
    $<HTMLButtonElement>('[data-key="theme-night"]')!.click();
    await until(() => $('[data-key="theme-night"]')?.getAttribute('aria-pressed') === 'true');
    await wait(200);
    r.koNight = measure();
    $<HTMLButtonElement>('[data-key="locale-en"]')!.click();
    await wait(200);
    r.enNight = measure();
    $<HTMLButtonElement>('[data-key="theme-paper"]')!.click();
    await until(() => $('[data-key="theme-paper"]')?.getAttribute('aria-pressed') === 'true');
    await wait(200);
    r.enDay = measure();
  } catch (e) {
    r.failure = String(e);
  }
  r.errors = (window as unknown as { __s18Errors: string[] }).__s18Errors;
  await fetch('/__df3541_result', { method: 'POST', body: JSON.stringify(r) });
}

void main();
