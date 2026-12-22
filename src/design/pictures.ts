// Identity pictures (M9): one small metro drawing for every value of the four Identity slots on the poster
// (OPEN D23: a picture for every value). Coordinates are in a 160x120 tile; the renderer scales the tile and
// takes the colours from tokens.ts `palette.identity`, so this file holds shapes only.
//
// Unclassified, Single City and Town copy the Figma assets 72:1240, 72:1241 and 72:1242 (Assets page 66:2).
// The draft has only those three; the other twelve are drawn here in the same vocabulary: 4-unit lines with
// round caps on 45-degree angles, white stations with a dark rim, a larger rim for interchanges, pale city areas.
// The Complexity slot has no table entry: the renderer draws its bar from the score (Figma 72:1243).

export type PictureInk = 'indigo' | 'blue' | 'green' | 'amber';

export interface PictureLine {
  readonly ink: PictureInk;
  /** Path data; several subpaths may form one line (the dotted tails of Unclassified). */
  readonly d: string;
}

export interface PictureStation {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Rim width. */
  readonly w: number;
}

export interface Picture {
  /** City areas, filled, drawn first. */
  readonly regions: readonly string[];
  /** Intercity rail, drawn as a dashed track above the areas. */
  readonly rails: readonly string[];
  readonly lines: readonly PictureLine[];
  /** Drawn in order, after every line. */
  readonly stations: readonly PictureStation[];
}

export const PICTURE_TILE = { width: 160, height: 120 } as const;
export const PICTURE_LINE_WIDTH = 4;

const st = (x: number, y: number, r = 3.3, w = 1.6): PictureStation => ({ x, y, r, w });
const ix = (x: number, y: number, r = 5.5, w = 2): PictureStation => ({ x, y, r, w });
const pic = (p: Partial<Picture> & Pick<Picture, 'lines' | 'stations'>): Picture => ({ regions: [], rails: [], ...p });

const roundRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;

