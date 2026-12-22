import { copy } from '../design/copy';
import type { RenderConfig } from '../ir/config';
import type { RepositoryIdentity } from '../identity';
import type { MetroLayout, Point, ReductionReport } from '../ir/types';
import { LABEL_FONT, textWidth } from '../pipeline/layout';

export const LINE_COLORS = [
  '#E3242B',
  '#0067B1',
  '#00A84D',
  '#F28C00',
  '#8E44AD',
  '#00A0B0',
  '#C9A100',
  '#9B5523',
  '#E6007E',
  '#6D7B8D',
  '#7BB31A',
  '#1B2F8F',
];

const THEMES = {
  paper: { bg: '#F6F3EC', ink: '#1D1D1F', muted: '#6B6B70', station: '#FFFFFF', passage: '#1D1D1F', city: '#ECE7DC', rail: '#8A8A90' },
  night: { bg: '#13151D', ink: '#ECEFF4', muted: '#9AA0AE', station: '#FFFFFF', passage: '#ECEFF4', city: '#1C1F2A', rail: '#7A8090' },
};

const FONT = "'Pretendard', 'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

const f = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function lineColor(index: number): string {
  return LINE_COLORS[index % LINE_COLORS.length];
}

/** Offsets a polyline sideways by d, keeping every piece parallel to the original. */
export function offsetPolyline(pts: Point[], d: number): Point[] {
  if (d === 0 || pts.length < 2) return pts;
  const normals = pts.slice(0, -1).map((p, i) => {
    const q = pts[i + 1];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: -(q.y - p.y) / len, y: (q.x - p.x) / len };
  });
  return pts.map((p, i) => {
    if (i === 0) return { x: p.x + normals[0].x * d, y: p.y + normals[0].y * d };
    if (i === pts.length - 1) return { x: p.x + normals[i - 1].x * d, y: p.y + normals[i - 1].y * d };
    const a = normals[i - 1];
    const b = normals[i];
    const m = { x: a.x + b.x, y: a.y + b.y };
    const ml = Math.hypot(m.x, m.y) || 1;
    const u = { x: m.x / ml, y: m.y / ml };
    const scale = d / (u.x * a.x + u.y * a.y || 1);
    return { x: p.x + u.x * scale, y: p.y + u.y * scale };
  });
}

