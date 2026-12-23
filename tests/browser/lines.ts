// Ledger diff DF27: how a line of text on the page breaks. `lineSet` runs in the page (s29-driver.ts, s26-driver.ts):
// it reads each character's client rect with a Range and starts a new line where a character sits half a font size
// lower than the line before. `splitNames` and `overflow` run in Node on what it read (s29.slow.ts, s26.slow.ts,
// tests/df27.test.ts). Screenshots taken with `captureBeyondViewport` drop the page's scrollbar and can hide a split;
// line rects cannot.

/** The lines of one element as drawn, and how far its text reaches against its own box and its card. */
export interface LineSet {
  /** The element's text cut where the lines break; the pieces join back to its textContent. */
  lines: string[];
  /** Right edge of the rightmost character that is not a space. */
  textRight: number;
  /** Right edge of the element's box. */
  boxRight: number;
  boxWidth: number;
  /** Number of `span.keep` in the element (diff DF27). */
  keeps: number;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** In the page: the element's lines from its characters' client rects. */
export function lineSet(el: Element): LineSet {
  const size = parseFloat(getComputedStyle(el).fontSize) || 12;
  const lines: string[] = [];
  let mid: number | null = null;
  let right = -Infinity;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    for (let i = 0; i < n.data.length; i++) {
      const range = document.createRange();
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const rect = [...range.getClientRects()].find((r) => r.width > 0 || r.height > 0);
      if (rect) {
        const m = (rect.top + rect.bottom) / 2;
        if (mid === null || m > mid + size / 2) {
          lines.push('');
          mid = m;
        }
        if (n.data[i].trim()) right = Math.max(right, rect.right);
      }
      if (lines.length === 0) lines.push('');
      lines[lines.length - 1] += n.data[i];
    }
  }
  const box = el.getBoundingClientRect();
  return { lines, textRight: round(right), boxRight: round(box.right), boxWidth: round(box.width), keeps: el.querySelectorAll('.keep').length };
}

/** Each occurrence of a name in the text that a line break cuts, in text order. */
export function splitNames(lines: readonly string[], names: readonly string[]): string[] {
  const text = lines.join('');
  const breaks: number[] = [];
  for (let i = 0, at = 0; i < lines.length - 1; i++) breaks.push((at += lines[i].length));
  const cut: { at: number; name: string }[] = [];
  for (const name of names)
    for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) if (breaks.some((b) => b > i && b < i + name.length)) cut.push({ at: i, name });
  return cut.sort((a, b) => a.at - b.at).map((c) => c.name);
}

/** How many px the text reaches past its own box (0 when it stays inside, half a px of rounding allowed). */
export const overflow = (set: Pick<LineSet, 'textRight' | 'boxRight'>): number => (set.textRight > set.boxRight + 0.5 ? round(set.textRight - set.boxRight) : 0);

/** The number of times the names occur in a text (the spans DF27 should have made). */
export function nameCount(text: string, names: readonly string[]): number {
  let count = 0;
  for (const name of names) for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + name.length)) count++;
  return count;
}
