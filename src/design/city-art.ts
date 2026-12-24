// The 15 comparison metros drawn as small schematics in Metrository's map style (ledger diff DF4, PRD R16, R19, R20,
// R30). Each is drawn from general knowledge as a few defining features (Seoul's green loop, Beijing's nested
// rectangles), never traced from an official map, and carries no text, logo or line name. Lines run at 0, 45 and 90
// degrees with round joins; stations are white dots ringed in ink; an interchange ring sits wherever two lines meet.
// Colours are slots (`{bg}`, `{line2}`) filled from the token file by `fillStrip`, so one drawing serves every map
// theme: the comparison row beside the repository's own map (`cityArt`). The Complexity slot of the screen card, the
// poster and the first screen's example cards draws the same sketch in the Identity picture style instead (diff DF36,
// `cityPicture`). Water is a pale blue band under the lines (diff DF37). No DOM: the screen and the poster use the
// same strings.
import type { CityId } from './copy';
import { PICTURE_INTERCHANGE, PICTURE_LINE_WIDTH, PICTURE_STATION, type PictureInk } from './pictures';
import { fillStrip } from './strip';
import { tokens, type MapThemeName } from './tokens';

/** One shared drawing size, so the screen row and the poster cell line every city up: 132 × 72, the strip card's. */
export const CITY_ART = Object.freeze({ width: 132, height: 72 });

/** Stroke of a line, the station dots and the water, in drawing units. */
const LINE_W = 2.2;
const STATION_R = 1.3;
const STATION_RING = 0.8;
const INTERCHANGE_R = 2.1;
const INTERCHANGE_RING = 0.9;
const WATER_W = 6;
/** Points closer than this are one interchange. */
const MERGE = 2.5;
/** Corner radius of the background (Figma `radius/xs`, as the strip card). */
const RADIUS = 3;

export type Pt = readonly [number, number];
/** A line colour: one of the twelve map line slots, or the theme's ink or muted grey. */
export type CityInk = `line${number}` | 'ink' | 'muted';

export interface CityLine {
  readonly ink: CityInk;
  readonly pts: readonly Pt[];
  /** The last point joins the first. */
  readonly loop?: boolean;
}

/** Water behind the lines, in the theme's water colour (diff DF37): a band along `pts`, or a filled `area`. */
export interface CityWater {
  readonly pts: readonly Pt[];
  readonly width?: number;
  readonly area?: boolean;
}

export interface CitySketch {
  readonly water: readonly CityWater[];
  readonly lines: readonly CityLine[];
}

/** A rectangle with its four corners cut at 45 degrees by `c`, clockwise from the top edge. */
function ring(x0: number, y0: number, x1: number, y1: number, c: number): Pt[] {
  return [
    [x0 + c, y0],
    [x1 - c, y0],
    [x1, y0 + c],
    [x1, y1 - c],
    [x1 - c, y1],
    [x0 + c, y1],
    [x0, y1 - c],
    [x0, y0 + c],
  ];
}

const L = (ink: CityInk, ...pts: Pt[]): CityLine => ({ ink, pts });
const O = (ink: CityInk, pts: Pt[]): CityLine => ({ ink, pts, loop: true });
const band = (...pts: Pt[]): CityWater => ({ pts });

