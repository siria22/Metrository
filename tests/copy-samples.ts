// Copy-tree walkers shared by tests/design.test.ts and tests/s33.test.ts: every leaf of a copy tree and every
// string it can produce, with sample arguments for each copy function. Not a test file (vitest reads *.test.ts).

export type Tree = { [k: string]: unknown };

/** Every leaf of a copy tree as [dotted path, value]. */
export function leaves(tree: Tree, prefix = ''): [string, unknown][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v !== null && typeof v === 'object' ? leaves(v as Tree, path) : [[path, v] as [string, unknown]];
  });
}

/** Shape of a leaf: strings and objects by kind, functions by kind and parameter count. */
export const shape = (v: unknown) => (typeof v === 'function' ? `function/${v.length}` : typeof v);

/** DF25: the closeness line with the nearest type's shape, for every type and degree word. */
const SHAPE_SAMPLES: unknown[][] = [
  ['Hub City', 'somewhat'], ['Linear Town', 'fairly'], ['Loop Network', 'very'],
  ['Grid City', 'somewhat'], ['Modular Metropolis', 'fairly'], ['Branching City', 'very'],
];

/** Arguments to call each copy function with. Every function in the copy trees must have a row. */
export const SAMPLES: Record<string, unknown[][]> = {
  'status.files': [[120, 201]],
  'status.done': [[48, 7], [1, 1]],
  'status.capped': [[1], [1500]],
  'controls.compressed': [[72, 12, 7, 80, 48], [61, 6, 4, 30, 18]],
  'controls.need': [[24], [1]],
  'advanced.analyzed': [[201], [1]],
  'advanced.fetching': [[12, 30]],
  'advanced.excluded': [[153], [0], [1]],
  'advanced.scopeUnfetched': [['tests'], ['defaults']],
  'advanced.includePath': [['src/core']],
  'advanced.excludePath': [['src/core']],
  'advanced.stations': [[48], [0], [1]],
  'advanced.noMatch': [['layoutt']],
  'advanced.refused': [['src/analyze', 3, 2], ['src/a.ts', 1, 0]],
  'map.label': [['vitejs/vite']],
  'map.folders': [['jsx', 3], ['src', 1]],
  'map.notFound': [['vitejs/vitee']],
  'map.unfetched': [[3], [1]],
  'identity.typeGloss': [['Hub City', null], ['Hub City', 'Loop Network']],
  'identity.urbanGloss': [['Single City']],
  'identity.scaleGloss': [['Town']],
  'identity.closeTo': [['Modular Metropolis', 'somewhat'], ['Grid City', 'fairly'], ['Hub City', 'very']],
  'identity.closeToShape': SHAPE_SAMPLES,
  'identity.compare': [['osaka', 'like'], ['hong-kong', 'simpler'], ['new-york', 'more']],
  'identity.score': [[24.448], [1234.5]],
  'identity.sign': [['beijing', '='], ['osaka', '≤'], ['tokyo', '≥'], ['hong-kong', '<'], ['new-york', '>']],
  'growth.position': [[9, 12], [1, 1]],
  'growth.change': [[12, 3], [0, -2]],
  'growth.counts': [[26, 14], [1, 1]],
  'growth.map': [['v4.2.0']],
  'growth.skipped': [[['2026-01-27 a1b2c3d']], [['2026-01-27 a1b2c3d', '2026-02-27 b2c3d4e']]],
  'growth.building': [[10, 12]],
  'growth.stopped': [['rate-limit', 3, 2], ['rate-limit', 12, 1], ['network', 3, 2], ['rate-limit', 2, 0], ['network', 2, 0]],
  'growth.emptyDrawable': [[0], [1]],
  'growth.picked': [[0], [1], [12]],
  'growth.commitMeta': [['kim', '2024-11-28'], ['', '2024-11-28']],
  'export.pngFailed': [[2400, 3600]],
  'download.mapSize': [['auto', 3072, 2000], ['square', 1800, 1800]],
  'download.shareText': [['vitejs/vite']],
  'rateLimit.refill': [[1798761600000], [null]],
  lineName: [['src/pipeline', 0], ['src/pipeline', 2]],
  stats: [[201, 48, 7], [1, 1, 1]],
  lastCommit: [['2026-12-19']],
  closeTo: [['Modular Metropolis', 'somewhat'], ['Grid City', 'very']],
  typeLine: [['Hub City', null], ['Hub City', 'Loop Network']],
  closeToShape: SHAPE_SAMPLES,
  urbanLine: [['Single City'], ['Archipelago']],
  scaleLine: [['Town'], ['Metropolis']],
  compare: [['osaka', '='], ['seoul', '≤'], ['seoul', '≥'], ['hong-kong', '<'], ['new-york', '>']],
};

/** Every string a copy tree can produce: plain strings and each function called with its samples. */
export function texts(tree: Tree): [string, string][] {
  return leaves(tree).flatMap(([path, v]) => {
    if (typeof v === 'string') return [[path, v] as [string, string]];
    if (typeof v !== 'function') return [];
    const rows = SAMPLES[path];
    if (!rows) throw new Error(`no SAMPLES row for copy function ${path}`);
    return rows.map((args) => [path, String((v as (...a: unknown[]) => unknown)(...args))] as [string, string]);
  });
}
