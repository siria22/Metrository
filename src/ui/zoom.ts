// Zoom and pan on the screen map (DF2, OPEN D6, IA rule 「모바일 노선도」). The view is the displayed SVG's `viewBox`
// attribute: `result.svg` and every download are strings that never see it. The buttons over the map (view.ts), Ctrl
// or ⌘ with the wheel, and two fingers zoom around the pointer or the fingers' midpoint; once zoomed in, a mouse drag
// or one finger pans. A plain wheel and, at the fitted size, one finger still scroll the page (touch-action in
// style.css). The view never zooms out past the fitted map nor in past MAX_ZOOM, and never shows past the map's edges.
// Mouse hover is left alone, so hovering a line still highlights it (view.ts attachHover, highlight.ts touchLatch).

/** The map's own `viewBox`, in its user units. */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The SVG element's box in px. */
export interface Size {
  w: number;
  h: number;
}

/** A point in px inside the SVG element's box, from its top-left corner. */
export interface Point {
  x: number;
  y: number;
}

/** Scale over the fitted map (1 = fit) and the centre of the view, in the map's units. */
export interface Zoom {
  s: number;
  cx: number;
  cy: number;
}

/** Closest view: eight times the fitted map. */
export const MAX_ZOOM = 8;
/** One press of + or − multiplies or divides the scale by this. */
export const ZOOM_STEP = 1.5;
/** Wheel distance (px) that zooms by a factor of e: one 100px notch zooms about 1.22 times. */
const WHEEL_PX = 500;

const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The fitted map: scale 1, centred. */
export const fitZoom = (f: Frame): Zoom => ({ s: 1, cx: f.x + f.w / 2, cy: f.y + f.h / 2 });

/** Pixels per map unit at the fitted size: the whole map inside the box, as `preserveAspectRatio` meet draws it. */
const fitScale = (f: Frame, b: Size) => Math.min(b.w / f.w, b.h / f.h);

/**
 * Keeps the scale between 1 and MAX_ZOOM and the view inside the map: along an axis where the view is wider than the
 * map it stays centred, otherwise its edges stop at the map's. At scale 1 (or below) it is the fitted map.
 */
export function clampZoom(z: Zoom, f: Frame, b: Size): Zoom {
  const s = clampTo(z.s, 1, MAX_ZOOM);
  if (s <= 1.001) return fitZoom(f);
  const k = fitScale(f, b) * s;
  const hw = b.w / k / 2;
  const hh = b.h / k / 2;
  const cx = 2 * hw >= f.w ? f.x + f.w / 2 : clampTo(z.cx, f.x + hw, f.x + f.w - hw);
  const cy = 2 * hh >= f.h ? f.y + f.h / 2 : clampTo(z.cy, f.y + hh, f.y + f.h - hh);
  return { s, cx, cy };
}

/** The map point under a point of the box. */
export function pointAt(z: Zoom, f: Frame, b: Size, p: Point): Point {
  const k = fitScale(f, b) * z.s;
  return { x: z.cx + (p.x - b.w / 2) / k, y: z.cy + (p.y - b.h / 2) / k };
}

/** The view that puts map point `u` under box point `p` at scale `s`, clamped. */
function placing(u: Point, p: Point, s: number, f: Frame, b: Size): Zoom {
  const scale = clampTo(s, 1, MAX_ZOOM);
  const k = fitScale(f, b) * scale;
  return clampZoom({ s: scale, cx: u.x - (p.x - b.w / 2) / k, cy: u.y - (p.y - b.h / 2) / k }, f, b);
}

/** Zooms by `factor` keeping the map point under `p` where it is (a wheel notch at the pointer, a button at the middle). */
export function zoomAt(z: Zoom, factor: number, p: Point, f: Frame, b: Size): Zoom {
  return placing(pointAt(z, f, b, p), p, z.s * factor, f, b);
}

/** A drag from `from` to `to` (box px) moves the zoomed map with it. At scale 1 nothing moves. */
export function pan(z: Zoom, from: Point, to: Point, f: Frame, b: Size): Zoom {
  if (z.s <= 1) return z;
  const k = fitScale(f, b) * z.s;
  return clampZoom({ s: z.s, cx: z.cx - (to.x - from.x) / k, cy: z.cy - (to.y - from.y) / k }, f, b);
}

/**
 * Two touches moved from `from` to `to` (box px). The scale follows the change in their distance, and the map point
 * under the starting midpoint ends under the current midpoint.
 */
export function pinch(start: Zoom, from: [Point, Point], to: [Point, Point], f: Frame, b: Size): Zoom {
  const d0 = dist(from[0], from[1]);
  if (d0 === 0) return start;
  return placing(pointAt(start, f, b, mid(from[0], from[1])), mid(to[0], to[1]), (start.s * dist(to[0], to[1])) / d0, f, b);
}

/** The `viewBox` of a zoomed view, with the box's own proportions so it fills the box. Null at the fitted size. */
export function viewBoxOf(z: Zoom, f: Frame, b: Size): string | null {
  if (z.s <= 1 || !b.w || !b.h) return null;
  const k = fitScale(f, b) * z.s;
  const w = b.w / k;
  const h = b.h / k;
  const r = (v: number) => String(Math.round(v * 100) / 100);
  return `${r(z.cx - w / 2)} ${r(z.cy - h / 2)} ${r(w)} ${r(h)}`;
}

