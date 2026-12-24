// Design tokens (M9). The only file in src/ui and src/render that may hold colour values (PRD AC7-2).
// Values come from the Figma work file kcUKCKPjQv54mJ7sJase58, variable collection "Metrository 토큰",
// modes Light and Dark (ia.json figma.ds). Names follow the Figma variable names: `space/4` is `--space-4`.
// Colours are #RRGGBB strings, radius and space are px numbers.
// The map palette (line colours and the paper and night map themes) follows OPEN D2 (S12): v1's twelve hues in
// v1's order, one set per map theme, each colour at least 3:1 against its theme background. Diff DF41 renamed the paper
// theme 「낮 테마」 (Day theme) on screen and gave it the Identity picture background; its id stays `paper`.
// The dark set (style B) applies only under `prefers-color-scheme: dark` (PRD R31, AC7-2): see `themeCss`.

const light = {
  'color/bg/canvas': '#F9FAFC',
  'color/bg/surface': '#FFFFFF',
  'color/bg/subtle': '#F2F2F6',
  'color/bg/muted': '#E5E6EC',
  'color/bg/field': '#FFFFFF',
  'color/bg/primary/default': '#585C81',
  'color/bg/primary/subtle': '#F1EFFF',
  'color/bg/control/off': '#D2D4DB',
  'color/bg/control/knob': '#FFFFFF',
  'color/bg/danger/subtle': '#FDE8E8',
  'color/bg/info/subtle': '#E5F1FF',
  'color/text/primary': '#1C1D28',
  'color/text/secondary': '#6C6E79',
  'color/text/tertiary': '#90919C',
  'color/text/on-primary/default': '#FFFFFF',
  'color/text/on-primary/subtle': '#404468',
  'color/text/danger/default': '#A90000',
  'color/text/info/default': '#0051B0',
  'color/border/default': '#E5E6EC',
  'color/border/strong': '#D2D4DB',
  'color/border/focus': '#8A8EB6',
  'color/icon/default': '#6C6E79',
  'radius/xs': 3,
  'radius/control': 6,
  'radius/input': 6,
  'radius/card': 10,
  'radius/full': 999,
  'space/0-5': 2,
  'space/1': 4,
  'space/1-5': 6,
  'space/2': 8,
  'space/2-5': 10,
  'space/3': 12,
  'space/3-5': 14,
  'space/4': 16,
  'space/5': 20,
  'space/6': 24,
  'space/16': 64,
  'space/18': 72,
  'space/24': 96,
} as const;

export type TokenName = keyof typeof light;
/** One mode of the Figma collection: colour tokens are strings, radius and space tokens are px numbers. */
export type TokenSet = { readonly [K in TokenName]: (typeof light)[K] extends string ? string : number };

// Dark mode (style B): Dark colours, every radius 6 except xs and full, space at three quarters.
const dark: TokenSet = {
  'color/bg/canvas': '#0D0E16',
  'color/bg/surface': '#1C1D28',
  'color/bg/subtle': '#353742',
  'color/bg/muted': '#353742',
  'color/bg/field': '#0D0E16',
  'color/bg/primary/default': '#A5A8D2',
  'color/bg/primary/subtle': '#2A2E50',
  'color/bg/control/off': '#50525E',
  'color/bg/control/knob': '#F9FAFC',
  'color/bg/danger/subtle': '#402A31',
  'color/bg/info/subtle': '#2A3D57',
  'color/text/primary': '#F9FAFC',
  'color/text/secondary': '#B5B7C0',
  'color/text/tertiary': '#90919C',
  'color/text/on-primary/default': '#14183A',
  'color/text/on-primary/subtle': '#C0C3EF',
  'color/text/danger/default': '#FF715F',
  'color/text/info/default': '#5CB0FF',
  'color/border/default': '#353742',
  'color/border/strong': '#50525E',
  'color/border/focus': '#A5A8D2',
  'color/icon/default': '#B5B7C0',
  'radius/xs': 3,
  'radius/control': 6,
  'radius/input': 6,
  'radius/card': 6,
  'radius/full': 999,
  'space/0-5': 2,
  'space/1': 3,
  'space/1-5': 5,
  'space/2': 6,
  'space/2-5': 8,
  'space/3': 9,
  'space/3-5': 11,
  'space/4': 12,
  'space/5': 15,
  'space/6': 18,
  'space/16': 48,
  'space/18': 54,
  'space/24': 72,
};

