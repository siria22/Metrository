// Two-finger zoom and drag on the map (OPEN D6, IA rule 「모바일 노선도」). Two touches scale the map around their
// midpoint; once zoomed in, one touch drags it. The map never zooms out past its fitted size, and a drag stops at
// the map's edges. Mouse input is left alone, so hovering a line still highlights it (view.ts attachHover).

/** Offset in px and scale, applied as `translate(x, y) scale(s)` from the top-left corner. */
export interface Zoom {
  x: number;
  y: number;
  s: number;
}

export interface Point {
  x: number;
  y: number;
}

export const NO_ZOOM: Zoom = { x: 0, y: 0, s: 1 };
export const MAX_ZOOM = 6;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keeps the scaled map covering its box of size `w`×`h`; at scale 1 (or below) there is no offset. */
export function clampZoom(z: Zoom, w: number, h: number): Zoom {
  const s = clampTo(z.s, 1, MAX_ZOOM);
  if (s <= 1.001) return NO_ZOOM;
  return { s, x: clampTo(z.x, w - w * s, 0), y: clampTo(z.y, h - h * s, 0) };
}

/**
 * Two touches moved from `from` to `to` (points in the box's own coordinates). The scale follows the change in
 * distance, and the map point under the starting midpoint stays under the current midpoint.
 */
export function pinch(start: Zoom, from: [Point, Point], to: [Point, Point], w: number, h: number): Zoom {
  const d0 = dist(from[0], from[1]);
  if (d0 === 0) return start;
  const s = clampTo((start.s * dist(to[0], to[1])) / d0, 1, MAX_ZOOM);
  const m0 = mid(from[0], from[1]);
  const m1 = mid(to[0], to[1]);
  const cx = (m0.x - start.x) / start.s;
  const cy = (m0.y - start.y) / start.s;
  return clampZoom({ s, x: m1.x - cx * s, y: m1.y - cy * s }, w, h);
}

/** One touch moved from `from` to `to`: the zoomed map follows it. At scale 1 nothing moves. */
export function drag(start: Zoom, from: Point, to: Point, w: number, h: number): Zoom {
  if (start.s <= 1) return start;
  return clampZoom({ s: start.s, x: start.x + to.x - from.x, y: start.y + to.y - from.y }, w, h);
}

/** Listens for touch and pen pointers on the map SVG and moves it with CSS transforms. */
export function attachZoom(svg: SVGSVGElement): void {
  let zoom = NO_ZOOM;
  const points = new Map<number, Point>();
  let base: { zoom: Zoom; points: Point[] } | null = null;

  /** The box before the transform: its size and where a client point falls in it. */
  const box = () => {
    const r = svg.getBoundingClientRect();
    return { left: r.left - zoom.x, top: r.top - zoom.y, w: r.width / zoom.s, h: r.height / zoom.s };
  };
  const local = (e: PointerEvent): Point => {
    const b = box();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const apply = (z: Zoom) => {
    zoom = z;
    svg.style.transform = z.s === 1 ? '' : `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
    svg.classList.toggle('zoomed', z.s > 1);
  };
  const rebase = () => {
    base = points.size ? { zoom, points: [...points.values()] } : null;
  };

  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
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
    const { w, h } = box();
    const now = [...points.values()];
    if (now.length >= 2 && base.points.length >= 2) {
      apply(pinch(base.zoom, [base.points[0], base.points[1]], [now[0], now[1]], w, h));
      e.preventDefault();
    } else if (now.length === 1 && base.zoom.s > 1) {
      apply(drag(base.zoom, base.points[0], now[0], w, h));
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
}