/** Type slot, keyed by the primary archetype name; `Unclassified` when there is none. */
const type: Readonly<Record<string, Picture>> = {
  // Figma 72:1240.
  Unclassified: pic({
    lines: [
      { ink: 'indigo', d: 'M23 34H46L64 52H91L109 34M109 34H110.5M116.5 34H119.5M125.5 34H128.5M134.5 34H136' },
      { ink: 'green', d: 'M27 89H46L73 62V39M73 39V37.5M73 21V22.5M73 28.5V31.5' },
      { ink: 'amber', d: 'M87 98V81L105 63H132M132 63V64.33M132 87V85.67M132 69.67V72.33M132 77.67V80.33' },
    ],
    stations: [
      st(23, 34, 4.5, 2),
      st(46, 34, 4.5, 2),
      st(109, 34, 4.5, 2),
      st(27, 89, 4.5, 2),
      st(55, 80, 4.5, 2),
      st(73, 21, 4.5, 2),
      ix(73, 52),
      st(87, 98, 4.5, 2),
      st(105, 63, 4.5, 2),
      st(132, 87, 4.5, 2),
    ],
  }),
  'Hub City': pic({
    lines: [
      { ink: 'indigo', d: 'M28 60H132' },
      { ink: 'blue', d: 'M80 16V104' },
      { ink: 'green', d: 'M44 24L116 96' },
      { ink: 'amber', d: 'M44 96L116 24' },
    ],
    stations: [st(28, 60), st(54, 60), st(106, 60), st(132, 60), st(80, 16), st(80, 38), st(80, 82), st(80, 104), st(44, 24), st(116, 96), st(44, 96), st(116, 24), ix(80, 60, 6.5)],
  }),
  'Linear Town': pic({
    lines: [{ ink: 'indigo', d: 'M18 76H48L64 60H96L112 44H142' }],
    stations: [st(18, 76), st(33, 76), st(48, 76), st(80, 60), st(96, 60), st(127, 44), st(142, 44)],
  }),
  'Loop Network': pic({
    lines: [
      { ink: 'green', d: 'M56 24H104L128 48V72L104 96H56L32 72V48Z' },
      { ink: 'amber', d: 'M16 60H144' },
    ],
    stations: [st(56, 24), st(104, 24), st(104, 96), st(56, 96), st(16, 60), st(80, 60), st(144, 60), ix(32, 60), ix(128, 60)],
  }),
  'Grid City': pic({
    lines: [
      { ink: 'indigo', d: 'M24 44H136' },
      { ink: 'green', d: 'M24 80H136' },
      { ink: 'blue', d: 'M60 16V104' },
      { ink: 'amber', d: 'M100 16V104' },
    ],
    stations: [st(24, 44), st(136, 44), st(24, 80), st(136, 80), st(60, 16), st(60, 104), st(100, 16), st(100, 104), ix(60, 44), ix(100, 44), ix(60, 80), ix(100, 80)],
  }),
  'Modular Metropolis': pic({
    lines: [
      { ink: 'green', d: 'M22 24H50V48H22Z' },
      { ink: 'amber', d: 'M110 24H138V48H110Z' },
      { ink: 'blue', d: 'M66 74H94V98H66Z' },
      { ink: 'indigo', d: 'M50 36H110M80 36V74' },
    ],
    stations: [
      st(22, 24),
      st(50, 24),
      st(22, 48),
      st(50, 48),
      st(110, 24),
      st(138, 24),
      st(110, 48),
      st(138, 48),
      st(66, 74),
      st(94, 74),
      st(66, 98),
      st(94, 98),
      st(80, 36),
      ix(50, 36),
      ix(110, 36),
      ix(80, 74),
    ],
  }),
  'Branching City': pic({
    lines: [
      { ink: 'blue', d: 'M80 14V44' },
      { ink: 'indigo', d: 'M80 44L50 74V104' },
      { ink: 'green', d: 'M80 44L110 74V104' },
      { ink: 'amber', d: 'M50 74L30 94M110 74L130 94' },
    ],
    stations: [st(80, 14), st(50, 104), st(110, 104), st(30, 94), st(130, 94), ix(80, 44), ix(50, 74), ix(110, 74)],
  }),
};

/** City slot, keyed by the urban structure name. */
const urban: Readonly<Record<string, Picture>> = {
  // Figma 72:1241.
  'Single City': pic({
    regions: [
      'M39 13H112C124.7 13 133.7 18.7 139 30C144.3 42 146 56.7 144 74C142.7 88.7 135.3 98.7 122 104C112.7 108 100.7 109 86 107L42 106C28.7 105.3 20.3 99 17 87C13.7 74.3 13.3 59.7 16 43C18 25.7 25.7 15.7 39 13Z',
    ],
    lines: [
      { ink: 'indigo', d: 'M32 31H51L109 89H128' },
      { ink: 'blue', d: 'M68 23L80 35V84L94 98' },
      { ink: 'green', d: 'M28 76V66L34 60H120L132 48' },
      { ink: 'amber', d: 'M45 95L110 30H126' },
    ],
    stations: [
      st(32, 31),
      st(62, 42),
      st(104, 84),
      st(128, 89),
      st(68, 23),
      st(80, 40),
      st(80, 81),
      st(94, 98),
      st(28, 76),
      st(49, 60),
      st(110, 60),
      st(132, 48),
      st(45, 95),
      st(59, 81),
      st(100, 40),
      st(126, 30),
      ix(80, 60, 6.5),
    ],
  }),
  'Metropolitan Area': pic({
    regions: [roundRect(24, 14, 112, 92, 18)],
    lines: [
      { ink: 'indigo', d: 'M12 60H148' },
      { ink: 'blue', d: 'M50 24V60' },
      { ink: 'green', d: 'M110 96V60' },
      { ink: 'amber', d: 'M80 26V94' },
    ],
    stations: [st(12, 60), st(148, 60), st(50, 24), st(50, 42), st(110, 96), st(110, 78), st(80, 26), st(80, 94), ix(50, 60), ix(110, 60), ix(80, 60, 6.5)],
  }),
  'Intercity Network': pic({
    regions: [roundRect(10, 22, 60, 76, 16), roundRect(90, 22, 60, 76, 16)],
    rails: ['M60 48L72 60H88L100 72'],
    lines: [
      { ink: 'indigo', d: 'M20 48H60' },
      { ink: 'green', d: 'M40 32V88' },
      { ink: 'blue', d: 'M100 72H140' },
      { ink: 'amber', d: 'M120 32V88' },
    ],
    stations: [st(20, 48), st(60, 48), st(40, 32), st(40, 88), st(100, 72), st(140, 72), st(120, 32), st(120, 88), ix(40, 48), ix(120, 72)],
  }),
  Archipelago: pic({
    regions: [roundRect(8, 10, 64, 46, 14), roundRect(88, 10, 64, 46, 14), roundRect(44, 64, 72, 46, 14)],
    lines: [
      { ink: 'indigo', d: 'M20 33H60' },
      { ink: 'green', d: 'M100 33H140' },
      { ink: 'amber', d: 'M56 87H104' },
    ],
    stations: [st(20, 33), st(40, 33), st(60, 33), st(100, 33), st(120, 33), st(140, 33), st(56, 87), st(80, 87), st(104, 87)],
  }),
};