/** Colours of one map theme, read by the renderer. */
export interface MapTheme {
  readonly bg: string;
  readonly ink: string;
  readonly muted: string;
  readonly station: string;
  readonly passage: string;
  readonly city: string;
  readonly rail: string;
  /** Water (rivers, harbours) in the comparison city drawings (diff DF37): a pale blue, under the lines in weight. */
  readonly water: string;
}

export type MapThemeName = 'paper' | 'night';

/**
 * Colours of the Identity pictures on the poster (Figma Assets page, "Identity 그림 / …").
 * A picture is a fixed tile, the same on the paper and the night map theme.
 */
export interface IdentityPictureColors {
  /** Tile background. */
  readonly tile: string;
  /** City area behind the lines. */
  readonly region: string;
  /** Water in the city drawing of the Complexity slot (diff DF36, DF37). */
  readonly water: string;
  /** Intercity rail between two city areas. */
  readonly rail: string;
  readonly station: string;
  readonly stationStroke: string;
  readonly lines: { readonly indigo: string; readonly blue: string; readonly green: string; readonly amber: string };
  /** Complexity bar: empty track, filled part, the 0 and 100 ticks. */
  readonly track: string;
  readonly fill: string;
  readonly tick: string;
}

export interface Palette {
  /** Line colours on the paper theme, in line-index order; the renderer wraps around past the last one. */
  readonly lines: readonly string[];
  /** The same twelve hues for the night theme, brighter where the paper tone is too dark for the night background. */
  readonly nightLines: readonly string[];
  readonly map: { readonly [K in MapThemeName]: MapTheme };
  /** Share-link QR on the poster: dark modules on a light box in both map themes, so phones can read it. */
  readonly qr: { readonly dark: string; readonly light: string };
  readonly identity: IdentityPictureColors;
  /**
   * Diff DF45: the brand mark beside `Metrository` in the poster head, the colours of `public/favicon.svg` (a navy
   * rounded square, three lines and a white interchange ring), the same in both map themes.
   */
  readonly brand: { readonly base: string; readonly blue: string; readonly mint: string; readonly yellow: string; readonly ring: string };
}

/**
 * Diff DF37: the water of the city drawings on the day background, which the Identity picture tile shares (DF41): a
 * pale blue, 1.24:1 on #F1EFFF, far under the 3:1 of the lines.
 */
const DAY_WATER = '#C6DCF4';

