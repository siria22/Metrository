// Downloaded image (SYSTEM §2 M5, §4-6; PRD R23, R24, R28, R29, R30): the portrait 2:3 poster, or the map alone.
// Layout follows the Figma poster frame 153:2138 (384x576), scaled 3.125x to 1200x1800, as Sirius edited it in frame
// 226:1135 (diff DF44-DF46): the map image at the full width inside the poster padding, its head holding the share-link
// QR at the right and the last commit date above it, four small Identity cells with a note line each (diff DF28, DF39),
// and the metro data source line under them. Since v3 the Lines legend sits in a low band under the map (diff DF12,
// DF16) and solid rules wrap the head and that band (diff DF3). Text comes from `imageCopies` in the chosen image language
// (diff DF11), colours from the token file only.
import { CITY_TILE_FIT, cityArtContent } from '../design/city-art';
import { imageCopies, type CityId, type ImageCopy, type Locale } from '../design/copy';
import { textAdvance } from '../design/font';
import { PICTURE_LINE_WIDTH, PICTURE_TILE, pictureFor, type Picture } from '../design/pictures';
import { tokens } from '../design/tokens';
import type { ComplexityResult, Degree } from '../identity';
import { ARCHETYPES } from '../identity/archetypes';
import { cityG, complexitySign } from '../identity/complexity';
import type { RenderConfig } from '../ir/config';
import type { MetroLayout, ReductionReport } from '../ir/types';
import { LABEL_FONT } from '../pipeline/layout';
import { placeQr, qrMatrix, qrPathData, QR_QUIET, type QrPlacement } from './qr';
import {
  FONT,
  LEGEND_CAP,
  LEGEND_DESCENT,
  LEGEND_FONT,
  LEGEND_TITLE,
  THEMES,
  esc,
  f,
  fitSize,
  headLines,
  legendKeys,
  legendLastBaseline,
  lineBaseline,
  lineLabels,
  pushLegend,
  pushMapBody,
  pushRule,
  renderSvg,
  type HeadLine,
  type HeadStyle,
  type LegendRows,
  type MapAspect,
  type MapFrame,
} from './render';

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
  /** Last commit of the default branch (SYSTEM §1 LastCommit); null leaves the date out. */
  lastCommit: { date: string } | null;
  /** Image language of every text in the image (diff DF11); English when absent. */
  lang?: Locale;
}

/** The parts of the Identity result the poster cells show. `IdentityResult` fits it. */
export interface PosterIdentity {
  /** The type, and the second type mixed into it (the Type cell's structure line, diff DF25); none when absent. */
  archetype: { primary: string | null; secondary?: string | null };
  /** Type name as shown: "Hub City", "The Modular Hub", or "Unclassified". */
  combined: string;
  /** Nearest and second type and weak match (SYSTEM §1 IdentityResult, §4-5). */
  nearest: string;
  second: string;
  weak: boolean;
  /** How close the nearest type is (SYSTEM §4-5 v3). */
  degree: Degree;
  urban: string;
  scale: string;
  /**
   * G against real metros: G and the stations and lines it counted (`parts`, diff DF40), the nearest city, the relation
   * and the place on the strip (SYSTEM §1 ComplexityResult).
   */
  complexity: Pick<ComplexityResult, 'g' | 'parts' | 'nearest' | 'relation' | 'position'>;
}

export interface ArtInput {
  layout: MetroLayout;
  report: ReductionReport;
  identity: PosterIdentity;
  /**
   * The repository's map image frame, the screen's (diff DF18, M3 `MetroResult.frame`): the map-only image keeps its
   * size; the poster fits the map to its own map area.
   */
  frame?: MapFrame | null;
}

export const POSTER_SIZE = Object.freeze({ width: 1200, height: 1800 });

/** Figma preview units (384 wide) to poster units (1200 wide). */
const K = POSTER_SIZE.width / 384;
const u = (figma: number) => figma * K;

// Poster grid (Figma 153:2138): padding 16, gap 10 between the map image and the Identity cells.
const PAD = u(16);
const CONTENT_W = POSTER_SIZE.width - 2 * PAD;
const SECTION_GAP = u(10);

// The map image inside the poster (Figma 152:889 instance): padding 16, corner 3, the head, a gap of 8, the map.
const PANEL_PAD = u(16);
const PANEL_RADIUS = u(3);
const HEAD_GAP = u(8);
/**
 * Head text of the poster (Figma Poster/Repo 11, Poster/Meta 7, Poster/Brand 8), between rules 1.5 thick (diff DF3).
 * The head holds no legend since diff DF12; `legendScale` is unused there.
 */
