// SC1 example maps (IA rule 「예시 노선도」, SYSTEM §4-9): the maps of the four CC2 fixtures, drawn the way SC2 draws a
// new map (default preset, automatic compression, paper theme) and saved as static SVG files the build ships.
// The first screen only shows them; nothing calls GitHub. Run again after a renderer or engine change:
//   npx vite-node scripts/examples.ts
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXAMPLES } from '../src/ui/examples';
import { mapConfig } from '../src/ui/state';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { loadFixture } from '../tests/fixtures';

const engine = createEngine();
for (const ex of EXAMPLES) {
  const svg = drawMap(engine, loadFixture(ex.repo), mapConfig()).result.svg;
  const out = fileURLToPath(new URL(`../src/ui/assets/${ex.asset}.svg`, import.meta.url));
  writeFileSync(out, `${svg.trim()}\n`);
  console.log(`${ex.repo} -> src/ui/assets/${ex.asset}.svg (${Math.round(svg.length / 1024)} KB)`);
}
