import { describe, expect, it } from 'vitest';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { synthetic, type SyntheticKind } from '../src/synthetic/graphs';
import { shuffled } from './helpers';

const KINDS: [SyntheticKind, number][] = [
  ['sbm', 1500],
  ['components', 600],
  ['caveman', 600],
];

describe('reproducibility (LA2)', () => {
  for (const [kind, n] of KINDS) {
    it(`${kind} ${n}: same input and seed give the same SVG`, () => {
      const cfg = withConfig({});
      const a = generate(synthetic(kind, n), cfg).svg;
      const b = generate(synthetic(kind, n), cfg).svg;
      expect(a.length).toBeGreaterThan(1000);
      expect(b).toBe(a);
    });

    it(`${kind} ${n}: input order does not change the SVG`, () => {
      const cfg = withConfig({});
      const raw = synthetic(kind, n);
      const a = generate(raw, cfg).svg;
      const mixed = { ...raw, files: shuffled(raw.files, 3), edges: shuffled(raw.edges, 5), packages: [...raw.packages].reverse() };
      expect(generate(mixed, cfg).svg).toBe(a);
    });
  }
});
