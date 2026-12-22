// The 15 comparison metros (PRD R18, SYSTEM §1 CityRow, §3-1, §4-10, RISKS K3, OPEN YT-18).
// Numbers only: the city names and the source line a person reads are M9 copy, keyed by `id`.
// The app never fetches this table; it ships as it is.
import { gScore } from './gscore';

/** City keys; M9 copy names each city by the same key. */
export type CityId =
  | 'new-york'
  | 'paris'
  | 'seoul'
  | 'tokyo'
  | 'london'
  | 'berlin'
  | 'madrid'
  | 'shanghai'
  | 'chicago'
  | 'barcelona'
  | 'moscow'
  | 'mexico-city'
  | 'beijing'
  | 'osaka'
  | 'hong-kong';

export type CitySourceId = 'gallotti-2016';

/** Where the numbers come from (RISKS K3). M9 writes the source line from these fields. */
export interface CitySource {
  id: CitySourceId;
  authors: string;
  year: number;
  /** Journal, volume and article number. */
  venue: string;
  table: string;
  /** Year of the network data, as the paper states it (not today's network). */
  dataYear: number;
  license: string;
}

export const CITY_SOURCES: Readonly<Record<CitySourceId, CitySource>> = Object.freeze({
  'gallotti-2016': Object.freeze({
    id: 'gallotti-2016',
    authors: 'Gallotti, Porter & Barthelemy',
    year: 2016,
    venue: 'Science Advances 2:e1500445',
    table: 'Table S1',
    dataYear: 2009,
    license: 'CC BY-NC 4.0',
  }),
});

/**
 * One metro: Table S1 Nodes, Edges, N and K_tot of its largest connected component, and its G counted
 * with the repository's formula. One component, so C = edges − stations + 1.
 */
export interface CityRow {
  id: CityId;
  stations: number;
  edges: number;
  lines: number;
  ktot: number;
  g: number;
  source: CitySourceId;
  /** Year of the network data. */
  dataYear: number;
}

const row = (id: CityId, stations: number, edges: number, lines: number, ktot: number): CityRow => {
  const source = CITY_SOURCES['gallotti-2016'];
  const g = gScore({ S: stations, L: lines, K: ktot, C: edges - stations + 1 });
  return Object.freeze({ id, stations, edges, lines, ktot, g, source: source.id, dataYear: source.dataYear });
};

/** Gallotti et al. (2016) Table S1, largest G first. Every G differs. */
export const CITY_ROWS: readonly CityRow[] = Object.freeze([
  row('new-york', 433, 497, 22, 161),
  row('paris', 299, 355, 16, 78),
  row('seoul', 420, 466, 12, 35),
  row('tokyo', 217, 262, 13, 56),
  row('london', 266, 308, 11, 48),
  row('berlin', 170, 282, 10, 29),
  row('madrid', 209, 240, 12, 38),
  row('shanghai', 239, 264, 11, 35),
  row('chicago', 167, 222, 8, 25),
  row('barcelona', 139, 165, 11, 37),
  row('moscow', 134, 156, 11, 35),
  row('mexico-city', 147, 164, 11, 31),
  row('beijing', 163, 176, 13, 21),
  row('osaka', 108, 123, 9, 24),
  row('hong-kong', 84, 87, 10, 12),
]);