// Line slots by hue (tokens.palette.lines): 0 red, 1 blue, 2 green, 3 orange, 4 purple, 5 teal, 6 ochre, 7 brown,
// 8 magenta, 9 azure, 10 lime, 11 navy.
export const CITY_SKETCHES: Readonly<Record<CityId, CitySketch>> = Object.freeze({
  seoul: {
    water: [band([0, 45], [132, 45])],
    lines: [
      O('line2', ring(28, 12, 104, 60, 14)),
      L('line11', [52, 6], [52, 30], [26, 56], [8, 56]),
      L('line9', [80, 6], [80, 20], [66, 34], [66, 66]),
      L('line3', [12, 8], [40, 36], [76, 36], [98, 58], [116, 58]),
      L('line4', [6, 32], [126, 32]),
    ],
  },
  tokyo: {
    water: [],
    lines: [
      O('line10', ring(28, 8, 104, 64, 16)),
      L('line0', [46, 4], [46, 42], [56, 52], [76, 52], [86, 42], [86, 4]),
      L('line9', [8, 28], [124, 28]),
      L('line3', [120, 12], [98, 34], [98, 58], [88, 68]),
      L('line4', [10, 62], [32, 62], [66, 28], [66, 16], [76, 6], [110, 6]),
      L('line2', [24, 4], [24, 20], [64, 60], [64, 68]),
      L('muted', [8, 44], [36, 44], [44, 36], [124, 36]),
    ],
  },
  london: {
    water: [band([0, 57], [44, 57], [50, 63], [82, 63], [90, 55], [132, 55])],
    lines: [
      O('line6', ring(26, 18, 106, 50, 10)),
      L('line0', [6, 38], [22, 38], [26, 34], [110, 34], [120, 24]),
      L('ink', [60, 4], [60, 58], [52, 66]),
      L('ink', [74, 4], [74, 10], [60, 24]),
      L('line11', [8, 8], [30, 8], [44, 22], [84, 22], [96, 10], [122, 10]),
      L('line9', [110, 6], [92, 24], [92, 46], [84, 54], [84, 66]),
    ],
  },
  paris: {
    water: [band([0, 40], [30, 40], [38, 48], [94, 48], [102, 40], [132, 40])],
    lines: [
      L('line1', [18, 32], [18, 24], [34, 8], [98, 8], [114, 24], [114, 40]),
      L('line10', [18, 32], [18, 48], [34, 64], [98, 64], [114, 48], [114, 40]),
      L('line6', [8, 36], [124, 36]),
      L('line4', [60, 4], [60, 30], [66, 36], [66, 68]),
      L('line9', [28, 4], [50, 26], [50, 68]),
      L('line8', [104, 4], [82, 26], [82, 50], [74, 58], [74, 68]),
      L('line11', [106, 62], [72, 28], [44, 28], [30, 14]),
      L('line2', [10, 18], [122, 18]),
      L('line3', [94, 4], [94, 26], [86, 34], [86, 66]),
      L('line5', [26, 54], [122, 54]),
    ],
  },
  'new-york': {
    water: [band([37, 0], [37, 72]), band([63, 0], [63, 32], [71, 40], [71, 72])],
    lines: [
      L('line1', [42, 6], [42, 46], [58, 62], [120, 62]),
      L('line0', [47, 6], [47, 44], [61, 58], [61, 67]),
      L('line3', [52, 6], [52, 42], [64, 54], [96, 54], [108, 66]),
      L('line2', [57, 6], [57, 40], [69, 52], [69, 67]),
      L('line4', [47, 18], [124, 18]),
      L('line3', [52, 26], [92, 26], [110, 8]),
      L('muted', [42, 34], [84, 34], [102, 52], [122, 52]),
      L('line6', [52, 11], [70, 11], [76, 5]),
    ],
  },
  moscow: {
    water: [],
    lines: [
      O('line7', ring(40, 10, 92, 62, 15)),
      L('line0', [100, 4], [38, 66]),
      L('line2', [56, 4], [56, 68]),
      L('line11', [6, 42], [126, 42]),
      L('line3', [82, 4], [74, 12], [74, 68]),
      L('line4', [20, 8], [80, 68]),
      L('line9', [8, 26], [64, 26]),
    ],
  },
  berlin: {
    water: [],
    lines: [
      O('line3', ring(24, 8, 108, 64, 18)),
      L('line4', [56, 4], [56, 68]),
      L('line11', [78, 4], [78, 40], [70, 48], [70, 68]),
      L('line0', [6, 44], [34, 44], [50, 28], [94, 28], [110, 12]),
      L('line9', [10, 16], [26, 16], [54, 44], [120, 44]),
      L('line10', [30, 52], [102, 52]),
      L('line7', [60, 36], [124, 36]),
    ],
  },
  madrid: {
    water: [],
    lines: [
      O('muted', ring(44, 8, 88, 52, 13)),
      O('line10', ring(8, 46, 36, 66, 6)),
      L('line9', [58, 4], [58, 40], [68, 50], [68, 66]),
      L('line0', [24, 30], [104, 30]),
      L('line6', [70, 4], [70, 30], [52, 48], [52, 66]),
      L('line2', [14, 16], [36, 16], [56, 36], [118, 36]),
      L('line11', [84, 4], [84, 22], [46, 60], [36, 60]),
    ],
  },
  beijing: {
    water: [],
    lines: [
      O('line9', ring(16, 6, 116, 66, 6)),
      O('line11', ring(44, 22, 88, 50, 4)),
      L('line0', [4, 36], [128, 36]),
      L('line5', [56, 4], [56, 68]),
      L('line8', [76, 4], [76, 68]),
    ],
  },
  shanghai: {
    water: [band([96, 72], [96, 52], [84, 40], [84, 24], [96, 12], [96, 0])],
    lines: [
      O('line4', ring(40, 12, 96, 60, 16)),
      L('line0', [62, 4], [62, 40], [48, 54], [48, 68]),
      L('line2', [6, 40], [26, 40], [30, 36], [126, 36]),
      L('line9', [78, 4], [78, 68]),
      L('line5', [24, 8], [46, 30]),
      L('line11', [12, 62], [40, 62], [52, 50]),
    ],
  },
  'hong-kong': {
    water: [band([0, 42], [132, 42])],
    lines: [
      L('line1', [12, 54], [120, 54]),
      L('line0', [44, 54], [44, 30], [28, 14], [10, 14]),
      L('line2', [44, 24], [58, 24], [72, 10], [110, 10]),
      L('line3', [36, 54], [36, 44], [20, 28], [8, 28]),
      L('line9', [54, 54], [62, 46], [62, 6]),
      L('line4', [98, 54], [98, 38], [116, 20]),
    ],
  },
  osaka: {
    water: [],
    lines: [
      O('line3', ring(34, 12, 98, 62, 14)),
      L('line0', [62, 4], [62, 68]),
      L('line4', [82, 4], [82, 40], [72, 50], [72, 68]),
      L('line2', [6, 40], [126, 40]),
      L('line1', [50, 24], [50, 68]),
      L('line8', [20, 50], [112, 50]),
    ],
  },
  'mexico-city': {
    water: [],
    lines: [
      L('line8', [6, 36], [126, 36]),
      L('line1', [6, 18], [72, 18], [72, 58], [64, 66]),
      L('line10', [50, 4], [50, 68]),
      L('line3', [28, 4], [28, 66]),
      L('line7', [16, 52], [122, 52]),
      L('line5', [96, 4], [96, 62]),
      L('line6', [118, 6], [84, 40], [84, 68]),
      L('line2', [60, 36], [60, 48], [76, 64]),
    ],
  },
  chicago: {
    water: [{ pts: [[124, 0], [124, 72]], width: 10 }],
    lines: [
      O('line7', ring(76, 26, 104, 46, 3)),
      L('line0', [96, 4], [96, 18], [90, 24], [90, 52], [80, 62], [80, 68]),
      L('line1', [8, 8], [24, 8], [50, 34], [84, 34], [84, 52], [78, 58], [8, 58]),
      L('line2', [6, 40], [76, 40]),
      L('line2', [100, 46], [100, 56], [112, 68]),
      L('line7', [78, 26], [78, 16], [66, 4], [54, 4]),
      L('line4', [102, 26], [110, 18], [110, 6]),
      L('line3', [80, 46], [80, 50], [62, 68]),
      L('line8', [76, 44], [8, 44]),
    ],
  },
  barcelona: {
    water: [{ pts: [[70, 72], [132, 10], [132, 69], [129, 72]], area: true }],
    lines: [
      L('line0', [8, 58], [30, 58], [54, 34], [96, 34], [110, 20]),
      L('line2', [6, 26], [18, 26], [38, 46], [46, 46], [54, 38], [54, 20], [70, 4]),
      L('line1', [14, 64], [66, 12], [94, 12]),
      L('line4', [40, 52], [70, 22], [122, 22]),
      L('line6', [36, 66], [62, 66], [96, 32]),
    ],
  },
});

