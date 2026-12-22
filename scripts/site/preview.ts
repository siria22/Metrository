// The 1200x630 link-preview image as SVG (S6; RISKS K13). `npm run preview-image` turns it into
// public/og-image.png. Text is the English image copy (PRD R24); colours are the night map theme and night
// line palette from the token file. The brand mark keeps its own asset colours, as on the screen.
import { imageCopy } from '../../src/design/copy';
import { MAP_FONT } from '../../src/design/font';
import { tokens } from '../../src/design/tokens';

export const PREVIEW_SIZE = { width: 1200, height: 630 } as const;

/**
 * Layers of the main icon (Figma 아이콘/메인 25:55) in drawing order: file, box inset, image inset for the
 * stroke overflow. The same table as LOGO_LAYERS in src/ui/view.ts, which places them with CSS `inset`.
 */
export const MARK_LAYERS: readonly (readonly [string, string, string])[] = [
  ['logo-base', '0', '0'],
  ['logo-blue-line', '25% 18.75% 62.5% 15.63%', '-14.06% -2.68%'],
  ['logo-mint-line', '37.5% 18.75% 37.5% 15.63%', '-7.03% -2.68%'],
  ['logo-yellow-line', '15.63% 62.5% 21.88% 25%', '-2.81% -14.06%'],
  ['logo-lavender-line', '43.75% 18.75% 21.88% 43.75%', '-5.11% -4.69%'],
  ['logo-interchange', '33.4% 58.4% 58.4% 33.4%', '-10.71%'],
  ['logo-interchange', '58.4% 33.4% 33.4% 58.4%', '-10.71%'],
  ['logo-blue-termini', '23.54% 17.29% 73.54% 14.16%', '-10% -0.43%'],
  ['logo-mint-termini', '57.91% 17.29% 36.04% 14.16%', '-4.84% -0.43%'],
  ['logo-yellow-termini', '14.16% 61.04% 20.41% 23.54%', '-0.45% -1.9%'],
  ['logo-lavender-termini', '42.29% 17.29% 20.41% 42.29%', '-0.79% -0.72%'],
];

const MARK_BOX = 512;

/** CSS inset shorthand (1 to 4 percentages) as [top, right, bottom, left] fractions. */
function inset(css: string): [number, number, number, number] {
  const v = css.trim().split(/\s+/).map((s) => parseFloat(s) / 100);
  const [t, r = t, b = t, l = r] = v;
  return [t, r, b, l];
}

/** One layer file placed as a nested <svg> in the 512 box, the way the screen's CSS insets place it. */
function markLayer(file: string, box: string, img: string): string {
  const [t, r, b, l] = inset(box);
  const x = l * MARK_BOX;
  const y = t * MARK_BOX;
  const w = (1 - l - r) * MARK_BOX;
  const h = (1 - t - b) * MARK_BOX;
  const [it, ir, ib, il] = inset(img);
  const open = file.match(/<svg\b[^>]*>/)?.[0] ?? '';
  const viewBox = open.match(/viewBox="([^"]+)"/)?.[1] ?? `0 0 ${w} ${h}`;
  // The layer files set fill="none" on the root; stroked paths inherit it.
  const fill = open.match(/\sfill="([^"]+)"/)?.[1];
  const body = file.replace(/^[\s\S]*?<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const f = (n: number) => +n.toFixed(2);
  return `<svg x="${f(x + il * w)}" y="${f(y + it * h)}" width="${f(w * (1 - il - ir))}" height="${f(h * (1 - it - ib))}" viewBox="${viewBox}" preserveAspectRatio="none" overflow="visible"${fill ? ` fill="${fill}"` : ''}>${body}</svg>`;
}

/**
 * The preview SVG. `mark` maps a layer name (`logo-base`, …) to the contents of `src/ui/assets/<name>.svg`;
 * layers it lacks are left out.
 */
export function previewSvg(mark: Readonly<Record<string, string>>): string {
  const { width, height } = PREVIEW_SIZE;
  const theme = tokens.palette.map.night;
  const lines = tokens.palette.nightLines;

  const markSize = 168;
  const markSvg = MARK_LAYERS.filter(([file]) => mark[file]).map(([file, box, img]) => markLayer(mark[file], box, img)).join('');

  // A small octilinear map on a 20px grid: three lines, two interchanges.
  const routes: [string, string][] = [
    [lines[0], 'M760 180 H880 L980 280 H1120'],
    [lines[2], 'M820 540 V440 L980 280 L1060 200 V100'],
    [lines[3], 'M760 360 H1000 L1080 440 V540'],
  ];
  const stops: [number, number][] = [
    [820, 180], [1050, 280], [820, 490], [1060, 150], [830, 360], [1040, 400], [1080, 490],
  ];
  const termini: [number, number][] = [
    [760, 180], [1120, 280], [820, 540], [1060, 100], [760, 360], [1080, 540],
  ];
  const interchanges: [number, number][] = [[980, 280], [900, 360]];

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="${theme.bg}"/>`,
    `<g transform="translate(96 104) scale(${markSize / MARK_BOX})">${markSvg}</g>`,
    `<text x="92" y="404" font-family="${MAP_FONT.replace(/"/g, "'")}" font-size="88" font-weight="800" fill="${theme.ink}">${imageCopy.brand}</text>`,
    `<text x="96" y="468" font-family="${MAP_FONT.replace(/"/g, "'")}" font-size="30" font-weight="500" fill="${theme.muted}">${imageCopy.slogan}</text>`,
    `<g fill="none" stroke-width="18" stroke-linecap="round" stroke-linejoin="round">`,
    ...routes.map(([color, d]) => `<path d="${d}" stroke="${color}"/>`),
    `</g>`,
    `<g fill="${theme.station}">`,
    ...stops.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6"/>`),
    ...termini.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10"/>`),
    `</g>`,
    `<g fill="${theme.bg}" stroke="${theme.station}" stroke-width="7">`,
    ...interchanges.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="16"/>`),
    `</g>`,
    `</svg>`,
  ].join('\n');
}
