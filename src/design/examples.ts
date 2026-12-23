// SC1 example maps (M9, PRD R5, OPEN YT-19, SYSTEM §3 ExampleMap and §4-12). Three small metro maps written by
// hand, not made by the engine: stations, lines and station names only. Since diff DF17 the first screen puts a map
// image head above the map and four small cards under it; what they say comes from `EXAMPLE_SAMPLES` below.
import type { Closeness } from './copy';
// A station keeps its id and name in every example it appears in, so the first screen can move the same element
// from one example's spot to the next (src/ui/examples.ts). Segments between neighbouring stations run at 0, 45 or
// 90 degrees like the drawn maps. Names are folder and module names, which stay English in both screen languages.

/** Where a station name sits around its station: right, left, top, bottom and the four corners. */
export type LabelSide = 'r' | 'l' | 't' | 'b' | 'tr' | 'tl' | 'br' | 'bl';

export interface ExampleStation {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  /** Side of the station name; not in SYSTEM §3's shape, added so the names stay clear of the lines. */
  readonly side: LabelSide;
}

export interface ExampleLine {
  /** Also the colour: the same id keeps the same colour in every example (EXAMPLE_LINE_COLORS). */
  readonly id: string;
  /** Station ids from one end to the other. */
  readonly stations: readonly string[];
}

export interface ExampleMap {
  readonly id: string;
  readonly stations: readonly ExampleStation[];
  readonly lines: readonly ExampleLine[];
}

/** The drawing box of every example, close to the slot's 504×400 (Figma SC1 첫 화면 189:18) less its padding. */
export const EXAMPLE_VIEW = { width: 480, height: 380 } as const;

/**
 * Index into the paper theme's line colours (tokens.palette.lines) of each line id. Line ids are paired across
 * examples so that a line shares stations with the line of the same id in the next example where it can (red runs
 * through `index` in all three), and moves with them instead of sweeping across.
 */
export const EXAMPLE_LINE_COLORS: Readonly<Record<string, number>> = { red: 0, blue: 1, green: 2, orange: 3, purple: 4, teal: 5 };

const st = (id: string, x: number, y: number, side: LabelSide, label = id): ExampleStation => ({ id, x, y, label, side });

/** A web server framework: a router line across the middle, a request line down through it. */
const server: ExampleMap = {
  id: 'server',
  stations: [
    st('index', 60, 190, 't'),
    st('app', 150, 190, 'bl'),
    st('router', 240, 190, 'tr'),
    st('context', 330, 190, 'tr'),
    st('response', 420, 190, 't'),
    st('middleware', 240, 60, 'r'),
    st('request', 240, 280, 'bl'),
    st('logger', 240, 330, 'b'),
    st('adapter', 90, 130, 'l'),
    st('validator', 330, 280, 'b'),
    st('types', 330, 120, 'l'),
    st('jsx', 400, 50, 'r'),
    st('utils', 90, 330, 'l'),
    st('auth', 380, 330, 'r'),
  ],
  lines: [
    { id: 'red', stations: ['index', 'app', 'router', 'context', 'response'] },
    { id: 'blue', stations: ['middleware', 'router', 'request', 'logger'] },
    { id: 'purple', stations: ['adapter', 'app', 'request', 'validator', 'response'] },
    { id: 'green', stations: ['jsx', 'types', 'context', 'validator'] },
    { id: 'orange', stations: ['utils', 'logger', 'auth'] },
  ],
};

