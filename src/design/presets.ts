// Preset table (M9, SYSTEM §1 Preset, OPEN D13). The engine reads a preset through Config; this file holds only the table.
// Screen names of the presets are in copy.ts (`preset.names`), keyed by id.

export type PresetId = 'simple' | 'normal' | 'detailed';

export interface Preset {
  readonly id: PresetId;
  readonly maxLines: number;
  readonly maxStations: number;
  readonly maxCities: number;
}

/** Smallest first. `detailed` holds v1's default limits. */
export const PRESETS: readonly Preset[] = [
  { id: 'simple', maxLines: 6, maxStations: 30, maxCities: 3 },
  { id: 'normal', maxLines: 9, maxStations: 50, maxCities: 4 },
  { id: 'detailed', maxLines: 12, maxStations: 80, maxCities: 6 },
];

/** The first map is drawn with this preset. */
export const DEFAULT_PRESET_ID: PresetId = 'detailed';

export function presetById(id: PresetId): Preset {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`unknown preset ${id}`);
  return p;
}
