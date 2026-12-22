// Downloaded image (SYSTEM §2 M5, §4-6; PRD R23, R24): the portrait 2:3 poster, or the map alone at the chosen aspect.
// Layout follows the Figma frame SC5 내려받기 기본 (73:9458), poster preview 105:5276 (384x576), scaled 3.125x to 1200x1800.
// Text comes from `imageCopy` (English whatever the screen language), colours from the token palette only.
import { imageCopy } from '../design/copy';
import { PICTURE_LINE_WIDTH, PICTURE_TILE, pictureFor, type Picture } from '../design/pictures';
import { tokens, type MapTheme } from '../design/tokens';
import type { RenderConfig } from '../ir/config';
import type { MetroLayout, ReductionReport } from '../ir/types';
import { textWidth } from '../pipeline/layout';
import { placeQr, qrMatrix, qrPathData } from './qr';
import { FONT, LEGEND_COL, THEMES, esc, f, legendHeight, pushLegend, pushMapBody, renderSvg, type MapAspect } from './render';

/** Settings of the download window (SYSTEM §1 ArtOptions). M8 makes them; M5 and M7 read them. */
export interface ArtOptions {
  /** Map theme; paper by default whatever the screen colour mode (OPEN D22). */
  theme: 'paper' | 'night';
  /** Map aspect of the map-only image; the poster ignores it (OPEN FB13). */
  aspect: MapAspect;
  /** Poster on (default) or the map alone. */
  poster: boolean;
  /** `?repo=` link of a public repository; null for a private one, and then the poster has no QR. */
  shareLink: string | null;
  /** Last commit of the default branch (SYSTEM §1 LastCommit); null leaves the date line out. */
  lastCommit: { date: string } | null;
}

/** The parts of the Identity result the poster shows. `RepositoryIdentity` fits it. */
export interface PosterIdentity {
  archetype: { primary: string | null };
  /** Type name as shown: "Hub City", "The Modular Hub", or "Unclassified". */
  combined: string;
  /** Nearest and second type, formula A similarity (whole percent) and weak match (SYSTEM §1 IdentityResult, §4-5). */
  nearest: string;
  second: string;
  similarity: number;
  weak: boolean;
  urban: string;
  scale: string;
}

export interface ArtInput {
  layout: MetroLayout;
  report: ReductionReport;
  identity: PosterIdentity;
  /** Network complexity score, 0-100 (SYSTEM §1 IdentityResult.ncs). */
  ncs: number;
}

export const POSTER_SIZE = Object.freeze({ width: 1200, height: 1800 });

/** Figma preview units (384 wide) to poster units (1200 wide). */
const K = POSTER_SIZE.width / 384;
const u = (figma: number) => figma * K;

// Poster grid, from the Figma frame: padding 16, gap 12 between head, map, Identity and tail.
const PAD = u(16);
const CONTENT_W = POSTER_SIZE.width - 2 * PAD;
const GAP = u(12);
const HEAD_H = u(46);
const IDENTITY_H = u(118);
const TAIL_H = u(56);
const MAP_TOP = PAD + HEAD_H + GAP;
const MAP_H = POSTER_SIZE.height - 2 * PAD - HEAD_H - IDENTITY_H - TAIL_H - 3 * GAP;
const IDENTITY_TOP = MAP_TOP + MAP_H + GAP;
const TAIL_TOP = IDENTITY_TOP + IDENTITY_H + GAP;
const CELL_GAP = u(8);
const CELL_W = (CONTENT_W - CELL_GAP) / 2;
const CELL_H = u(55);
const CELL_PAD = u(8);
/** Smallest padding above and below the text of a cell that carries note lines (the Unclassified Type cell). */
const CELL_TEXT_PAD = u(4);
const PIC_W = u(48);
const PIC_H = u(36);
/** The QR box (quiet zone included) is the tail height square at the right edge; integers so modules land on whole units. */
const QR_BOX = Math.round(TAIL_H);
const QR_X = Math.round(PAD + CONTENT_W - QR_BOX);
const QR_Y = Math.round(TAIL_TOP);

