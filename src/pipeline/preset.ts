import type { MetroConfig } from '../ir/config';

/**
 * The three numbers a preset sets. The preset table itself lives in M9 (`src/design/`); its rows carry
 * these fields plus an id, so they pass here as they are. The engine never reads the table.
 */
export interface PresetValues {
  maxLines: number;
  maxStations: number;
  maxCities: number;
}

export function presetOf(config: MetroConfig): PresetValues {
  return { maxLines: config.clustering.maxLines, maxStations: config.selection.maxStations, maxCities: config.clustering.maxCities };
}

/**
 * Writes preset values into a config. The station cap never drops below `minStationsPerLine` stations
 * per line (SYSTEM §4-3: twice the line count), so every line can keep its two stations.
 */
export function applyPreset(config: MetroConfig, preset: PresetValues): MetroConfig {
  const maxLines = Math.max(1, Math.round(preset.maxLines));
  const maxCities = Math.max(1, Math.round(preset.maxCities));
  const maxStations = Math.max(Math.round(preset.maxStations), config.selection.minStationsPerLine * maxLines);
  return {
    ...config,
    clustering: { ...config.clustering, maxLines, maxCities },
    selection: { ...config.selection, maxStations },
  };
}

/** All three values cut to `ratio`, rounded to the nearest whole number and never below 1. */
export function compressPreset(preset: PresetValues, ratio: number): PresetValues {
  const cut = (v: number) => Math.max(1, Math.round(v * ratio));
  return { maxLines: cut(preset.maxLines), maxStations: cut(preset.maxStations), maxCities: cut(preset.maxCities) };
}
