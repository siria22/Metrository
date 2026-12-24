// The strip of imaginary maps (PRD R20, R30; SYSTEM §1 StripArt, §4-6 v3; OPEN YT-17): five small metro maps whose
// complexity rises left to right, each with its G, for the complexity slot of the screen card and of the poster.
// The cards are static strings in `strip-art.ts`, drawn at build time by `scripts/strip.ts` with the engine and the
// renderer; M9 imports neither. A stored card names its colours by slot (`{bg}`, `{line3}`), so the token file stays
// the only home of colour values and one drawing serves the paper and the night map theme.
import { STRIP_TEMPLATES } from './strip-art';
import { tokens, type MapTheme, type MapThemeName } from './tokens';

/** What a card's G is made of: the drawn map's S, L, K, E, P and C (SYSTEM §4-10). */
export interface StripParts {
  readonly S: number;
  readonly L: number;
  readonly K: number;
  readonly E: number;
  readonly P: number;
  readonly C: number;
}

/** One card as stored: its G, the parts of that G, and an SVG string with colour slots. */
export interface StripTemplate {
  readonly g: number;
  readonly parts: StripParts;
  readonly svg: string;
}

/** One card ready to draw: the same G and parts, the SVG with the theme's colours. */
export type StripCard = StripTemplate;

/** SYSTEM §1 StripArt: the five cards, simplest first. */
export type StripArt = readonly StripCard[];

type ThemeSlots = { readonly [K in keyof MapTheme]: string };

/**
 * The colour slots a stored card uses, in the shape the strip-card renderer takes its ink: one slot per map theme
 * colour and one per line colour, in line-index order.
 */
export const STRIP_SLOTS: { readonly theme: ThemeSlots; readonly lines: readonly string[] } = Object.freeze({
  theme: Object.freeze({ bg: '{bg}', ink: '{ink}', muted: '{muted}', station: '{station}', passage: '{passage}', city: '{city}', rail: '{rail}', water: '{water}' }),
  lines: Object.freeze(tokens.palette.lines.map((_, i) => `{line${i}}`)),
});

/** A stored card's SVG with every slot replaced by the colour of map theme `theme` (paper by default). */
export function fillStrip(svg: string, theme: MapThemeName = 'paper'): string {
  const map: Readonly<Record<string, string>> = { ...tokens.palette.map[theme] };
  const lines = theme === 'night' ? tokens.palette.nightLines : tokens.palette.lines;
  return svg.replace(/\{(\w+)\}/g, (whole, slot: string) => {
    const line = /^line(\d+)$/.exec(slot);
    const value = line ? lines[Number(line[1])] : map[slot];
    if (value === undefined) throw new RangeError(`no colour for strip slot ${whole}`);
    return value;
  });
}

/** G of the five cards in strip order; `stripPosition` and `complexityOf` take it to place a repository. */
export const STRIP_G: readonly number[] = Object.freeze(STRIP_TEMPLATES.map((t) => t.g));

/** The five cards with the colours of map theme `theme` (paper by default). */
export function stripArt(theme: MapThemeName = 'paper'): StripArt {
  return Object.freeze(STRIP_TEMPLATES.map((t) => Object.freeze({ g: t.g, parts: t.parts, svg: fillStrip(t.svg, theme) })));
}
