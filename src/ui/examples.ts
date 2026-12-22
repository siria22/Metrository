// SC1 example maps (SC1.7, IA rule 「예시 노선도」, SYSTEM §4-9, PRD AC7-4). The four CC2 fixture maps are static SVG
// files made by scripts/examples.ts and shipped by the build; the first screen swaps them every five seconds and
// never calls GitHub. Rotation lives here, not in AppState: changing the picture must not redraw the screen
// (a redraw every five seconds would cut into typing in the repository field).

/** The four CC2 fixtures. The Figma frame SC1 첫 화면 73:5220 shows hono, so the rotation starts there. */
export const EXAMPLES: readonly { readonly repo: string; readonly asset: string }[] = [
  { repo: 'honojs/hono', asset: 'example-hono' },
  { repo: 'expressjs/express', asset: 'example-express' },
  { repo: 'vitejs/vite', asset: 'example-vite' },
  { repo: 'sindresorhus/ky', asset: 'example-ky' },
];

/** Five seconds per example (PRD AC7-4). */
export const EXAMPLE_INTERVAL_MS = 5000;

export const nextExample = (i: number): number => (i + 1) % EXAMPLES.length;

export interface Timers {
  setInterval(fn: () => void, ms: number): unknown;
}

/**
 * Calls `show` with the next example index every five seconds while `active()` holds (the slot is on screen and
 * the tab is visible). Returns the index shown now.
 */
export function startRotation(show: (i: number) => void, active: () => boolean, timers: Timers = globalThis): () => number {
  let current = 0;
  timers.setInterval(() => {
    if (!active()) return;
    current = nextExample(current);
    show(current);
  }, EXAMPLE_INTERVAL_MS);
  return () => current;
}

const exampleUrl = (asset: string) => new URL(`./assets/${asset}.svg`, import.meta.url).href;

export interface ExampleSlot {
  /** The slot element; the same node on every redraw so the rotation carries on. */
  readonly el: HTMLElement;
  /** Screen-language text: the slot name and the map label of a repository. */
  label(title: string, mapLabel: (repo: string) => string): void;
}

let slot: ExampleSlot | null = null;

/** The example slot of SC1, made once. The next picture is loaded before it replaces the current one. */
export function exampleSlot(): ExampleSlot {
  if (slot) return slot;
  const urls = EXAMPLES.map((e) => exampleUrl(e.asset));
  const el = document.createElement('figure');
  el.className = 'example';
  const img = document.createElement('img');
  img.decoding = 'async';
  img.src = urls[0];
  el.append(img);
  let mapLabel: (repo: string) => string = (repo) => repo;
  let shown = 0;
  const describe = (i: number) => {
    shown = i;
    img.alt = mapLabel(EXAMPLES[i].repo);
    el.dataset.repo = EXAMPLES[i].repo;
  };
  describe(0);
  startRotation(
    (i) => {
      const next = new Image();
      next.decoding = 'async';
      next.onload = () => {
        img.src = urls[i];
        describe(i);
      };
      next.src = urls[i];
    },
    () => el.isConnected && document.visibilityState === 'visible',
  );
  slot = {
    el,
    label(title, label) {
      el.setAttribute('aria-label', title);
      mapLabel = label;
      describe(shown);
    },
  };
  return slot;
}