/** The SVG's own `viewBox`, or its width and height. */
export function frameOf(viewBox: string | null, width: number, height: number): Frame {
  const n = (viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  if (n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0) return { x: n[0], y: n[1], w: n[2], h: n[3] };
  return { x: 0, y: 0, w: width || 1, h: height || 1 };
}

/** A drawn screen map as the zoom rule sees it: its view, its layout and its own `viewBox`. */
export interface ZoomedMap {
  view: object;
  layout: object;
  frame: string;
}

/**
 * Whether a newly drawn map takes over the zoom of the map shown before it. The same view drawn in the other screen
 * language does (diff DF13), even when its head changed the image size; so does the same layout in the same frame, a
 * theme change (DF2). Any other map starts fitted.
 */
export function keepsZoom(shown: ZoomedMap | null, next: ZoomedMap): boolean {
  if (!shown || shown.layout !== next.layout) return false;
  return shown.view === next.view || shown.frame === next.frame;
}

export interface ZoomControl {
  /** The zoom now. */
  get(): Zoom;
  /** The SVG's own `viewBox`, the one it shows at the fitted size. */
  readonly frame: string;
  /** Zooms by `factor` around the middle of the map box (the + and − buttons). */
  zoomBy(factor: number): void;
  /** Back to the fitted map (the 맞춤 button). */
  fit(): void;
  /** Watches the box size again after the SVG was put back into the page (view.ts calls it on every draw). */
  refresh(): void;
  /** Called after every change with the zoom now: the buttons' state, the legend tooltip's place. */
  onChange: ((z: Zoom) => void) | null;
}

/** Repaints each map when its box changes size; a map taken out of the page is no longer watched (refresh watches it again). */
const repaints = new WeakMap<Element, () => void>();
let watcher: ResizeObserver | null = null;
function watch(svg: SVGSVGElement): void {
  if (typeof ResizeObserver === 'undefined') return;
  watcher ??= new ResizeObserver((entries) => {
    for (const e of entries) {
      if (!e.target.isConnected) watcher!.unobserve(e.target);
      else repaints.get(e.target)?.();
    }
  });
  watcher.observe(svg);
}

/**
 * Listens on the map SVG for the wheel and for pointers and moves its `viewBox`. `start` carries the zoom of the map
 * it replaces (view.ts keeps the zoom when only the theme changed); without it the map starts fitted.
 */
export function attachZoom(svg: SVGSVGElement, start?: Zoom): ZoomControl {
  const own = svg.getAttribute('viewBox');
  const frame = frameOf(own, Number(svg.getAttribute('width')), Number(svg.getAttribute('height')));
  let zoom = start ?? fitZoom(frame);
  const points = new Map<number, Point>();
  let base: { zoom: Zoom; points: Point[] } | null = null;

  const size = (): Size => {
    const r = svg.getBoundingClientRect();
    return { w: r.width, h: r.height };
  };
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const paint = () => {
    const b = size();
    if (zoom.s > 1 && b.w && b.h) zoom = clampZoom(zoom, frame, b);
    const box = viewBoxOf(zoom, frame, b);
    if (box) svg.setAttribute('viewBox', box);
    else if (own === null) svg.removeAttribute('viewBox');
    else svg.setAttribute('viewBox', own);
    svg.classList.toggle('zoomed', zoom.s > 1);
  };
  const control: ZoomControl = {
    get: () => zoom,
    frame: own ?? '',
    zoomBy(factor) {
      const b = size();
      if (!b.w || !b.h) return;
      apply(zoomAt(zoom, factor, { x: b.w / 2, y: b.h / 2 }, frame, b));
    },
    fit: () => apply(fitZoom(frame)),
    refresh: () => watch(svg),
    onChange: null,
  };
  const apply = (z: Zoom) => {
    const before = zoom;
    zoom = z.s <= 1 ? fitZoom(frame) : z;
    paint();
    if (zoom.s !== before.s || zoom.cx !== before.cx || zoom.cy !== before.cy) control.onChange?.(zoom);
  };
  const rebase = () => {
    base = points.size ? { zoom, points: [...points.values()] } : null;
    svg.classList.toggle('panning', points.size > 0 && zoom.s > 1);
  };

  repaints.set(svg, paint);
  watch(svg);
  paint();

  // Ctrl or ⌘ with the wheel (and a trackpad pinch, which browsers send as one) zooms around the pointer. A plain
  // wheel is not ours: the page scrolls.
  svg.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const b = size();
      if (!b.w || !b.h) return;
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * b.h : e.deltaY;
      apply(zoomAt(zoom, Math.exp(clampTo(-px, -WHEEL_PX, WHEEL_PX) / WHEEL_PX), local(e), frame, b));
    },
    { passive: false },
  );

  // A mouse takes the map only to pan a zoomed map with the main button; otherwise it hovers. Touch and pen always
  // count: two of them pinch, one pans once zoomed.
  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      if (e.button !== 0 || zoom.s <= 1) return;
      // No text selection or image drag while panning.
      e.preventDefault();
    }
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is no longer down cannot be captured; its moves still arrive while it stays over the map.
    }
    points.set(e.pointerId, local(e));
    rebase();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!points.has(e.pointerId) || !base) return;
    points.set(e.pointerId, local(e));
    const b = size();
    const now = [...points.values()];
    if (now.length >= 2 && base.points.length >= 2) {
      apply(pinch(base.zoom, [base.points[0], base.points[1]], [now[0], now[1]], frame, b));
      e.preventDefault();
    } else if (now.length === 1 && base.points.length === 1 && base.zoom.s > 1) {
      apply(pan(base.zoom, base.points[0], now[0], frame, b));
      e.preventDefault();
    }
  });
  const end = (e: PointerEvent) => {
    if (!points.delete(e.pointerId)) return;
    // The remaining touch, if any, carries on from where the map is now.
    rebase();
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  return control;
}
