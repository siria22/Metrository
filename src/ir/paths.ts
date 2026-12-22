export const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.kt', '.java', '.py', '.rs'];

/** Directory names that only hold build output, caches or third-party code. */
export const BUILD_SEGMENTS = [
  'node_modules',
  'bower_components',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.output',
  '.svelte-kit',
  '.turbo',
  '.cache',
  '.git',
  'vendor',
  'venv',
  'site-packages',
  'target',
];

/** Folders that sit beside the product code: benchmarks, examples, docs sites, playgrounds. */
export const AUX_SEGMENTS = ['benchmarks', 'benchmark', 'bench', 'examples', 'example', 'demos', 'demo', 'playground', 'playgrounds', 'sandbox', 'docs', 'website', 'site'];

export function isAuxPath(path: string): boolean {
  return segments(path).slice(0, -1).some((s) => AUX_SEGMENTS.includes(s));
}

/** Tool configuration files: vite.config.ts, .eslintrc.js, jest.setup.ts and the like. */
export function isConfigPath(path: string): boolean {
  const name = segments(path).pop() ?? '';
  return /\.config\.[cm]?[jt]sx?$/.test(name) || /^\..*rc\.[cm]?js$/.test(name) || /^(jest|vitest)\.(setup|global-setup)\.[cm]?[jt]s$/.test(name);
}

export const GENERATED_SEGMENTS = ['__generated__', 'generated', '.generated'];

export const TEST_SEGMENTS = ['__tests__', '__mocks__', '__snapshots__', '__fixtures__', 'fixtures', 'cypress', 'playwright'];

/** Directory names such as test, tests, e2e, test-d, runtime-tests, integration_tests. */
const TEST_DIR = /(^|[-_.])(tests?|specs?|e2e)([-_.]|$)/i;

export function segments(path: string): string[] {
  return path.split('/');
}

export function hasSourceExtension(path: string): boolean {
  if (path.endsWith('.d.ts') || path.endsWith('.d.mts') || path.endsWith('.d.cts')) return false;
  return SOURCE_EXTENSIONS.some((ext) => path.endsWith(ext));
}

export function isBuildPath(path: string): boolean {
  if (/\.min\.[cm]?js$/.test(path) || /\.bundle\.[cm]?js$/.test(path)) return true;
  return segments(path).some((s) => BUILD_SEGMENTS.includes(s));
}

export function isGeneratedPath(path: string): boolean {
  return segments(path).some((s) => GENERATED_SEGMENTS.includes(s)) || /\.(generated|gen|pb)\.[cm]?[jt]sx?$/.test(path);
}

export function isTestPath(path: string): boolean {
  const segs = segments(path);
  if (segs.slice(0, -1).some((s) => TEST_SEGMENTS.includes(s) || TEST_DIR.test(s))) return true;
  const name = segs[segs.length - 1];
  return /\.(test|spec|e2e|cy)\.[cm]?[jt]sx?$/.test(name) || isLanguageTestName(name);
}

/**
 * Test file names of the other analysed languages (OPEN W5): Python `test_*.py` and `*_test.py`, Java and
 * Kotlin `*Test.*` and `*Tests.*`. Rust keeps its tests in `tests/`, which the folder rule already covers.
 */
function isLanguageTestName(name: string): boolean {
  return /^test_.+\.py$/.test(name) || /.+_test\.py$/.test(name) || /Tests?\.(java|kt|kts)$/.test(name);
}

/** Files worth downloading: JS/TS sources outside build output. Tests stay in so the user can toggle them later. */
export function isFetchableSource(path: string): boolean {
  return hasSourceExtension(path) && !isBuildPath(path);
}