/** Scale slot, keyed by the network scale name. */
const scale: Readonly<Record<string, Picture>> = {
  Village: pic({
    lines: [{ ink: 'green', d: 'M48 72L64 56H112' }],
    stations: [st(48, 72), st(80, 56), st(112, 56)],
  }),
  // Figma 72:1242.
  Town: pic({
    lines: [
      { ink: 'indigo', d: 'M46 46H64L94 76H114' },
      { ink: 'green', d: 'M58 84V72L92 38H106' },
    ],
    stations: [st(46, 46, 3.2, 1.5), st(114, 76, 3.2, 1.5), st(58, 84, 3.2, 1.5), st(106, 38, 3.2, 1.5), ix(74, 56, 4, 1.5), st(94, 76, 3.2, 1.5)],
  }),
  City: pic({
    lines: [
      { ink: 'indigo', d: 'M28 38H56L86 68H132' },
      { ink: 'green', d: 'M46 98V84L100 30H128' },
      { ink: 'blue', d: 'M110 16V104' },
    ],
    stations: [st(28, 38), st(132, 68), st(46, 98), st(128, 30), st(110, 16), st(110, 104), st(110, 86), ix(74, 56), ix(110, 30), ix(110, 68)],
  }),
  Metropolis: pic({
    lines: [
      { ink: 'amber', d: 'M60 30H100L122 52V68L100 90H60L38 68V52Z' },
      { ink: 'indigo', d: 'M12 60H148' },
      { ink: 'blue', d: 'M80 10V110' },
      { ink: 'green', d: 'M34 106L130 10' },
    ],
    stations: [
      st(12, 60),
      st(148, 60),
      st(80, 10),
      st(80, 110),
      st(34, 106),
      st(130, 10),
      ix(38, 60),
      ix(122, 60),
      ix(80, 30),
      ix(80, 90),
      ix(105, 35),
      ix(55, 85),
      ix(80, 60, 6.5),
    ],
  }),
};

export const identityPictures = { type, urban, scale } as const;

export type PictureSlot = keyof typeof identityPictures;

/** The picture for a slot value; Unclassified for an unknown type, Single City and Town for unknown city and scale values. */
export function pictureFor(slot: PictureSlot, value: string | null): Picture {
  const table = identityPictures[slot];
  const fallback = slot === 'type' ? 'Unclassified' : slot === 'urban' ? 'Single City' : 'Town';
  return (value !== null && table[value]) || table[fallback];
}
