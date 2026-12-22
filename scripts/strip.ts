// Writes M9 `src/design/strip-art.ts`: the five cards of the strip of imaginary maps, drawn by the engine and the
// strip-card renderer (S22, OPEN YT-17; recipes in `scripts/strip/build.ts`). Run again after an engine, renderer,
// synthetic-graph or colour-slot change; tests/strip.test.ts fails until the file matches a fresh build.
//   npx vite-node scripts/strip.ts
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STRIP_FILE, buildStrip, stripModuleText } from './strip/build';

const cards = buildStrip();
writeFileSync(fileURLToPath(STRIP_FILE), stripModuleText(cards));
for (const c of cards) {
  const p = c.parts;
  console.log(
    `G ${c.g.toFixed(3)} (target ${c.recipe.target}): S ${p.S}, L ${p.L}, K ${p.K}, E ${p.E}, P ${p.P}, C ${p.C}; ${Math.round(c.svg.length / 1024)} KB`,
  );
}
console.log(`-> src/design/strip-art.ts`);