const segments = (l: CityLine): [Pt, Pt][] => {
  const out: [Pt, Pt][] = l.pts.slice(1).map((p, i) => [l.pts[i], p]);
  if (l.loop && l.pts.length > 2) out.push([l.pts[l.pts.length - 1], l.pts[0]]);
  return out;
};

/** Where segment ab meets segment cd, or null when they miss or run side by side. */
function meet(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = c[0] - a[0];
  const qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return [a[0] + t * rx, a[1] + t * ry];
}

const near = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < MERGE;

/** Every point where two different lines of a sketch meet or touch, nearby points merged. */
export function cityInterchanges(s: CitySketch): Pt[] {
  const out: Pt[] = [];
  s.lines.forEach((a, i) =>
    s.lines.slice(i + 1).forEach((b) => {
      for (const [p, q] of segments(a))
        for (const [r, t] of segments(b)) {
          const m = meet(p, q, r, t);
          if (m && !out.some((o) => near(o, m))) out.push(m);
        }
    }),
  );
  return out;
}

/** The ends of the lines that are not loops, where no interchange already stands. */
export function cityTermini(s: CitySketch, interchanges: readonly Pt[] = cityInterchanges(s)): Pt[] {
  const out: Pt[] = [];
  for (const l of s.lines) {
    if (l.loop) continue;
    for (const p of [l.pts[0], l.pts[l.pts.length - 1]]) if (!interchanges.some((o) => near(o, p)) && !out.some((o) => near(o, p))) out.push(p);
  }
  return out;
}

