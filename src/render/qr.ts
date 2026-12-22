// Share-link QR for the poster (SYSTEM §3-1 uqr row, §4-6 QR line, OPEN D24, RISKS K14).
// M5 is the only module that imports uqr (SYSTEM §3-2). From uqr it takes only the boolean matrix of `encode`
// with error correction M; the SVG path is drawn here with integer module size and positions.
import { encode } from 'uqr';

/** Error correction level of the share-link QR. */
export const QR_ECC = 'M' as const;
/** Light modules on every side, in modules (the QR standard's quiet zone). */
export const QR_QUIET = 4;

/** Dark (true) and light (false) modules, row by row, without a border. */
export function qrMatrix(text: string): boolean[][] {
  return encode(text, { ecc: QR_ECC, border: 0 }).data;
}

export interface QrPlacement {
  /** Module size in SVG units, an integer of at least 1. */
  module: number;
  /** Top-left of the first module, integers. */
  x: number;
  y: number;
  /** Modules per side. */
  count: number;
}

/**
 * Fits a QR of `count` modules plus the quiet zone into the square box at (`boxX`, `boxY`) of side `box`.
 * Every value is an integer, so modules meet without hairline gaps when the SVG is rasterised.
 */
export function placeQr(count: number, boxX: number, boxY: number, box: number): QrPlacement {
  const module = Math.max(1, Math.floor(box / (count + 2 * QR_QUIET)));
  const inset = Math.floor((box - module * count) / 2);
  return { module, x: Math.round(boxX) + inset, y: Math.round(boxY) + inset, count };
}

/** One path for every dark module: each horizontal run of dark modules is one rectangle. */
export function qrPathData(matrix: readonly (readonly boolean[])[], p: QrPlacement): string {
  const out: string[] = [];
  matrix.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (!row[c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < row.length && row[c]) c++;
      const w = (c - start) * p.module;
      out.push(`M${p.x + start * p.module} ${p.y + r * p.module}h${w}v${p.module}h-${w}z`);
    }
  });
  return out.join('');
}

/** Reads a path written by `qrPathData` back into a matrix of `count` modules per side (tests and QA). */
export function qrMatrixFromPath(d: string, p: QrPlacement): boolean[][] {
  const m = Array.from({ length: p.count }, () => Array<boolean>(p.count).fill(false));
  for (const [, xs, ys, ws] of d.matchAll(/M(-?\d+) (-?\d+)h(\d+)v\d+h-\d+z/g)) {
    const r = (Number(ys) - p.y) / p.module;
    const c0 = (Number(xs) - p.x) / p.module;
    for (let i = 0; i < Number(ws) / p.module; i++) m[r][c0 + i] = true;
  }
  return m;
}