const POSTER_HEAD: HeadStyle = Object.freeze({
  repo: u(11),
  meta: u(7),
  brand: u(8),
  slogan: u(7),
  lineGap: u(2),
  colGap: u(16),
  rowGap: u(6),
  legendScale: u(5) / 13,
  rule: u(1.5),
  ruleGap: u(4),
});
/**
 * The Lines legend band under the map (diff DF12, lowered by diff DF16): the head's rules above and below, rows of 13
 * units (legend scale 1; DF12 drew 15.6) 20 apart in six columns, or five when a line name would be cut at six, and
 * the notation rows in the last line row when they fit there. Gaps: 2.5 between a rule and the legend, 4 between the
 * map and the band (DF12: 4 and 8). The scale grows only so that the legend text is never smaller than the map's own
 * station labels (LABEL_FONT at the map's scale).
 */
const BAND = Object.freeze({
  scale: 1,
  gap: u(2.5),
  mapGap: u(4),
  cols: [6, 5] as const,
  rows: Object.freeze({ first: 23, step: 20, keyGap: 4, shareKeys: true }) satisfies LegendRows,
});

/**
 * The metro data source line (RISKS K3, decision ledger RC7): under the Identity cells, right-aligned to their right
 * edge, `SOURCE_GAP` below them, its line box ending at the poster padding (diff DF45 frees the tail it shared).
 */
const SOURCE_SIZE = u(5);
const SOURCE_GAP = u(4);
/** Largest map scale on the poster, so a small map does not blow its labels up. */
const MAP_MAX_SCALE = 2;
/** Margin around the map inside the map area, in map units (the layout bounds already hold the labels). */
const MAP_MARGIN = 8;

// Identity cells (Figma 153:2399 and its row): 173 wide, gap 6, padding 6, corner 3, picture slot 36x28 (48x28 for
// the city drawing, DF4), then the slot name, the value (bold) and the notes, at 6, 8 and 6 since diff DF44 (Figma
// 226:1135; 8, 10 and 8 before).
const CELL_GAP = u(6);
const CELL_W = (CONTENT_W - CELL_GAP) / 2;
const CELL_PAD = u(6);
const CELL_RADIUS = u(3);
const SLOT_H = u(28);
const PIC_W = u(36);
/**
 * The Complexity cell's picture slot, wider than the others: its text column starts after it. Since diff DF43 its
 * picture is a tile `PIC_W` wide at the slot's left, as the City picture above it; the slot keeps its width, so the
 * cell's text and height, and the map above the cells, do not move.
 */
const STRIP_W = u(48);
/** Diff DF43: the picture tiles' corner radius, the strip cards' `radius/xs` in poster units, as the cells' own. */
const PIC_RADIUS = u(tokens.light['radius/xs']);
const SLOT_GAP = u(6);
const LABEL_SIZE = u(6);
const VALUE_SIZE = u(8);
const NOTE_SIZE = u(6);
const LINE_HEIGHT = 1.5;

/** Left edge and width of the map image's inside: its head, map and legend band. */
const INNER_X = PAD + PANEL_PAD;
const INNER_W = CONTENT_W - 2 * PANEL_PAD;
/** Top of the head's first rule. */
const HEAD_TOP = PAD + PANEL_PAD;

/**
 * The poster head (diff DF44-DF46, Figma 226:1135). Left: the repository name with the branch in parentheses on its
 * baseline, `BRANCH_GAP` after it, then the stats line. Right: the brand mark and `Metrository` over the slogan,
 * right-aligned `QR_GAP` before the QR, which ends at the head's right edge. The last commit date sits right-aligned
 * above the head, in the middle of the panel's top padding. No scan line and no tail.
 */
const BRANCH_GAP = u(3);
const BRAND_MARK = u(7);
const BRAND_MARK_GAP = u(2);
const QR_GAP = u(5);
/**
 * QR box 28 (the pattern and its quiet zone) for a short link; integers so modules land on whole units. A link of up
 * to 62 bytes (version 4, 33 modules) fits it with 2-unit modules.
 */
const QR_BOX = Math.round(u(28));
/**
 * Smallest QR module, in poster units (diff DF48): 4 px in the PNG at `PNG_SCALE` 2, the floor RISKS K14 sets. A
 * longer link grows the QR box past `QR_BOX` to hold its modules at this size plus `QR_QUIET` modules on every side.
 */
const QR_MIN_MODULE = 2;
/** Top of the head's text, under the first rule. */
const HEAD_TEXT_TOP = HEAD_TOP + POSTER_HEAD.rule + POSTER_HEAD.ruleGap;
/** Height of the head's left column (the repository line over the stats line). */
const HEAD_LEFT_H = (POSTER_HEAD.repo + POSTER_HEAD.meta) * LINE_HEIGHT + POSTER_HEAD.lineGap;
/** Height of the head's right column (the brand line over the slogan). */
const HEAD_RIGHT_H = (POSTER_HEAD.brand + POSTER_HEAD.slogan) * LINE_HEIGHT + POSTER_HEAD.lineGap;
/** Top of the QR box, whatever its size: a `QR_BOX` box in the middle of the head's text height (diff DF45). */
const QR_Y = Math.round(HEAD_TEXT_TOP + (Math.max(HEAD_LEFT_H, QR_BOX) - QR_BOX) / 2);

