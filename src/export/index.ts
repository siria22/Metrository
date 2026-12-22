/**
 * M7 export (SYSTEM §2, §4-8): turns an SVG string into an SVG file and a 2x PNG file.
 *
 * - SVG: the string is downloaded as is.
 * - PNG: the SVG becomes a same-page blob URL, loads into an img, is drawn on a canvas and
 *   saved with `toBlob`. A same-page blob URL is not cross-origin, so the canvas is never
 *   tainted (RISKS K7). The SVG uses the system font stack only (OPEN D19), so there is no
 *   font to wait for.
 * - Size: a poster is always 2400x3600 (2:3). With the poster off the PNG is twice the SVG
 *   `width` x `height`, so its aspect is the map aspect the user chose.
 *
 * M7 only ever sees the SVG string and the poster flag; no token reaches an exported file.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

/** The part of ArtOptions (SYSTEM §1) that M7 reads. */
export interface ExportOptions {
  poster: boolean;
}

export interface PngPlan {
  /** Canvas size in pixels. */
  canvas: Size;
  /** Where the artwork is drawn on the canvas. */
  draw: Rect;
}

export const POSTER_PNG: Readonly<Size> = Object.freeze({ width: 2400, height: 3600 });
export const PNG_SCALE = 2;

const ROOT_RE = /<svg\b[^>]*>/i;
const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];
const positive = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Width and height of the root `<svg>` element, from its attributes or else its viewBox. */
export function svgSize(svg: string): Size {
  const root = ROOT_RE.exec(svg)?.[0];
  if (!root) throw new Error('export: no <svg> root element');
  let width = positive(attr(root, 'width'));
  let height = positive(attr(root, 'height'));
  if (width === undefined || height === undefined) {
    const vb = attr(root, 'viewBox')?.trim().split(/[\s,]+/).map(Number);
    if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      width ??= vb[2];
      height ??= vb[3];
    }
  }
  if (width === undefined || height === undefined) throw new Error('export: <svg> root has no size');
  return { width, height };
}

/** Canvas size and draw rectangle for the PNG of `svg`. */
export function pngPlan(svg: string, opts: ExportOptions): PngPlan {
  const s = svgSize(svg);
  if (!opts.poster) {
    const canvas = { width: Math.round(s.width * PNG_SCALE), height: Math.round(s.height * PNG_SCALE) };
    return { canvas, draw: { x: 0, y: 0, ...canvas } };
  }
  const canvas = { ...POSTER_PNG };
  // A poster SVG is 2:3 (M5 contract), so this fills the canvas. If it ever is not, the
  // artwork is centred at its own aspect instead of being stretched.
  const k = Math.min(canvas.width / s.width, canvas.height / s.height);
  const width = Math.round(s.width * k);
  const height = Math.round(s.height * k);
  return { canvas, draw: { x: Math.round((canvas.width - width) / 2), y: Math.round((canvas.height - height) / 2), width, height } };
}

/** The browser pieces the PNG path uses; tests pass fakes. */
export interface PngEnv {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  loadImage(src: string): Promise<CanvasImageSource>;
  createCanvas(
    width: number,
    height: number,
  ): {
    getContext(kind: '2d'): Pick<CanvasRenderingContext2D, 'drawImage'> | null;
    toBlob(cb: (blob: Blob | null) => void, type?: string): void;
  };
}

export const browserEnv: PngEnv = {
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
  loadImage: (src) =>
    new Promise((resolve, reject) => {
      // No crossOrigin attribute: the blob URL is same-origin, which keeps the canvas clean.
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('export: SVG image failed to load'));
      img.src = src;
    }),
  createCanvas: (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
};

export function svgBlob(svg: string): Blob {
  return new Blob([svg], { type: 'image/svg+xml' });
}

export async function pngBlob(svg: string, opts: ExportOptions, env: PngEnv = browserEnv): Promise<Blob> {
  const plan = pngPlan(svg, opts);
  const url = env.createObjectURL(svgBlob(svg));
  let img: CanvasImageSource;
  try {
    img = await env.loadImage(url);
  } finally {
    env.revokeObjectURL(url);
  }
  const canvas = env.createCanvas(plan.canvas.width, plan.canvas.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('export: no 2d canvas context');
  const { x, y, width, height } = plan.draw;
  ctx.drawImage(img, x, y, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('export: canvas produced no PNG'))), 'image/png'),
  );
}

/**
 * The 2x PNG of `svg` as a `File` named `name` (S32): the poster the device share sheet carries, made before the click
 * so the share call stays inside the user gesture (SYSTEM §4-11, OPEN YT-21, RISKS K5).
 */
export async function pngFile(svg: string, opts: ExportOptions, name: string, env: PngEnv = browserEnv): Promise<File> {
  return new File([await pngBlob(svg, opts, env)], name, { type: 'image/png' });
}

/** Starts a browser download of `blob` named `name`. */
export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads `svg` as `<base>.svg`. */
export function downloadSvg(svg: string, base: string): void {
  saveFile(svgBlob(svg), `${base}.svg`);
}

/** Downloads the 2x PNG of `svg` as `<base>.png` (2400x3600 when `poster` is on). */
export async function downloadPng(svg: string, opts: ExportOptions, base: string): Promise<void> {
  saveFile(await pngBlob(svg, opts), `${base}.png`);
}
