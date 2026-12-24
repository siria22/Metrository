// Identity pictures on the SC2 Identity card (Figma SC2 노선도 73:5785, picture tile 128×96).
// Shapes come from M9 pictures.ts, colours from the token palette, the same drawing as the poster cells.
import { cityTileBody } from '../design/city-art';
import type { CityId } from '../design/copy';
import { PICTURE_LINE_WIDTH, PICTURE_TILE, type Picture } from '../design/pictures';
import { tokens } from '../design/tokens';

/** One picture tile; `attrs` goes on the svg (the city's `data-city`). Rounded by the page's CSS (diff DF43). */
function tile(body: string[], attrs = ''): string {
  const { width, height } = PICTURE_TILE;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"${attrs} aria-hidden="true" focusable="false"><rect width="${width}" height="${height}" fill="${tokens.palette.identity.tile}"/>${body.join('')}</svg>`;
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
 * Diff DF42, DF43: the Complexity picture of the screen card and the example cards, the nearest city's day drawing
 * fitted into the same tile as the other three pictures, so all four share one box.
 */
export function cityPictureSvg(id: CityId): string {
  return tile([cityTileBody(id)], ` data-city="${id}"`);
}
