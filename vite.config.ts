import { defineConfig } from 'vitest/config';
import { siteMeta } from './scripts/site/meta';

export default defineConfig({
  // Relative asset paths: the build runs under any GitHub Pages path, whatever the repository is named (RISKS K11).
  base: './',
  // og:url and og:image from VITE_SITE_URL (RISKS K13).
  plugins: [siteMeta()],
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
});