// Text styles of the frame (UI/Title Small 20, Label Medium 14, Body and Label Small 12).
const TITLE = { size: u(20), line: u(26) };
const SMALL = { size: u(12), line: u(18) };
const VALUE = { size: u(14), line: u(21) };

/** Largest map scale on the poster, so a small map does not blow its labels up. */
const MAP_MAX_SCALE = 1.5;
/** Margin around the map inside the map area, in map units. */
const MAP_MARGIN = 24;
/** Narrowest map block, so the legend gets at least two columns. */
const MAP_MIN_W = 2 * LEGEND_COL + 2 * MAP_MARGIN;

/** Baseline of one line of text whose line box starts at `top`. */
const baseline = (top: number, style: { size: number; line: number }) => top + style.line / 2 + style.size * 0.35;

/** Font size that keeps `text` within `width`, never above `size`. Bold text runs about 10% wider than `textWidth`. */
function fitSize(text: string, size: number, width: number, bold: boolean): number {
  const w = textWidth(text, 1) * (bold ? 1.1 : 1);
  return w > 0 ? Math.min(size, width / w) : size;
}

/** `YYYY-MM-DD` of a commit date (ISO 8601 from the GitHub API), in UTC; null when it cannot be read. */
export function posterDate(date: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(date.trim());
  if (m) return m[1];
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function pushText(out: string[], cls: string, x: number, y: number, text: string, size: number, fill: string, bold: boolean): void {
  out.push(`<text class="${cls}" x="${f(x)}" y="${f(y)}" font-size="${f(size)}"${bold ? ' font-weight="700"' : ''} fill="${fill}">${esc(text)}</text>`);
}

/** One Identity picture tile at (x, y), scaled from the 160x120 tile to the poster picture size. */
function pushPicture(out: string[], pic: Picture, x: number, y: number): void {
  const c = tokens.palette.identity;
  out.push(`<g class="pic" transform="translate(${f(x)} ${f(y)}) scale(${f(PIC_W / PICTURE_TILE.width)})">`);
  out.push(`<rect width="${PICTURE_TILE.width}" height="${PICTURE_TILE.height}" fill="${c.tile}"/>`);
  for (const d of pic.regions) out.push(`<path d="${d}" fill="${c.region}"/>`);
  for (const d of pic.rails) {
    out.push(`<path d="${d}" fill="none" stroke="${c.rail}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${c.tile}" stroke-width="1.5" stroke-dasharray="4 3" stroke-linejoin="round"/>`);
  }
  for (const l of pic.lines)
    out.push(`<path d="${l.d}" fill="none" stroke="${c.lines[l.ink]}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of pic.stations) out.push(`<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${c.station}" stroke="${c.stationStroke}" stroke-width="${s.w}"/>`);
  out.push('</g>');
}

/** The Complexity picture: a bar filled to the score with 0 and 100 under it (Figma 72:1243). */
function pushComplexityPicture(out: string[], ncs: number, x: number, y: number): void {
  const c = tokens.palette.identity;
  const share = Math.min(1, Math.max(0, ncs / 100));
  out.push(`<g class="pic" transform="translate(${f(x)} ${f(y)}) scale(${f(PIC_W / PICTURE_TILE.width)})">`);
  out.push(`<rect width="${PICTURE_TILE.width}" height="${PICTURE_TILE.height}" fill="${c.tile}"/>`);
  out.push(`<rect x="20" y="41" width="120" height="12" rx="6" fill="${c.track}"/>`);
  out.push(`<rect x="20" y="41" width="${f(120 * share)}" height="12" rx="6" fill="${c.fill}"/>`);
  out.push(`<text x="20" y="74.2" font-size="12" fill="${c.tick}">${esc(imageCopy.complexityScale.low)}</text>`);
  out.push(`<text x="140" y="74.2" font-size="12" text-anchor="end" fill="${c.tick}">${esc(imageCopy.complexityScale.high)}</text>`);
  out.push('</g>');
}

/**
 * One Identity cell: rounded box, picture on the left, slot name over the value, then any note lines in the slot
 * style. Notes shrink the line boxes together until every line fits the cell; without notes the sizes are the frame's.
 */
function pushCell(
  out: string[],
  t: MapTheme,
  x: number,
  y: number,
  slot: string,
  value: string,
  picture: (px: number, py: number) => void,
  notes: string[] = [],
): void {
  out.push(`<g class="cell">`);
  out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(CELL_W)}" height="${f(CELL_H)}" rx="${f(u(6))}" fill="${t.city}"/>`);
  picture(x + CELL_PAD, y + (CELL_H - PIC_H) / 2);
  const textX = x + CELL_PAD + PIC_W + CELL_PAD;
  const textW = CELL_W - (textX - x) - CELL_PAD;
  const k = Math.min(1, (CELL_H - 2 * CELL_TEXT_PAD) / (SMALL.line + VALUE.line + notes.length * SMALL.line));
  const smallStyle = { size: SMALL.size * k, line: SMALL.line * k };
  const valueStyle = { size: VALUE.size * k, line: VALUE.line * k };
  const top = y + (CELL_H - smallStyle.line - valueStyle.line - notes.length * smallStyle.line) / 2;
  pushText(out, 'slot', textX, baseline(top, smallStyle), slot, fitSize(slot, smallStyle.size, textW, false), t.muted, false);
  pushText(out, 'value', textX, baseline(top + smallStyle.line, valueStyle), value, fitSize(value, valueStyle.size, textW, true), t.ink, true);
  notes.forEach((note, i) =>
    pushText(out, 'note', textX, baseline(top + smallStyle.line + valueStyle.line + i * smallStyle.line, smallStyle), note, fitSize(note, smallStyle.size, textW, false), t.muted, false),
  );
  out.push('</g>');
}

/** The map and its legend, scaled to fit the map area of the poster and centred in it. */
function pushPosterMap(out: string[], layout: MetroLayout, t: MapTheme, cfg: Pick<RenderConfig, 'showLabels' | 'showLegend'>): void {
  const { bounds } = layout;
  const net = layout.network;
  const mapW = Math.max(0, bounds.maxX - bounds.minX);
  const mapH = Math.max(0, bounds.maxY - bounds.minY);
  const blockW = Math.max(mapW + 2 * MAP_MARGIN, MAP_MIN_W);
  const cols = Math.max(1, Math.floor((blockW - 2 * MAP_MARGIN) / LEGEND_COL));
  const legendH = cfg.showLegend ? legendHeight(net.lines.length, cols) : 0;
  const blockH = mapH + 2 * MAP_MARGIN + legendH;
  const s = Math.min(CONTENT_W / blockW, MAP_H / blockH, MAP_MAX_SCALE);
  const x = PAD + (CONTENT_W - blockW * s) / 2;
  const y = MAP_TOP + (MAP_H - blockH * s) / 2;
  out.push(`<g class="map" transform="translate(${f(x)} ${f(y)}) scale(${Math.round(s * 1000) / 1000})">`);
  pushMapBody(out, layout, t, cfg.showLabels, (blockW - mapW) / 2 - bounds.minX, MAP_MARGIN - bounds.minY);
  if (legendH) pushLegend(out, net, t, MAP_MARGIN, mapH + 2 * MAP_MARGIN, cols, false);
  out.push('</g>');
}

const DEFAULT_RENDER: Pick<RenderConfig, 'showLabels' | 'showLegend'> = { showLabels: true, showLegend: true };

/**
 * The portrait 2:3 poster: repository name and last commit date, the map, the four Identity cells with their
 * pictures, `Drawn with Metrository`, and the share-link QR. No QR when `shareLink` is null, no date line when
 * `lastCommit` is null. Same input, same string.
 */
export function renderPoster(input: ArtInput, art: ArtOptions, cfg: Pick<RenderConfig, 'showLabels' | 'showLegend'> = DEFAULT_RENDER): string {
  const t = THEMES[art.theme] ?? THEMES.paper;
  const { width: W, height: H } = POSTER_SIZE;
  const { layout, identity } = input;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${t.bg}"/>`);

  // Head: repository name, then the last commit date.
  const title = `${layout.network.meta.owner}/${layout.network.meta.name}`;
  pushText(out, 'title', PAD, baseline(PAD, TITLE), title, fitSize(title, TITLE.size, CONTENT_W, true), t.ink, true);
  const date = art.lastCommit ? posterDate(art.lastCommit.date) : null;
  if (date) pushText(out, 'date', PAD, baseline(PAD + TITLE.line + u(2), SMALL), imageCopy.lastCommit(date), SMALL.size, t.muted, false);

  pushPosterMap(out, layout, t, cfg);

  // Identity: Type and City on the first row, Scale and Complexity on the second.
  const col2 = PAD + CELL_W + CELL_GAP;
  const row2 = IDENTITY_TOP + CELL_H + CELL_GAP;
  const typeValue = identity.archetype.primary === null ? imageCopy.unclassified : identity.combined;
  // Unclassified still names the nearest type and its similarity, and on a weak match the next type (PRD AC4-1, SYSTEM §4-5).
  const typeNotes =
    identity.archetype.primary === null
      ? [imageCopy.nearestType(identity.nearest, identity.similarity), ...(identity.weak ? [imageCopy.weakMatch(identity.second)] : [])]
      : [];
  out.push(`<g class="identity">`);
  pushCell(out, t, PAD, IDENTITY_TOP, imageCopy.slots.type, typeValue, (x, y) => pushPicture(out, pictureFor('type', identity.archetype.primary), x, y), typeNotes);
  pushCell(out, t, col2, IDENTITY_TOP, imageCopy.slots.urban, identity.urban, (x, y) => pushPicture(out, pictureFor('urban', identity.urban), x, y));
  pushCell(out, t, PAD, row2, imageCopy.slots.scale, identity.scale, (x, y) => pushPicture(out, pictureFor('scale', identity.scale), x, y));
  pushCell(out, t, col2, row2, imageCopy.slots.complexity, imageCopy.complexityValue(input.ncs), (x, y) => pushComplexityPicture(out, input.ncs, x, y));
  out.push('</g>');

  // Tail: where it was drawn and, for a public repository, the QR of the share link.
  const textW = (art.shareLink ? QR_X - GAP : PAD + CONTENT_W) - PAD;
  const lines = art.shareLink ? 2 : 1;
  const top = TAIL_TOP + (TAIL_H - lines * SMALL.line) / 2;
  pushText(out, 'drawn', PAD, baseline(top, SMALL), imageCopy.drawnWith, fitSize(imageCopy.drawnWith, SMALL.size, textW, true), t.ink, true);
  if (art.shareLink) {
    pushText(out, 'scan', PAD, baseline(top + SMALL.line, SMALL), imageCopy.scanHint, fitSize(imageCopy.scanHint, SMALL.size, textW, false), t.muted, false);
    const matrix = qrMatrix(art.shareLink);
    const p = placeQr(matrix.length, QR_X, QR_Y, QR_BOX);
    const q = tokens.palette.qr;
    out.push(`<g class="qr" data-link="${esc(art.shareLink)}" shape-rendering="crispEdges">`);
    out.push(`<rect x="${QR_X}" y="${QR_Y}" width="${QR_BOX}" height="${QR_BOX}" fill="${q.light}"/>`);
    out.push(`<path d="${qrPathData(matrix, p)}" fill="${q.dark}"/>`);
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}

/**
 * The downloaded image: the poster when `art.poster` is on, else the map alone (header, map, legend) at
 * `art.aspect`. Both leave out the page's hover hit areas.
 */
export function renderArt(input: ArtInput, art: ArtOptions, cfg: Pick<RenderConfig, 'showLabels' | 'showLegend'> = DEFAULT_RENDER): string {
  if (art.poster) return renderPoster(input, art, cfg);
  return renderSvg(input.layout, { ...cfg, theme: art.theme }, input.report, input.identity, { aspect: art.aspect, hitAreas: false });
}

/** Where the QR sits on the poster for a link of `count` modules per side (tests and QA read the path back with it). */
export function posterQrPlacement(count: number) {
  return placeQr(count, QR_X, QR_Y, QR_BOX);
}