/** A build tool: a command line down the left, a plugin line down the right, the dev server between them. */
const bundler: ExampleMap = {
  id: 'bundler',
  stations: [
    st('cli', 70, 60, 't'),
    st('config', 140, 130, 'bl'),
    st('core', 210, 200, 'tr'),
    st('build', 210, 290, 'tr'),
    st('logger', 210, 340, 'r'),
    st('index', 70, 200, 't'),
    st('server', 330, 200, 'tr'),
    st('client', 420, 200, 't'),
    st('plugins', 330, 60, 'l'),
    st('types', 330, 130, 'br'),
    st('hmr', 410, 50, 'r'),
    st('cache', 330, 290, 'tr'),
    st('parser', 380, 340, 'r'),
    st('utils', 140, 290, 'l'),
  ],
  lines: [
    { id: 'blue', stations: ['cli', 'config', 'core', 'build', 'logger'] },
    { id: 'red', stations: ['index', 'core', 'server', 'client'] },
    { id: 'green', stations: ['plugins', 'types', 'server', 'cache', 'parser'] },
    { id: 'orange', stations: ['utils', 'build', 'cache'] },
    { id: 'teal', stations: ['config', 'types', 'hmr'] },
  ],
};

/** An HTTP client library: requests along the top, a retry line under them. */
const fetcher: ExampleMap = {
  id: 'fetcher',
  stations: [
    st('index', 50, 150, 't'),
    st('core', 140, 150, 'tr'),
    st('request', 230, 150, 't'),
    st('response', 310, 150, 'tr'),
    st('cache', 420, 260, 'b'),
    st('types', 50, 260, 't'),
    st('errors', 140, 260, 'b'),
    st('retry', 230, 260, 'tr'),
    st('parser', 310, 260, 'br'),
    st('auth', 310, 50, 'r'),
    st('utils', 310, 340, 'r'),
    st('timeout', 230, 340, 'l'),
    st('hooks', 140, 50, 'r'),
  ],
  lines: [
    { id: 'red', stations: ['index', 'core', 'request', 'response', 'cache'] },
    { id: 'blue', stations: ['hooks', 'core', 'errors'] },
    { id: 'green', stations: ['types', 'errors', 'retry', 'parser', 'cache'] },
    { id: 'orange', stations: ['auth', 'response', 'parser', 'utils'] },
    { id: 'purple', stations: ['request', 'retry', 'timeout'] },
  ],
};

/** The three examples in the order the first screen shows them; after the third comes the first again. */
export const EXAMPLE_MAPS: readonly ExampleMap[] = [server, bundler, fetcher];

/**
 * Diff DF17: the sample repository an example stands for, which the head above the map (repository name, branch,
 * stats, Lines legend) and the four cards under it describe. The map itself still has stations, lines and names only.
 */
export interface ExampleSample {
  /** Repository name, under the owner `EXAMPLE_OWNER`. */
  readonly name: string;
  readonly branch: string;
  /** Files of the sample repository: the head's stats line, and the scale card through the scale rule. */
  readonly files: number;
  /** Legend name of each line by line id: a folder name, English in both screen languages like the station names. */
  readonly lineNames: Readonly<Record<string, string>>;
  /**
   * The type card. A hand-drawn map has no import graph, so the type classifier has nothing to read: the type and
   * how close it is are chosen to fit the drawing. City, scale and complexity come from the real rules.
   */
  readonly type: string;
  readonly closeness: Closeness;
}

/** Owner of every sample repository: the owner in the repository field's placeholder (copy.ts `REPO_PLACEHOLDER`, PRD R1). */
export const EXAMPLE_OWNER = 'user';

/** The sample behind each example, by example id. */
export const EXAMPLE_SAMPLES: Readonly<Record<string, ExampleSample>> = {
  server: {
    name: 'web-server',
    branch: 'main',
    files: 140,
    lineNames: { red: 'src', blue: 'middleware', purple: 'adapter', green: 'jsx', orange: 'utils' },
    type: 'Hub City',
    closeness: 'fairly',
  },
  bundler: {
    name: 'build-tool',
    branch: 'main',
    files: 420,
    lineNames: { blue: 'cli', red: 'node', green: 'plugins', orange: 'utils', teal: 'hmr' },
    type: 'Grid City',
    closeness: 'fairly',
  },
  fetcher: {
    name: 'http-client',
    branch: 'main',
    files: 36,
    lineNames: { red: 'src', blue: 'hooks', green: 'retry', orange: 'utils', purple: 'timeout' },
    type: 'Loop Network',
    closeness: 'somewhat',
  },
};
