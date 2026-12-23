// Repository complexity against real metros (PRD R17, R19, R20, SYSTEM §4-10, RISKS K4).
// G is counted on the engine's network with the drawing budgets lifted (diff DF30), before automatic compression
// and every user setting, so switching presets, line or station counts, or tree checks never changes G or the sentence.
import { withConfig, type MetroConfig } from '../ir/config';
import type { MetroNetwork, RawGraph } from '../ir/types';
import { pairKey } from '../ir/util';
import { CITY_ROWS, type CityId, type CityRow } from './cities';
import { gScore, type ComplexityParts } from './gscore';

/** Below the simplest city, among the cities, above the most complex one (PRD R19). */
export type CityRelation = 'simpler' | 'like' | 'more';

/** SYSTEM §1 ComplexityResult. */
export interface ComplexityResult {
  g: number;
  parts: ComplexityParts;
  /** The city whose G is nearest on a log scale. */
  nearest: CityId;
  relation: CityRelation;
  /** Place on the strip of imaginary maps, 0 (first card) to 1 (last card), on a log scale. */
  position: number;
}

/** The parts of a network G reads. `MetroNetwork` fits it. */
export interface CountedNetwork {
  stations: readonly { id: string }[];
  /** Each line's stations in running order. */
  lines: readonly { id: string; stations: readonly string[] }[];
  transfers: readonly { a: string; b: string }[];
}

/**
 * Counts S, L, K, E, P and C. K: line pairs that share a station or meet through a transfer link
 * (intercity rail is not a transfer). E: pairs of distinct stations next to each other on a line, once
 * however many lines run between them. P: connected components of the stations joined by those pairs,
 * so C = E − S + P is the cycle rank and never negative, even on a map whose lines never meet.
 */
export function complexityParts(network: CountedNetwork): ComplexityParts {
  const parent = new Map<string, string>();
  const add = (id: string) => {
    if (!parent.has(id)) parent.set(id, id);
  };
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (parent.get(x) !== r) {
      const next = parent.get(x)!;
      parent.set(x, r);
      x = next;
    }
    return r;
  };
  for (const s of network.stations) add(s.id);
  for (const line of network.lines) for (const id of line.stations) add(id);

  const edges = new Set<string>();
  const linesAt = new Map<string, Set<string>>();
  for (const line of network.lines) {
    line.stations.forEach((id, i) => {
      let at = linesAt.get(id);
      if (!at) linesAt.set(id, (at = new Set()));
      at.add(line.id);
      const next = line.stations[i + 1];
      if (next === undefined || next === id) return;
      edges.add(pairKey(id, next));
      const [ra, rb] = [find(id), find(next)];
      if (ra !== rb) parent.set(ra, rb);
    });
  }

  const pairs = new Set<string>();
  const join = (a: Iterable<string>, b: Iterable<string>) => {
    for (const la of a) for (const lb of b) if (la !== lb) pairs.add(pairKey(la, lb));
  };
  for (const at of linesAt.values()) join(at, at);
  for (const t of network.transfers) join(linesAt.get(t.a) ?? [], linesAt.get(t.b) ?? []);

  const S = parent.size;
  const E = edges.size;
  const P = new Set([...parent.keys()].map(find)).size;
  return { S, L: network.lines.length, K: pairs.size, E, P, C: E - S + P };
}

const logGap = (a: number, b: number) => Math.abs(Math.log(a) - Math.log(b));

/** The city nearest to `g` on a log scale; on a tie the simpler city. A score of 0 is nearest the simplest city. */
export function nearestCity(g: number, rows: readonly CityRow[] = CITY_ROWS): CityRow {
  if (rows.length === 0) throw new RangeError('no comparison city');
  const simplest = rows.reduce((a, b) => (b.g < a.g ? b : a));
  if (!(g > 0)) return simplest;
  let best = rows[0];
  for (const r of rows.slice(1)) {
    const d = logGap(g, r.g);
    const bd = logGap(g, best.g);
    if (d < bd || (d === bd && r.g < best.g)) best = r;
  }
  return best;
}

/** `simpler` below the simplest city's G, `more` above the most complex one's, `like` from one to the other. */
export function cityRelation(g: number, rows: readonly CityRow[] = CITY_ROWS): CityRelation {
  if (rows.length === 0) throw new RangeError('no comparison city');
  const gs = rows.map((r) => r.g);
  if (g < Math.min(...gs)) return 'simpler';
  if (g > Math.max(...gs)) return 'more';
  return 'like';
}

