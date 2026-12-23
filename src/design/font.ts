// Map font (M9). The map uses the system font stack only and embeds no font in the SVG (OPEN D19, RISKS K7).
// `textAdvance` estimates how wide a string draws in that stack, so text can be fitted without a DOM.

/** Font family of every map and poster text element. */
export const MAP_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

// Advance widths of printable ASCII (U+0020 to U+007E, in code order) in hundredths of an em.
// Measured 2026-12-22 for OPEN YT-10 in headless Chrome on Windows with canvas measureText at 1000px:
// the stack above (system-ui, here Segoe UI), 'Segoe UI' and Arial. Each glyph keeps the widest of the
// three, rounded up, so the estimate is never narrower than those fonts draw. Regular is weight 500, bold 700;
// a bold glyph never counts narrower than its regular one (only '@' needed lifting, 0.98 to 1.02).
// macOS (SF Pro) and Android (Roboto) were not measured here.
const REGULAR =
  '36 31 44 61 56 89 82 26 34 34 44 71 28 42 28 42 56 56 56 56 58 56 56 56 56 56 28 28 71 71 71 56 102 68 67 73 73 67 62 78 74 30 50 67 56 93 77 78 67 78 73 67 62 73 67 97 67 67 62 34 77 34 71 56 34 56 61 50 61 56 35 61 59 27 27 53 27 89 59 60 61 61 38 50 37 59 51 76 51 51 50 34 28 34 71';
const BOLD =
  '36 34 50 61 58 89 86 30 37 37 46 72 28 42 28 45 58 58 58 58 58 58 58 58 58 58 34 34 72 72 72 62 102 73 73 73 75 67 62 78 77 32 56 73 62 97 80 78 67 78 73 67 62 74 68 101 67 67 62 37 77 37 72 56 34 56 63 56 63 56 39 63 62 29 29 56 29 93 62 62 63 63 40 56 39 62 56 80 56 56 50 39 33 39 72';

const table = (s: string) => s.split(' ').map((n) => Number(n) / 100);
const ASCII = { regular: table(REGULAR), bold: table(BOLD) };

// Hangul (diff DF11, the Korean image). The stack names no Korean font, so Hangul falls back to the system's:
// Malgun Gothic on Windows, Apple SD Gothic Neo on macOS, Noto Sans KR (Noto Sans CJK) on Android and Linux.
// Measured 2026-12-23 in headless Chrome on Windows with canvas measureText at 1000px over 302 syllables spread
// across U+AC00 to U+D7A3: the stack and Malgun Gothic 1.000 em for every syllable, regular and bold, compatibility
// jamo too; Noto Sans KR 0.920 em. Apple SD Gothic Neo is not installed here. The widest, 1 em, is the estimate.
/** Width of a Hangul syllable or jamo, in em, regular and bold alike. */
export const HANGUL_EM = 1;
/** Hangul jamo, compatibility jamo and syllables. */
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff]/;
/** Kana, CJK ideographs and full-width forms draw about one em wide. */
const WIDE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** Other non-ASCII letters (accented Latin, Greek, Cyrillic) are taken as wide as a capital. */
const OTHER = { regular: 0.78, bold: 0.8 };

/** Width of `text` drawn at `size` px in the map font stack; `bold` for weight 600 and up. */
export function textAdvance(text: string, size: number, bold = false): number {
  const ascii = bold ? ASCII.bold : ASCII.regular;
  let em = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x20 && code <= 0x7e) em += ascii[code - 0x20];
    else if (ch === '\u2026') em += 1;
    else if (HANGUL.test(ch)) em += HANGUL_EM;
    else if (WIDE.test(ch)) em += 1;
    else em += bold ? OTHER.bold : OTHER.regular;
  }
  return em * size;
}