const palette: Palette = {
  // OPEN D2 (S12). Hues stay v1's in v1's order. Paper deepens green, orange, teal, ochre and lime to reach 3:1 on
  // the paper background; night keeps v1's bright tones and lightens the navy. v1's grey (slot 10) read as an
  // intercity rail, so both sets use an azure there. Diff DF41's day background (#F1EFFF) is a little darker than the
  // old paper, so orange, teal, ochre, azure and lime are deepened once more, each by under 2%, back to 3:1.
  lines: [
    '#E3242B',
    '#0067B1',
    '#00873F',
    '#CC7504',
    '#8E44AD',
    '#0E99A8',
    '#A98703',
    '#9B5523',
    '#E6007E',
    '#0292D6',
    '#669905',
    '#1B2F8F',
  ],
  nightLines: [
    '#E3242B',
    '#0067B1',
    '#00A84D',
    '#F28C00',
    '#8E44AD',
    '#00A0B0',
    '#C9A100',
    '#9B5523',
    '#E6007E',
    '#0295DA',
    '#7BB31A',
    '#6A6CD6',
  ],
  map: {
    // DF41: the day theme's background is the Identity picture tile's (`color/bg/primary/subtle`), and its city area a
    // shade of the same lavender at the old paper's step (1.11:1). DF37: water is a pale blue in both themes.
    paper: { bg: light['color/bg/primary/subtle'], ink: '#1D1D1F', muted: '#6B6B70', station: '#FFFFFF', passage: '#1D1D1F', city: '#E6E3F7', rail: '#8A8A90', water: DAY_WATER },
    night: { bg: '#13151D', ink: '#ECEFF4', muted: '#9AA0AE', station: '#FFFFFF', passage: '#ECEFF4', city: '#1C1F2A', rail: '#7A8090', water: '#1F3550' },
  },
  qr: { dark: '#1D1D1F', light: '#FFFFFF' },
  brand: { base: '#15212F', blue: '#6E9BD6', mint: '#6CBF9E', yellow: '#E3B65A', ring: '#FFFFFF' },
  // Figma Assets 72:1240-72:1243. Tile, region, bar and tick are light UI tokens; the line greens, ambers
  // and blues and the station rim are the asset colours.
  identity: {
    tile: light['color/bg/primary/subtle'],
    region: light['color/border/default'],
    water: DAY_WATER,
    rail: '#8A8A90',
    station: '#FFFFFF',
    stationStroke: '#484B57',
    lines: { indigo: light['color/bg/primary/default'], blue: '#1A73D5', green: '#04B014', amber: '#FFAA00' },
    track: light['color/bg/control/off'],
    fill: light['color/bg/primary/default'],
    tick: light['color/text/tertiary'],
  },
};

export interface Tokens {
  readonly light: TokenSet;
  readonly dark: TokenSet;
  readonly palette: Palette;
}

export const tokens: Tokens = { light, dark, palette };

/** A Figma text style from the "UI/" group. The same in both modes. */
export interface TextStyle {
  readonly family: string;
  readonly weight: number;
  /** px */
  readonly size: number;
  /** Multiple of the font size. */
  readonly lineHeight: number;
  /** em */
  readonly letterSpacing: number;
}

export const textStyles: { readonly [name: string]: TextStyle } = {
  'UI/Display Small': { family: 'NanumGothic', weight: 800, size: 32, lineHeight: 1.25, letterSpacing: -0.01 },
  'UI/Title Small': { family: 'NanumGothic', weight: 700, size: 20, lineHeight: 1.3, letterSpacing: 0 },
  'UI/Label Large': { family: 'NanumGothic', weight: 700, size: 18, lineHeight: 1.5, letterSpacing: 0 },
  'UI/Label Medium': { family: 'NanumGothic', weight: 700, size: 14, lineHeight: 1.5, letterSpacing: 0 },
  'UI/Label Small': { family: 'NanumGothic', weight: 700, size: 12, lineHeight: 1.5, letterSpacing: 0 },
  'UI/Body Large': { family: 'NanumGothic', weight: 400, size: 16, lineHeight: 1.5, letterSpacing: 0 },
  'UI/Body Medium': { family: 'NanumGothic', weight: 400, size: 14, lineHeight: 1.5, letterSpacing: 0 },
  'UI/Body Small': { family: 'NanumGothic', weight: 400, size: 12, lineHeight: 1.5, letterSpacing: 0 },
};

/** CSS custom property name of a Figma variable name: `space/0-5` becomes `--space-0-5`. */
export function cssVarName(name: string): string {
  return `--${name.replace(/\//g, '-')}`;
}

/** `--name: value;` declarations for one token set, numbers in px. */
export function cssDeclarations(set: TokenSet): string {
  return (Object.keys(set) as TokenName[])
    .map((k) => {
      const v = set[k];
      return `${cssVarName(k)}: ${typeof v === 'number' ? `${v}px` : v};`;
    })
    .join('\n');
}

/**
 * The app's token stylesheet: the light set on `:root`, the dark set (style B) only inside
 * `@media (prefers-color-scheme: dark)`. There is no switch button; the browser or system setting decides (PRD R31).
 */
export function themeCss(): string {
  return `:root {\n${cssDeclarations(light)}\n}\n@media (prefers-color-scheme: dark) {\n  :root {\n${cssDeclarations(dark)}\n  }\n}`;
}