const n = (v: number) => String(Math.round(v * 10) / 10);
const d = (pts: readonly Pt[], close = false) => `${pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${n(p[0])} ${n(p[1])}`).join('')}${close ? 'Z' : ''}`;

/** A city's drawing with colour slots, the string `cityArt` fills. Same sketch, same string. */
export function cityTemplate(id: CityId): string {
  const s = CITY_SKETCHES[id];
  const { width: W, height: H } = CITY_ART;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" data-city="${id}">`];
  out.push(`<rect width="${W}" height="${H}" rx="${RADIUS}" fill="{bg}"/>`);
  out.push(...waterPaths(s, '{water}'));
  for (const l of s.lines) out.push(`<path d="${d(l.pts, l.loop)}" fill="none" stroke="{${l.ink}}" stroke-width="${LINE_W}" stroke-linecap="round" stroke-linejoin="round"/>`);
  const inter = cityInterchanges(s);
  for (const p of inter) out.push(`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${INTERCHANGE_R}" fill="{station}" stroke="{ink}" stroke-width="${INTERCHANGE_RING}"/>`);
  for (const p of cityTermini(s, inter)) out.push(`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${STATION_R}" fill="{station}" stroke="{ink}" stroke-width="${STATION_RING}"/>`);
  out.push('</svg>');
  return out.join('');
}

/** A city's drawing in the colours of map theme `theme` (paper by default). */
export function cityArt(id: CityId, theme: MapThemeName = 'paper'): string {
  return fillStrip(cityTemplate(id), theme);
}

/** The water of a sketch in colour `fill`: bands and areas keep their shapes and places in every style (diff DF37). */
function waterPaths(s: CitySketch, fill: string): string[] {
  return s.water.map((w) =>
    w.area ? `<path d="${d(w.pts, true)}" fill="${fill}"/>` : `<path d="${d(w.pts)}" fill="none" stroke="${fill}" stroke-width="${w.width ?? WATER_W}" stroke-linejoin="round"/>`,
  );
}

/**
 * Diff DF36: the Identity picture ink that draws each line colour of a sketch, the nearest of the four picture inks
 * by hue: red, orange, ochre and brown go amber; purple, magenta, navy and the ink line indigo; teal and azure blue;
 * lime green. The muted grey line takes the pictures' rail grey.
 */
const PICTURE_INKS: Readonly<Record<string, PictureInk | 'rail'>> = Object.freeze({
  line0: 'amber',
  line1: 'blue',
  line2: 'green',
  line3: 'amber',
  line4: 'indigo',
  line5: 'blue',
  line6: 'amber',
  line7: 'amber',
  line8: 'indigo',
  line9: 'blue',
  line10: 'green',
  line11: 'indigo',
  ink: 'indigo',
  muted: 'rail',
});

/** Sizes to two decimals: a picture unit under 1 shrinks the marks to fractions the one-decimal `n` would round off. */
const n2 = (v: number) => String(Math.round(v * 100) / 100);

/**
 * Diff DF36: a city's drawing in the Identity picture style, for the Complexity slot of the screen card, the poster and
 * the first screen's example cards: the picture tile's background (no rounded corners), the four picture inks, the
 * picture line width and the picture station marks (white with a dark rim, interchanges larger), and DF37's water.
 * `unit` is the length of one picture tile unit in drawing units where the drawing is shown next to the pictures, so
 * lines and marks come out as wide on screen as theirs. Same in both map themes, like the pictures. Same sketch and
 * unit, same string.
 */
export function cityPicture(id: CityId, unit: number): string {
  const s = CITY_SKETCHES[id];
  const c = tokens.palette.identity;
  const ink = (i: CityInk) => {
    const p = PICTURE_INKS[i] ?? 'indigo';
    return p === 'rail' ? c.rail : c.lines[p];
  };
  const { width: W, height: H } = CITY_ART;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" data-city="${id}">`];
  out.push(`<rect width="${W}" height="${H}" fill="${c.tile}"/>`);
  out.push(...waterPaths(s, c.water));
  for (const l of s.lines) out.push(`<path d="${d(l.pts, l.loop)}" fill="none" stroke="${ink(l.ink)}" stroke-width="${n2(PICTURE_LINE_WIDTH * unit)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  const mark = (p: Pt, m: { r: number; w: number }) => `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n2(m.r * unit)}" fill="${c.station}" stroke="${c.stationStroke}" stroke-width="${n2(m.w * unit)}"/>`;
  const inter = cityInterchanges(s);
  for (const p of inter) out.push(mark(p, PICTURE_INTERCHANGE));
  for (const p of cityTermini(s, inter)) out.push(mark(p, PICTURE_STATION));
  out.push('</svg>');
  return out.join('');
}