/** The poster Complexity cell's sign (diff DF5). M9 copy declares the same union. */
export type ComplexitySign = '=' | '≤' | '≥' | '<' | '>';

/** Within this share of the nearest city's G the poster says `=` (diff DF5: ±5%). */
export const SAME_G = 0.05;

/**
 * The sign of the poster Complexity cell (diff DF5): `<` below the simplest city and `>` above the most complex one
 * (relation `simpler`, `more`), else `=` when |g − cityG| / cityG ≤ 5%, `≤` when g is smaller and `≥` when larger.
 */
export function complexitySign(g: number, cityG: number, relation: CityRelation): ComplexitySign {
  if (relation === 'simpler') return '<';
  if (relation === 'more') return '>';
  // The tiny relative slack keeps a G exactly 5% off on the `=` side despite floating point.
  if (Math.abs(g - cityG) <= SAME_G * cityG * (1 + 1e-9)) return '=';
  return g < cityG ? '≤' : '≥';
}

/** G of a comparison city by id. */
export function cityG(id: CityId, rows: readonly CityRow[] = CITY_ROWS): number {
  const r = rows.find((x) => x.id === id);
  if (!r) throw new RangeError(`no comparison city ${id}`);
  return r.g;
}

/**
 * Where `g` sits between the first and the last card of the strip (their G, in strip order), on a log
 * scale and clipped to 0..1.
 */
export function stripPosition(g: number, strip: readonly number[]): number {
  const first = strip[0];
  const last = strip[strip.length - 1];
  if (strip.length < 2 || !(first > 0) || !(last > first) || !Number.isFinite(last)) {
    throw new RangeError(`strip G must rise from a positive first card to a larger last card: ${strip.join(', ')}`);
  }
  if (!(g > 0)) return 0;
  const t = (Math.log(g) - Math.log(first)) / (Math.log(last) - Math.log(first));
  return Math.min(1, Math.max(0, t));
}

/** G of a network, its nearest city and relation, and its place on the strip whose card G are `strip`. */
export function complexityOf(network: CountedNetwork, strip: readonly number[], rows: readonly CityRow[] = CITY_ROWS): ComplexityResult {
  const parts = complexityParts(network);
  const g = gScore(parts);
  return { g, parts, nearest: nearestCity(g, rows).id, relation: cityRelation(g, rows), position: stripPosition(g, strip) };
}

/**
 * Engine config for G (diff DF30): the engine defaults with the four drawing budgets lifted, none of the user's
 * settings, no compression (`plan` never compresses). The comparison metros count their whole networks, so the
 * repository's must not be clipped to what a map can draw: every eligible file is a station, every module a line,
 * every loosely coupled part a city and every related line pair keeps a transfer. The structural rules stay:
 * `clustering.minLineFiles`, `selection.minStationsPerLine`, `network.maxLinesPerStation`, the default excludes.
 *
 * Infinity, not a large number: no stage allocates by these caps. Clustering skips its Louvain pass and merge loop
 * (both run only while there are more groups than `maxLines`), the station budget gives each line all its eligible
 * files (`allocate` stops at each line's cap), `slice(0, Infinity)` keeps every pair, and the stage cache keys the
 * config as JSON (`null`), which no finite budget matches.
 */
export function uncappedConfig(): MetroConfig {
  return withConfig({
    clustering: { maxLines: Infinity, maxCities: Infinity },
    selection: { maxStations: Infinity, maxTransferPairs: Infinity },
  });
}

/** Anything that runs the engine up to the metro network; `Engine` fits it. */
export interface NetworkPlanner {
  plan(raw: RawGraph, config: MetroConfig): { network: MetroNetwork };
}

/**
 * The network G counts for a repository (RISKS K4, diff DF30): planned with `uncappedConfig`. An engine of its own
 * keeps the drawn map's stage cache warm; the app's engine works too and gives the same network.
 */
export function uncappedNetwork(planner: NetworkPlanner, raw: RawGraph): MetroNetwork {
  return planner.plan(raw, uncappedConfig()).network;
}

/** ComplexityResult of a repository, counted on its uncapped network. */
export function repositoryComplexity(planner: NetworkPlanner, raw: RawGraph, strip: readonly number[]): ComplexityResult {
  return complexityOf(uncappedNetwork(planner, raw), strip);
}
