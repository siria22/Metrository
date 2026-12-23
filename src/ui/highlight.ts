// Line highlight shared by the map (attachHover in view.ts), the SC1 example maps (examples.ts) and, from S27, the
// legend folder tooltip (SYSTEM §4-13, RISKS K8, OPEN YT-20). Two parts:
//  - lineFocus: the classes. `focusing` on the SVG and `on` on every element tagged with a focused line; the
//    stylesheet fades the rest to 0.14 and thickens the line over 140 ms.
//  - touchLatch: the pointer handling. A mouse or pen turns the highlight on by hovering and off by leaving. A touch
//    tap turns it on and leaves it on; tapping the same thing again, or anywhere outside it, turns it off.

/** Line ids an element is tagged with: `data-line` (a line, a legend row) or `data-lines` (a station, a name). */
export function linesOf(el: Element): string[] {
  return (el.getAttribute('data-line') ?? el.getAttribute('data-lines') ?? '').split(' ').filter(Boolean);
}

/** The line ids under a pointer target as one key (`"a b"`), or null off any tagged element. */
export function lineKeyAt(target: EventTarget | null): string | null {
  const el = target instanceof Element ? target.closest('[data-line], [data-lines]') : null;
  const ids = el ? linesOf(el) : [];
  return ids.length > 0 ? ids.join(' ') : null;
}

export interface LineFocus {
  /** Bring these lines forward and fade the rest; an empty list ends the highlight. */
  set(ids: readonly string[]): void;
  /** The lines in focus now. */
  ids(): string[];
  /** Paint the classes again, for elements added or put back since the last change. */
  refresh(): void;
}

/** The highlight classes of one SVG. Elements are looked up on every change, so ones added later are covered. */
export function lineFocus(svg: SVGSVGElement): LineFocus {
  let current: string[] = [];
  const paint = () => {
    svg.classList.toggle('focusing', current.length > 0);
    for (const el of svg.querySelectorAll('[data-line], [data-lines]')) el.classList.toggle('on', current.length > 0 && linesOf(el).some((x) => current.includes(x)));
  };
  return {
    set(ids) {
      if (ids.join(' ') === current.join(' ')) return;
      current = [...ids];
      paint();
    },
    ids: () => [...current],
    refresh: paint,
  };
}

/** What happened, as the latch sees it. `key` is what the pointer is on (null: nothing that highlights). */
export type LatchEvent =
  | { readonly type: 'over'; readonly key: string | null }
  | { readonly type: 'leave' }
  | { readonly type: 'tap'; readonly key: string | null }
  | { readonly type: 'outside' }
  | { readonly type: 'clear' };

/** The key on now, and whether a touch tap put it there (then only another tap turns it off). */
export interface LatchState {
  readonly key: string | null;
  readonly touch: boolean;
}

export const LATCH_OFF: LatchState = { key: null, touch: false };

/**
 * One step of the latch. Hovering follows the mouse; leaving clears a hover but not a tap. A tap on the key that is
 * on turns it off, a tap on another key moves the highlight there, a tap on nothing or outside turns it off.
 * `clear` turns off either kind.
 */
export function latchStep(s: LatchState, e: LatchEvent): LatchState {
  switch (e.type) {
    case 'over':
      return { key: e.key, touch: false };
    case 'leave':
      return s.touch ? s : LATCH_OFF;
    case 'tap':
      return e.key === null || e.key === s.key ? LATCH_OFF : { key: e.key, touch: true };
    case 'outside':
      return s.touch ? LATCH_OFF : s;
    case 'clear':
      return LATCH_OFF;
  }
}

/** A touch that moves farther than this (px) is a scroll or a drag, not a tap. */
export const TAP_SLOP = 10;

export interface TouchLatch {
  /** The key on now. */
  key(): string | null;
  /** Turn the highlight off, whether a hover or a tap put it on. */
  clear(): void;
}

/**
 * Hover and tap handling on `root`. `pick` names what a pointer target highlights (null: nothing), `apply` gets each
 * change of key. Touch pointers never hover: their pointerover and pointerleave (sent around every tap) are ignored,
 * so the highlight a tap turned on stays after the finger lifts. A touch outside `root` turns it off.
 */
export function touchLatch(root: Element, pick: (target: EventTarget | null) => string | null, apply: (key: string | null) => void): TouchLatch {
  let state = LATCH_OFF;
  let down: { id: number; x: number; y: number; key: string | null } | null = null;
  const doc = root.ownerDocument;
  const outside = (e: PointerEvent) => {
    if (e.target instanceof Node && root.contains(e.target)) return;
    step({ type: 'outside' });
  };
  const step = (e: LatchEvent) => {
    const next = latchStep(state, e);
    const changed = next.key !== state.key;
    state = next;
    // The document listener lives only while a tap holds the highlight, so maps that are thrown away leave none.
    if (state.touch) doc.addEventListener('pointerdown', outside, true);
    else doc.removeEventListener('pointerdown', outside, true);
    if (changed) apply(state.key);
  };
  root.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType !== 'touch') step({ type: 'over', key: pick(e.target) });
  });
  root.addEventListener('pointerleave', (e) => {
    if ((e as PointerEvent).pointerType !== 'touch') step({ type: 'leave' });
  });
  root.addEventListener('pointerdown', (e) => {
    const p = e as PointerEvent;
    if (p.pointerType !== 'touch') return;
    // A second finger makes a pinch (DF2 zoom, zoom.ts), never a tap, even if the first finger stays put.
    down = p.isPrimary ? { id: p.pointerId, x: p.clientX, y: p.clientY, key: pick(p.target) } : null;
  });
  root.addEventListener('pointercancel', () => (down = null));
  root.addEventListener('pointerup', (e) => {
    const p = e as PointerEvent;
    if (p.pointerType !== 'touch' || !down || down.id !== p.pointerId) return;
    const { x, y, key } = down;
    down = null;
    if (Math.hypot(p.clientX - x, p.clientY - y) <= TAP_SLOP) step({ type: 'tap', key });
  });
  return {
    key: () => state.key,
    clear: () => step({ type: 'clear' }),
  };
}
