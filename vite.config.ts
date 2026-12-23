import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { siteMeta } from './scripts/site/meta';

/** package.json `version`, read once at build time for the top bar's version label (diff DF33). */
const APP_VERSION = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  // Relative asset paths: the build runs under any GitHub Pages path, whatever the repository is named (RISKS K11).
  base: './',
  // og:url and og:image from VITE_SITE_URL (RISKS K13).
  plugins: [siteMeta()],
  // Diff DF33: the app version as a build-time constant (src/env.d.ts); dev, build, vitest and the slow tests' servers read this file.
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
});