/** Side of the QR box for `count` modules per side: `QR_BOX`, or more when its modules would fall under `QR_MIN_MODULE` (diff DF48). */
function qrBoxFor(count: number): number {
  return Math.max(QR_BOX, QR_MIN_MODULE * (count + 2 * QR_QUIET));
}

/** The head's geometry: the QR box (null without a share link) and the head's text height and whole height, both rules included. */
interface HeadBox {
  qr: { x: number; y: number; box: number } | null;
  textH: number;
  h: number;
}

/**
 * The poster head for a QR of `count` modules per side, or none (diff DF48). The QR box ends at the head's right edge
 * with its top at `QR_Y`; the head's text height is the tallest of the left column, the right column and the QR box,
 * so a long link's QR grows the head and the map takes what is left. A short link keeps the DF45 head exactly.
 */
function headBox(count: number | null): HeadBox {
  const s = POSTER_HEAD;
  const box = count === null ? null : qrBoxFor(count);
  const qr = box === null ? null : { x: Math.round(INNER_X + INNER_W - box), y: QR_Y, box };
  const textH = Math.max(HEAD_LEFT_H, HEAD_RIGHT_H, qr ? qr.y + qr.box - HEAD_TEXT_TOP : 0);
  return { qr, textH, h: s.rule + s.ruleGap + textH + s.ruleGap + s.rule };
}

/** Page, cell and text colours of the poster around the map image (Figma: the UI tokens of the theme's mode). */
const POSTER_INK = {
  paper: tokens.light,
  night: tokens.dark,
} as const;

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

/** Holds a space of a kept phrase while `wrap` splits at the others (a private-use character no copy text holds). */
const KEPT_SPACE = '\ue000';

/**
 * `text` broken into lines at spaces so each draws within `width`; a single word wider than that keeps a line. A
 * phrase of `keep` never breaks inside, so the line breaks before it instead (diff DF26: the Type cell's type names).
 */