const pathD = (pts: Point[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(p.x)} ${f(p.y)}`).join('');

/** Stage: final artwork as a self-contained SVG string. */
export function renderSvg(layout: MetroLayout, cfg: RenderConfig, report: ReductionReport, identity?: RepositoryIdentity): string {
  const t = THEMES[cfg.theme] ?? THEMES.paper;
  const net = layout.network;
  const { bounds, cell } = layout;
  const lineIndex = new Map(net.lines.map((l) => [l.id, l.index]));
  const margin = 56;
  const headerH = 96;
  const mapW = Math.max(0, bounds.maxX - bounds.minX);
  const mapH = Math.max(0, bounds.maxY - bounds.minY);
  const width = Math.max(Math.ceil(mapW + 2 * margin), 720);
  const colW = 210;
  const cols = Math.max(1, Math.floor((width - 2 * margin) / colW));
  const rows = Math.ceil(net.lines.length / cols);
  const legendH = cfg.showLegend && net.lines.length ? 40 + rows * 24 : 0;
  const height = Math.ceil(headerH + mapH + 2 * margin + legendH);
  const ox = (width - mapW) / 2 - bounds.minX;
  const oy = headerH + margin - bounds.minY;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(FONT)}">`,
  );
  out.push(`<rect width="${width}" height="${height}" fill="${t.bg}"/>`);

  // Header.
  const title = `${net.meta.owner}/${net.meta.name}`;
  out.push(`<text x="${margin}" y="${margin}" font-size="28" font-weight="700" fill="${t.ink}">${esc(title)}</text>`);
  out.push(`<text x="${margin}" y="${margin + 24}" font-size="13" fill="${t.muted}">${esc(copy.slogan)}</text>`);
  if (identity)
    out.push(
      `<text class="identity" x="${margin}" y="${margin + 46}" font-size="13" font-weight="600" fill="${t.ink}">${esc(
        copy.artwork.identity(identity.combined, identity.urban, identity.scale),
      )}</text>`,
    );
  out.push(
    `<text x="${width - margin}" y="${margin}" font-size="13" text-anchor="end" fill="${t.muted}">${esc(
      copy.artwork.stats(report.files, report.stations, report.lines),
    )}</text>`,
  );
  out.push(`<text x="${width - margin}" y="${margin + 24}" font-size="13" text-anchor="end" fill="${t.muted}">${esc(copy.brand)}</text>`);

  out.push(`<g transform="translate(${f(ox)} ${f(oy)})">`);
  const px = (p: Point) => ({ x: p.x * cell, y: p.y * cell });

  // City areas at the very back, each with its name.
  for (const c of layout.cities) {
    out.push(
      `<rect class="city" x="${f(c.x)}" y="${f(c.y)}" width="${f(c.width)}" height="${f(c.height)}" rx="14" fill="${t.city}" stroke="${t.muted}" stroke-width="1" stroke-dasharray="4 4"/>`,
    );
    out.push(`<text class="city-name" x="${f(c.x + 12)}" y="${f(c.y + 18)}" font-size="12" font-weight="700" fill="${t.muted}">${esc(c.name)}</text>`);
  }

  // Intercity rail: grey track with light dashes, under the city lines.
  for (const e of layout.edges.filter((e) => e.intercity)) {
    const d = pathD(e.grid.map(px));
    out.push(`<path class="ic" d="${d}" fill="none" stroke="${t.rail}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path class="ic" d="${d}" fill="none" stroke="${t.bg}" stroke-width="2.5" stroke-dasharray="7 6" stroke-linecap="butt" stroke-linejoin="round"/>`);
  }

  // Transfer passages under everything else.
  // data-line / data-lines tag every element with its line(s); the page uses them for hover highlighting.
  const byId = new Map(net.stations.map((s) => [s.id, s]));
  const tag = (lines: string[]) => [...new Set(lines)].sort().join(' ');
  for (const e of layout.edges.filter((e) => e.transfer)) {
    const d = pathD(e.grid.map(px));
    const lines = tag([byId.get(e.a)!.homeLine, byId.get(e.b)!.homeLine]);
    out.push(`<path class="tr" data-lines="${lines}" d="${d}" fill="none" stroke="${t.passage}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path class="tr" data-lines="${lines}" d="${d}" fill="none" stroke="${t.station}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // Lines, one path per line.
  const lineWidth = 6;
  const gap = lineWidth + 1;
  const perLine = new Map<string, string[]>();
  for (const e of layout.edges) {
    if (e.transfer || e.intercity) continue;
    const k = e.lines.length;
    const ordered = [...e.lines].sort((a, b) => lineIndex.get(a)! - lineIndex.get(b)!);
    ordered.forEach((lid, i) => {
      const pts = offsetPolyline(e.grid.map(px), (i - (k - 1) / 2) * gap);
      perLine.set(lid, [...(perLine.get(lid) ?? []), pathD(pts)]);
    });
  }
  for (const l of net.lines) {
    const ds = perLine.get(l.id);
    if (!ds) continue;
    out.push(
      `<path class="ln" data-line="${l.id}" d="${ds.join('')}" fill="none" stroke="${lineColor(l.index)}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"><title>${esc(copy.artwork.lineName(l.name, l.nameExtra))}</title></path>`,
    );
  }

  // Stations.
  for (const s of net.stations) {
    const p = layout.positions[s.id];
    if (s.interchange) {
      const r = 6.5 + 2 * (s.lines.length - 1);
      out.push(`<circle class="st-x" data-lines="${tag(s.lines)}" cx="${f(p.x)}" cy="${f(p.y)}" r="${f(r)}" fill="${t.station}" stroke="${t.ink}" stroke-width="2.6"/>`);
    } else {
      out.push(
        `<circle class="st" data-lines="${tag(s.lines)}" cx="${f(p.x)}" cy="${f(p.y)}" r="4.4" fill="${t.station}" stroke="${lineColor(lineIndex.get(s.homeLine) ?? 0)}" stroke-width="2.6"/>`,
      );
    }
  }

  // Labels with a halo in the background colour.
  if (cfg.showLabels) {
    for (const l of layout.labels) {
      const s = byId.get(l.station)!;
      out.push(
        `<text class="lb" data-lines="${tag(s.lines)}" x="${f(l.textX)}" y="${f(l.textY)}" font-size="${LABEL_FONT}" font-weight="${s.interchange ? 700 : 500}" text-anchor="${l.anchor}" fill="${t.ink}" stroke="${t.bg}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(s.label)}</text>`,
      );
    }
  }
  out.push('</g>');

  // Legend.
  if (legendH) {
    const top = headerH + mapH + 2 * margin;
    out.push(`<text x="${margin}" y="${top + 4}" font-size="12" font-weight="700" fill="${t.muted}">${esc(copy.artwork.legend)}</text>`);
    net.lines.forEach((l, i) => {
      const x = margin + (i % cols) * colW;
      const y = top + 26 + Math.floor(i / cols) * 24;
      const name = copy.artwork.lineName(l.name, l.nameExtra);
      const maxChars = Math.floor((colW - 44) / (textWidth('a', 13) || 7));
      const shown = name.length > maxChars ? `${name.slice(0, maxChars - 1)}…` : name;
      out.push(`<g class="lg" data-line="${l.id}">`);
      out.push(`<rect x="${x}" y="${y - 16}" width="${colW - 12}" height="22" fill="transparent"/>`);
      out.push(`<rect x="${x}" y="${y - 7}" width="26" height="7" rx="3.5" fill="${lineColor(l.index)}"/>`);
      out.push(`<text x="${x + 36}" y="${y}" font-size="13" fill="${t.ink}">${esc(shown)}</text>`);
      out.push('</g>');
    });
  }
  out.push('</svg>');
  return out.join('\n');
}
