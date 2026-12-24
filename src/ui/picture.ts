// Identity pictures on the SC2 Identity card (Figma SC2 노선도 73:5785, picture tile 128×96).
// Shapes come from M9 pictures.ts, colours from the token palette, the same drawing as the poster cells.
import { CITY_ART, cityPicture } from '../design/city-art';
import type { CityId } from '../design/copy';
import { PICTURE_LINE_WIDTH, PICTURE_TILE, type Picture } from '../design/pictures';
import { tokens } from '../design/tokens';

function tile(body: string[]): string {
  const { width, height } = PICTURE_TILE;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><rect width="${width}" height="${height}" fill="${tokens.palette.identity.tile}"/>${body.join('')}</svg>`;
}

/** One picture of the type, city or scale slot as an SVG string. */
export function pictureSvg(pic: Picture): string {
  const c = tokens.palette.identity;
  const out: string[] = [];
  for (const d of pic.rails) {
    out.push(`<path d="${d}" fill="none" stroke="${c.rail}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${c.tile}" stroke-width="1.5" stroke-dasharray="4 3" stroke-linejoin="round"/>`);
  }
  for (const l of pic.lines)
    out.push(`<path d="${l.d}" fill="none" stroke="${c.lines[l.ink]}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of pic.stations) out.push(`<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${c.station}" stroke="${c.stationStroke}" stroke-width="${s.w}"/>`);
  return tile(out);
}

/**
 * Diff DF36: the nearest city's drawing in the picture style for the Complexity card. The card shows the picture tiles
 * and the city drawing at the same width (`.pic`, 128px), so one tile unit is 132/160 drawing units.
 */
export function cardCityPicture(id: CityId): string {
  return cityPicture(id, CITY_ART.width / PICTURE_TILE.width);
}

/**
 * The same for the first screen's example cards, which show the tiles and the city drawing at the same height
 * (`.example-pic`, 56px): one tile unit is 72/120 drawing units.
 */
export function exampleCityPicture(id: CityId): string {
  return cityPicture(id, CITY_ART.height / PICTURE_TILE.height);
}