function wrap(text: string, size: number, width: number, bold: boolean, keep: readonly string[] = []): string[] {
  const glued = keep.reduce((t, phrase) => t.split(phrase).join(phrase.split(' ').join(KEPT_SPACE)), text);
  const lines: string[] = [];
  let line = '';
  for (const word of glued.split(' ').map((w) => w.split(KEPT_SPACE).join(' '))) {
    const next = line ? `${line} ${word}` : word;
    if (!line || textAdvance(next, size, bold) <= width) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Scale of a 160x120 picture tile drawn `PIC_W` wide, as the transform writes it (0.7), so the city fits the tile drawn. */
const PIC_SCALE = Number(f(PIC_W / PICTURE_TILE.width));

/** The background of a picture tile in tile units, rounded by `PIC_RADIUS` (diff DF43). */
const tileRect = () => `<rect width="${PICTURE_TILE.width}" height="${PICTURE_TILE.height}" rx="${f(PIC_RADIUS / PIC_SCALE)}" fill="${tokens.palette.identity.tile}"/>`;

/** One Identity picture tile at (x, y), scaled from the 160x120 tile to the picture slot width. */
function pushPicture(out: string[], pic: Picture, x: number, y: number): void {
  const c = tokens.palette.identity;
  out.push(`<g class="pic" transform="translate(${f(x)} ${f(y)}) scale(${f(PIC_SCALE)})">`);
  out.push(tileRect());
  for (const d of pic.rails) {
    out.push(`<path d="${d}" fill="none" stroke="${c.rail}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${c.tile}" stroke-width="1.5" stroke-dasharray="4 3" stroke-linejoin="round"/>`);
  }
  for (const l of pic.lines)
    out.push(`<path d="${l.d}" fill="none" stroke="${c.lines[l.ink]}" stroke-width="${PICTURE_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of pic.stations) out.push(`<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${c.station}" stroke="${c.stationStroke}" stroke-width="${s.w}"/>`);
  out.push('</g>');
}

/**
 * The Complexity picture (ledger diff DF4): the nearest comparison city's day drawing (`cityArt(id, 'paper')`, drawn
 * without a nested svg: `cityArtContent`) in a picture tile the size of the other three cells' at (x, y), fitted and
 * centred as on the screen (diff DF42 over DF36, DF43: `CITY_TILE_FIT`), the same in both map themes.
 */
function pushCity(out: string[], id: CityId, x: number, y: number): void {
  const { scale, x: fx, y: fy } = CITY_TILE_FIT;
  out.push(`<g class="pic-city" transform="translate(${f(x)} ${f(y)}) scale(${f(PIC_SCALE)})">${tileRect()}</g>`);
  out.push(`<g class="city" transform="translate(${f(x + fx * PIC_SCALE)} ${f(y + fy * PIC_SCALE)}) scale(${Math.round(scale * PIC_SCALE * 10000) / 10000})" data-city="${id}">${cityArtContent(id, 'paper')}</g>`);
}

/** What one Identity cell says: its slot name, its value and the note lines under it. */
export interface CellText {
  slot: string;
  value: string;
  notes: string[];
}

/** A cell's text broken into the lines it draws, and the cell height that holds them. */
interface CellPlan {
  text: CellText;
  slotW: number;
  value: string[];
  notes: string[][];
  height: number;
}

/** `keep`: phrases no line breaks inside (the Type cell keeps every type name whole, diff DF26). */
function planCell(text: CellText, slotW: number, keep: readonly string[] = []): CellPlan {
  const textW = CELL_W - 2 * CELL_PAD - slotW - SLOT_GAP;
  const value = wrap(text.value, VALUE_SIZE, textW, true, keep);
  const notes = text.notes.filter(Boolean).map((n) => wrap(n, NOTE_SIZE, textW, false, keep));
  const noteLines = notes.reduce((a, n) => a + n.length, 0);
  const textH = (LABEL_SIZE + value.length * VALUE_SIZE + noteLines * NOTE_SIZE) * LINE_HEIGHT;
  return { text, slotW, value, notes, height: 2 * CELL_PAD + Math.max(SLOT_H, textH) };
}

/** One Identity cell of height `h`: box, picture slot on the left, then slot name, value and notes, top-aligned. */
function pushCell(out: string[], ink: (typeof POSTER_INK)[keyof typeof POSTER_INK], key: string, cell: CellPlan, x: number, y: number, h: number, picture: (px: number, py: number) => void): void {
  out.push(`<g class="cell" data-slot="${key}">`);
  out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(CELL_W)}" height="${f(h)}" rx="${f(CELL_RADIUS)}" fill="${ink['color/bg/subtle']}"/>`);
  picture(x + CELL_PAD, y + CELL_PAD);
  const textX = x + CELL_PAD + cell.slotW + SLOT_GAP;
  const textW = CELL_W - 2 * CELL_PAD - cell.slotW - SLOT_GAP;
  let top = y + CELL_PAD;
  const line = (cls: string, text: string, size: number, fill: string, bold: boolean) => {
    pushText(out, cls, textX, lineBaseline(top, size), text, fitSize(text, size, textW, bold), fill, bold);
    top += size * LINE_HEIGHT;
  };
  line('slot', cell.text.slot, LABEL_SIZE, ink['color/text/tertiary'], false);
  for (const v of cell.value) line('value', v, VALUE_SIZE, ink['color/text/primary'], true);
  for (const note of cell.notes) for (const n of note) line('note', n, NOTE_SIZE, ink['color/text/secondary'], false);
  out.push('</g>');
}

/** The map with its margin, in map units. */
function mapBlock(layout: MetroLayout): { w: number; h: number } {
  const { bounds } = layout;
  return { w: Math.max(0, bounds.maxX - bounds.minX) + 2 * MAP_MARGIN, h: Math.max(0, bounds.maxY - bounds.minY) + 2 * MAP_MARGIN };
}

/** Scale of the map in a map area w x h: as large as fits, at most `MAP_MAX_SCALE`. */
function posterMapScale(layout: MetroLayout, w: number, h: number): number {
  const block = mapBlock(layout);
  return Math.max(0, Math.min(w / block.w, h / block.h, MAP_MAX_SCALE));
}

/** The map scaled to fit the map area (x, y, w, h) of the poster, centred in it; station names grow with it (R29). */
function pushPosterMap(out: string[], layout: MetroLayout, t: (typeof THEMES)['paper'], showLabels: boolean, x: number, y: number, w: number, h: number): void {
  const { bounds } = layout;
  const { w: blockW, h: blockH } = mapBlock(layout);
  const s = posterMapScale(layout, w, h);
  out.push(`<rect class="poster-map-area" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="none"/>`);
  out.push(`<g class="map" transform="translate(${f(x + (w - blockW * s) / 2)} ${f(y + (h - blockH * s) / 2)}) scale(${Math.round(s * 1000) / 1000})">`);
  pushMapBody(out, layout, t, showLabels, MAP_MARGIN - bounds.minX, MAP_MARGIN - bounds.minY);
  out.push('</g>');
}

/**
 * The Type cell (diff DF6, DF25, DF28, DF39): the value is always a type name, the classified one or else the nearest,
 * and the note line follows the screen card's rule. A classified repository's note is the type's structure sentence
 * (with the second type when one shows); a closeness line would only repeat the value (DF28). An Unclassified one's
 * note is the closeness with the nearest type's shape, without the name the value already says (DF39, SYSTEM §4-5
 * v3). No unique-shape line (DF39 over DF7) and no next-type line.
 */
export function typeCell(identity: Pick<PosterIdentity, 'archetype' | 'combined' | 'nearest' | 'degree'>, copy: ImageCopy): CellText {
  const { primary, secondary = null } = identity.archetype;
  if (primary !== null) return { slot: copy.slots.type, value: identity.combined, notes: [copy.typeLine(primary, secondary)] };
  return { slot: copy.slots.type, value: identity.nearest, notes: [copy.closeToShape(identity.nearest, identity.degree)] };
}

/** What the four cells read from the Identity result. */
export type CellIdentity = Pick<PosterIdentity, 'archetype' | 'combined' | 'nearest' | 'degree' | 'urban' | 'scale' | 'complexity'>;

/**
 * The four cells' texts in poster order (Type, City, Scale, Complexity), each with one note line (diff DF28, DF39).
 * The Complexity cell is the screen's score card (diff DF22): the G with the stations and lines it counted (DF40) over
 * the sign line against the nearest metro (DF5). The first screen's example cards write the same texts (diff DF17).
 */
export function cellTexts(identity: CellIdentity, copy: ImageCopy): CellText[] {
  const c = identity.complexity;
  return [
    typeCell(identity, copy),
    { slot: copy.slots.urban, value: identity.urban, notes: [copy.urbanLine(identity.urban)] },
    { slot: copy.slots.scale, value: identity.scale, notes: [copy.scaleLine(identity.scale)] },
    { slot: copy.slots.complexity, value: copy.score(c.g, c.parts.S, c.parts.L), notes: [copy.compare(c.nearest, complexitySign(c.g, cityG(c.nearest), c.relation))] },
  ];
}

/**
 * Diff DF40: the units of a score value, each with the colon or comma after it (「22:」, 「역 80개,」, 「노선 12개」).
 * Each is kept on one line, so a line breaks only between them and never between a count and its noun; a thousands
 * comma has no space after it and stays inside its count.
 */
export const scoreUnits = (value: string): string[] => value.split(/(?<=[:,]) /);

/** A legend row's swatch, its gap and the space kept after the name, in legend units (render.ts LEGEND_LEAD + 12). */
const LEGEND_LEAD_TRAIL = 48;

/** How the legend band draws: its legend scale, its columns and its height across the map area, rules included. */
export interface BandPlan {
  scale: number;
  cols: number;
  height: number;
}

/**
 * Columns of the legend band at legend scale `k` (diff DF16): the most of six and five at which no line name is cut
 * and every notation row fits its column, else five (names then end in an ellipsis, `legendNames`).
 */
export function bandColumns(net: MetroLayout['network'], width: number, copy: ImageCopy, k: number): number {
  const rows = [...lineLabels(net).values(), ...legendKeys(net).map((key) => copy.keys[key])];
  const widest = Math.max(0, ...rows.map((r) => textAdvance(r, LEGEND_FONT)));
  return BAND.cols.find((n) => widest <= width / n / k - LEGEND_LEAD_TRAIL) ?? BAND.cols[BAND.cols.length - 1];
}

/** The legend band of `net` across `width` at legend scale `k`. */
function bandAt(net: MetroLayout['network'], width: number, copy: ImageCopy, k: number): BandPlan {
  const cols = bandColumns(net, width, copy, k);
  const height = 2 * POSTER_HEAD.rule + 2 * BAND.gap + (LEGEND_CAP - LEGEND_TITLE + legendLastBaseline(net, cols, BAND.rows) + LEGEND_DESCENT) * k;
  return { scale: k, cols, height };
}

/**
 * The legend band under a map area `width` wide whose height, given the band's height, is `areaFor(band)` (diff
 * DF16): at legend scale 1, or larger when the map's station labels would come out larger than the legend text. The
 * larger scale makes the band taller and so the map smaller, so its labels stay under the legend text. Null when there
 * is no legend to show.
 */
export function planBand(layout: MetroLayout, width: number, show: boolean, copy: ImageCopy, areaFor: (bandHeight: number) => number): BandPlan | null {
  const net = layout.network;
  if (!show || !net.lines.length) return null;
  const base = bandAt(net, width, copy, BAND.scale);
  const k = (LABEL_FONT * posterMapScale(layout, width, areaFor(base.height))) / LEGEND_FONT;
  return k > base.scale ? bandAt(net, width, copy, k) : base;
}

/**
 * The Lines legend band under the poster map (diff DF12, DF16): a rule, the legend across `width` in the plan's
 * columns, a rule. The rules are the head's (diff DF3).
 */
function pushLegendBand(out: string[], net: MetroLayout['network'], t: (typeof THEMES)['paper'], x: number, top: number, width: number, copy: ImageCopy, band: BandPlan): void {
  const { scale: k, cols } = band;
  const colW = width / cols / k;
  pushRule(out, t, x, top, width, POSTER_HEAD.rule);
  const at = top + POSTER_HEAD.rule + BAND.gap + (LEGEND_CAP - LEGEND_TITLE) * k;
  out.push(`<g class="poster-legend" data-cols="${cols}" transform="translate(${f(x)} ${f(at)}) scale(${Math.round(k * 1000) / 1000})">`);
  pushLegend(out, net, t, 0, 0, cols, false, colW, copy, colW - LEGEND_LEAD_TRAIL, BAND.rows);
  out.push('</g>');
  pushRule(out, t, x, top + band.height - POSTER_HEAD.rule, width, POSTER_HEAD.rule);
}

const DEFAULT_RENDER: Pick<RenderConfig, 'showLabels' | 'showLegend'> = { showLabels: true, showLegend: true };

/**
 * The brand mark (`public/favicon.svg`, 256 square) at (x, y), `BRAND_MARK` wide (diff DF45). A `<g>`, never a nested
 * svg (diff DF42); colours from `tokens.palette.brand`.
 */
function pushBrandMark(out: string[], x: number, y: number): void {
  const b = tokens.palette.brand;
  const line = (d: string, c: string) => `<path d="${d}" stroke="${c}" stroke-width="28" stroke-linecap="round" fill="none"/>`;
  out.push(`<g class="hd-mark" transform="translate(${f(x)} ${f(y)}) scale(${Math.round((BRAND_MARK / 256) * 100000) / 100000})">`);
  out.push(`<rect width="256" height="256" rx="48" fill="${b.base}"/>`);
  out.push(line('M48 128H208', b.blue) + line('M128 48V208', b.mint) + line('M68 188L188 68', b.yellow));
  out.push(`<circle cx="128" cy="128" r="32" fill="${b.base}" stroke="${b.ring}" stroke-width="16"/>`);
  out.push('</g>');
}

/** The poster's head text sizes: the repository line's two sizes and the stats line's, shrunk to `width` when too long. */
function headSizes(lines: HeadLine[], width: number): { repo: number; branch: number; stats: number } {
  const s = POSTER_HEAD;
  const repo = lines.find((l) => l.cls === 'hd-repo')!.text;
  const branch = lines.find((l) => l.cls === 'hd-branch')?.text;
  const stats = lines.find((l) => l.cls === 'hd-stats')!.text;
  const full = textAdvance(repo, s.repo, true) + (branch ? BRANCH_GAP + textAdvance(`(${branch})`, s.meta) : 0);
  const k = full > width ? width / full : 1;
  return { repo: s.repo * k, branch: s.meta * k, stats: fitSize(stats, s.meta, width, false) };
}

/**
 * The poster head (diff DF44-DF46, Figma 226:1135) between its two rules at (x, top, width): the repository name and
 * the branch in parentheses on one baseline over the stats line, at the left; the brand mark and `Metrository` over the
 * slogan, right-aligned before the share-link QR (or to the right edge when there is no QR); the last commit date
 * above the first rule, right-aligned. Its height is `head.h` whatever the text: the tallest of its two columns and
 * the QR box (diff DF48).
 */
function pushPosterHead(out: string[], t: (typeof THEMES)['paper'], lines: HeadLine[], date: string | null, copy: ImageCopy, head: HeadBox): void {
  const s = POSTER_HEAD;
  const x = INNER_X;
  const right = INNER_X + INNER_W;
  pushRule(out, t, x, HEAD_TOP, INNER_W, s.rule);
  if (date) {
    const dateTop = PAD + (PANEL_PAD - s.meta * LINE_HEIGHT) / 2;
    out.push(`<text class="hd-date" x="${f(right)}" y="${f(lineBaseline(dateTop, s.meta))}" font-size="${f(s.meta)}" text-anchor="end" fill="${t.muted}">${esc(date)}</text>`);
  }

  // Right column: brand mark and name, the slogan under them, right-aligned before the QR.
  const brandRight = head.qr ? head.qr.x - QR_GAP : right;
  const brandW = textAdvance(copy.brand, s.brand, true);
  const rightW = Math.max(BRAND_MARK + BRAND_MARK_GAP + brandW, textAdvance(copy.slogan, s.slogan));
  const top = HEAD_TEXT_TOP;
  pushBrandMark(out, brandRight - brandW - BRAND_MARK_GAP - BRAND_MARK, top + (s.brand * LINE_HEIGHT - BRAND_MARK) / 2);
  out.push(`<text class="hd-brand" x="${f(brandRight)}" y="${f(lineBaseline(top, s.brand))}" font-size="${f(s.brand)}" font-weight="700" text-anchor="end" fill="${t.ink}">${esc(copy.brand)}</text>`);
  const sloganTop = top + s.brand * LINE_HEIGHT + s.lineGap;
  out.push(`<text class="hd-slogan" x="${f(brandRight)}" y="${f(lineBaseline(sloganTop, s.slogan))}" font-size="${f(s.slogan)}" text-anchor="end" fill="${t.muted}">${esc(copy.slogan)}</text>`);

  // Left column: the repository line (name, then the branch on its baseline), then the stats line. Line boxes keep
  // their sizes when a long name shrinks, so the head keeps its height.
  const z = headSizes(lines, Math.max(0, brandRight - rightW - s.colGap - x));
  const repo = lines.find((l) => l.cls === 'hd-repo')!.text;
  const branch = lines.find((l) => l.cls === 'hd-branch')?.text;
  const stats = lines.find((l) => l.cls === 'hd-stats')!.text;
  const repoBase = lineBaseline(top, s.repo);
  out.push(`<text class="hd-repo" x="${f(x)}" y="${f(repoBase)}" font-size="${f(z.repo)}" font-weight="700" fill="${t.ink}">${esc(repo)}</text>`);
  if (branch) {
    const bx = x + textAdvance(repo, z.repo, true) + BRANCH_GAP * (z.repo / s.repo);
    out.push(`<text class="hd-branch" x="${f(bx)}" y="${f(repoBase)}" font-size="${f(z.branch)}" fill="${t.muted}">${esc(`(${branch})`)}</text>`);
  }
  const statsTop = top + s.repo * LINE_HEIGHT + s.lineGap;
  out.push(`<text class="hd-stats" x="${f(x)}" y="${f(lineBaseline(statsTop, s.meta))}" font-size="${f(z.stats)}" fill="${t.muted}">${esc(stats)}</text>`);
  pushRule(out, t, x, HEAD_TOP + head.h - s.rule, INNER_W, s.rule);
}

/** The share-link QR in the poster head: the light box `box` square at (`x`, `y`) and the dark modules of `matrix`. */
function pushQr(out: string[], link: string, matrix: boolean[][], box: { x: number; y: number; box: number }): void {
  const p = placeQr(matrix.length, box.x, box.y, box.box);
  const q = tokens.palette.qr;
  out.push(`<g class="qr" data-link="${esc(link)}" shape-rendering="crispEdges">`);
  out.push(`<rect x="${box.x}" y="${box.y}" width="${box.box}" height="${box.box}" fill="${q.light}"/>`);
  out.push(`<path d="${qrPathData(matrix, p)}" fill="${q.dark}"/>`);
  out.push('</g>');
}

/**
 * The portrait 2:3 poster (PRD R28, R29, R30): the map image with its head (repository, branch and stats on the left,
 * the brand, the slogan and the share-link QR on the right, between two rules, the last commit date above them; diff
 * DF44-DF46) at the full width inside the poster padding, the Lines legend band under the map (diff DF3, DF12), the
 * four Identity cells (Type, City, Scale, Complexity) with their note lines, and the metro data source line under
 * them. No QR when `shareLink` is null, no date when `lastCommit` is null. Text is in `art.lang` (diff DF11).
 * Same input, same string.
 */
export function renderPoster(input: ArtInput, art: ArtOptions, cfg: Pick<RenderConfig, 'showLabels' | 'showLegend'> = DEFAULT_RENDER): string {
  const t = THEMES[art.theme] ?? THEMES.paper;
  const ink = POSTER_INK[art.theme] ?? POSTER_INK.paper;
  const { width: W, height: H } = POSTER_SIZE;
  const { layout, identity } = input;
  const net = layout.network;
  const copy = imageCopies[art.lang ?? 'en'];
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${ink['color/bg/surface']}"/>`);

  // Identity cells, laid out first: their text sets their height, and the map image takes what is left.
  const c = identity.complexity;
  // The Type cell breaks a line before a type name, never inside one (diff DF26): the six names, which its value and
  // its structure sentence (the mixed form names two) write. The Complexity value breaks after a comma (DF40).
  const cells = cellTexts(identity, copy).map((text, i) => planCell(text, i === 3 ? STRIP_W : PIC_W, i === 0 ? ARCHETYPES : i === 3 ? scoreUnits(text.value) : []));
  const row1 = Math.max(cells[0].height, cells[1].height);
  const row2 = Math.max(cells[2].height, cells[3].height);
  // The source line ends at the poster padding and the cells sit right above it (diff DF45: no tail).
  const sourceTop = H - PAD - SOURCE_SIZE * LINE_HEIGHT;
  const cellsBottom = sourceTop - SOURCE_GAP;
  const cellsTop = cellsBottom - row1 - CELL_GAP - row2;

  // The map image: panel, head (with the QR, diff DF45), map area and legend band; the panel's bottom padding stays.
  const panelBottom = cellsTop - SECTION_GAP;
  out.push(`<rect class="poster-panel" x="${f(PAD)}" y="${f(PAD)}" width="${f(CONTENT_W)}" height="${f(panelBottom - PAD)}" rx="${f(PANEL_RADIUS)}" fill="${t.bg}"/>`);
  const innerX = INNER_X;
  const innerW = INNER_W;
  const date = art.lastCommit ? posterDate(art.lastCommit.date) : null;
  // The head keeps only the repository and brand columns; the legend goes to the band under the map (diff DF12).
  // A long link grows the QR box and the head with it (diff DF48).
  const matrix = art.shareLink ? qrMatrix(art.shareLink) : null;
  const head = headBox(matrix ? matrix.length : null);
  pushPosterHead(out, t, headLines(net, input.report, copy), date, copy, head);
  if (art.shareLink && matrix && head.qr) pushQr(out, art.shareLink, matrix, head.qr);
  const mapTop = HEAD_TOP + head.h + HEAD_GAP;
  const panelInnerBottom = panelBottom - PANEL_PAD;
  const band = planBand(layout, innerW, cfg.showLegend, copy, (h) => Math.max(0, panelInnerBottom - h - BAND.mapGap - mapTop));
  const bandTop = panelInnerBottom - (band?.height ?? 0);
  const mapBottom = band ? bandTop - BAND.mapGap : bandTop;
  pushPosterMap(out, layout, t, cfg.showLabels, innerX, mapTop, innerW, Math.max(0, mapBottom - mapTop));
  if (band) pushLegendBand(out, net, t, innerX, bandTop, innerW, copy, band);

  // Identity: Type and City on the first row, Scale and Complexity on the second.
  const col2 = PAD + CELL_W + CELL_GAP;
  const rowTop2 = cellsTop + row1 + CELL_GAP;
  const picTop = (y: number) => y + (SLOT_H - (PIC_W * PICTURE_TILE.height) / PICTURE_TILE.width) / 2;
  out.push(`<g class="identity">`);
  // The picture follows the type the value names: the nearest one when Unclassified (diff DF6).
  pushCell(out, ink, 'type', cells[0], PAD, cellsTop, row1, (x, y) => pushPicture(out, pictureFor('type', identity.archetype.primary ?? identity.nearest), x, picTop(y)));
  pushCell(out, ink, 'urban', cells[1], col2, cellsTop, row1, (x, y) => pushPicture(out, pictureFor('urban', identity.urban), x, picTop(y)));
  pushCell(out, ink, 'scale', cells[2], PAD, rowTop2, row2, (x, y) => pushPicture(out, pictureFor('scale', identity.scale), x, picTop(y)));
  pushCell(out, ink, 'complexity', cells[3], col2, rowTop2, row2, (x, y) => pushCity(out, c.nearest, x, picTop(y)));
  out.push('</g>');

  // The metro data source line under the cells, right-aligned to their right edge (diff DF45).
  const source = copy.metroSource;
  out.push(`<text class="source" x="${f(PAD + CONTENT_W)}" y="${f(lineBaseline(sourceTop, SOURCE_SIZE))}" font-size="${f(fitSize(source, SOURCE_SIZE, CONTENT_W, false))}" text-anchor="end" fill="${ink['color/text/secondary']}">${esc(source)}</text>`);
  out.push('</svg>');
  return out.join('\n');
}

/**
 * The downloaded image: the poster when `art.poster` is on, else the map image alone (head and map) at `art.aspect`
 * in the repository's frame, the one the screen shows (diff DF18). Both leave out the page's hover hit areas and
 * write their text in `art.lang`.
 */
export function renderArt(input: ArtInput, art: ArtOptions, cfg: Pick<RenderConfig, 'showLabels' | 'showLegend'> = DEFAULT_RENDER): string {
  if (art.poster) return renderPoster(input, art, cfg);
  return renderSvg(input.layout, { ...cfg, theme: art.theme }, input.report, { aspect: art.aspect, hitAreas: false, frame: input.frame ?? null, copy: imageCopies[art.lang ?? 'en'] });
}

/**
 * Where the QR sits on the poster for a link of `count` modules per side (tests and QA read the path back with it):
 * the modules' placement and the box they sit in, which grows with `count` past version 4 (diff DF48).
 */
export function posterQrPlacement(count: number): QrPlacement & { box: { x: number; y: number; size: number } } {
  const qr = headBox(count).qr!;
  return { ...placeQr(count, qr.x, qr.y, qr.box), box: { x: qr.x, y: qr.y, size: qr.box } };
}

/** The poster head's height with both rules, for a QR of `count` modules per side or none (tests read it, diff DF48). */
export function posterHeadHeight(count: number | null): number {
  return headBox(count).h;
}
