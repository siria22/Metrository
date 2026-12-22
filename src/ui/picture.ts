// Identity pictures on the SC2 Identity card (Figma SC2 노선도 73:5785, picture tile 128×96).
// Shapes come from M9 pictures.ts, colours from the token palette, the same drawing as the poster cells.
import { PICTURE_LINE_WIDTH, PICTURE_TILE, type Picture } from '../design/pictures';
import { tokens } from '../design/tokens';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function tile(body: string[]): string {
  const { width, height } = PICTURE_TILE;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><rect width="${width}" height="${height}" fill="${tokens.palette.identity.tile}"/>${body.join('')}</svg>`;
}

/** One picture of the type, city or scale slot as an SVG string. */
export function pictureSvg(pic: Picture): string {
  const c = tokens.palette.identity;
  const out: string[] = [];
  for (const d of pic.regions) out.push(`<path d="${d}" fill="${c.region}"/>`);
  for (const d of pic.rails) {
    out.push(`<path d="${d}" fill="none" stroke="${c.rail}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${c.tile}" stroke-width="1.5" stroke-dasharray="4 3" stroke-linejoin="round"/>`);
  }
  for (const l of pic.lines)
    out.push(`<path d="${l.d}" fill="none" stroke="${c.lines[l.ink]}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of pic.stations) out.push(`<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${c.station}" stroke="${c.stationStroke}" stroke-width="${s.w}"/>`);
  return tile(out);
}

/** The complexity picture: a bar filled to the score with the two scale ends under it (Figma 72:1243). */
export function complexitySvg(ncs: number, low: string, high: string): string {
  const c = tokens.palette.identity;
  const share = Math.min(1, Math.max(0, ncs / 100));
  return tile([
    `<rect x="20" y="41" width="120" height="12" rx="6" fill="${c.track}"/>`,
    `<rect x="20" y="41" width="${Math.round(120 * share * 10) / 10}" height="12" rx="6" fill="${c.fill}"/>`,
    `<text x="20" y="74.2" font-size="12" fill="${c.tick}">${esc(low)}</text>`,
    `<text x="140" y="74.2" font-size="12" text-anchor="end" fill="${c.tick}">${esc(high)}</text>`,
  ]);
}
