// Diff DF33: the app version for the top bar label, read from package.json through a normal module import, so dev,
// build, vitest and the slow tests' dev servers all get it without a build-time global. The build keeps only the
// `version` string (named JSON export, tree-shaken).
import { version } from '../../package.json';

/** package.json `version` (e.g. "1.0.0"); the top bar shows major.minor through `screenCopy[locale].top.version`. */
export const APP_VERSION: string = version;
