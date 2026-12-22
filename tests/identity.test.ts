import { describe, expect, it } from 'vitest';
import { classifyArchetype, combinedName, networkScale, urbanStructure, ARCHETYPES } from '../src/identity/archetypes';
import { calibrate, FAMILY_ARCHETYPE, HOLDOUT, CALIBRATION, rawFingerprint } from '../src/identity/calibrate';
import { TRAITS } from '../src/identity/fingerprint';
import { PROTOTYPES, UNCLASSIFIED_DISTANCE } from '../src/identity/prototypes';
import { withConfig } from '../src/ir/config';
import type { RawGraph } from '../src/ir/types';
import { generate } from '../src/pipeline/generate';
import { family, synthetic, SYNTHETIC_KINDS, type FamilyKind } from '../src/synthetic/graphs';

const settings = { prototypes: PROTOTYPES, weights: {}, secondaryRatio: 1.2, unclassifiedDistance: UNCLASSIFIED_DISTANCE };

describe('fingerprint (LA6)', () => {
  it('has eight traits on a 0-100 scale for every synthetic kind', () => {
    for (const k of SYNTHETIC_KINDS) {
      const fp = rawFingerprint(synthetic(k, 400));
      expect(Object.keys(fp).sort()).toEqual([...TRAITS].sort());
      for (const t of TRAITS) {
        expect(fp[t]).toBeGreaterThanOrEqual(0);
        expect(fp[t]).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('archetype classifier (LA6)', () => {
  it('prototypes in the source match a fresh calibration', () => {
    const c = calibrate();
    expect(c.prototypes).toEqual(PROTOTYPES);
    expect(Math.round(c.minPrototypeGap * 10) / 10).toBe(UNCLASSIFIED_DISTANCE);
  }, 60_000);

  it('holdout seeds and sizes classify correctly at least 90% of the time', () => {
    expect(HOLDOUT.seeds.some((s) => CALIBRATION.seeds.includes(s))).toBe(false);
    expect(HOLDOUT.sizes.some((s) => CALIBRATION.sizes.includes(s))).toBe(false);
    let total = 0;
    let right = 0;
    const misses: string[] = [];
    for (const kind of Object.keys(FAMILY_ARCHETYPE) as FamilyKind[])
      for (const n of HOLDOUT.sizes)
        for (const seed of HOLDOUT.seeds) {
          total++;
          const r = classifyArchetype(rawFingerprint(family(kind, n, seed)), settings);
          if (r.primary === FAMILY_ARCHETYPE[kind]) right++;
          else misses.push(`${kind}-${n}-${seed}:${r.primary}`);
        }
    console.log(`holdout ${right}/${total}`, misses.join(' '));
    expect(total).toBe(84);
    expect(right / total).toBeGreaterThanOrEqual(0.9);
  }, 60_000);

  it('a graph far from every prototype is Unclassified', () => {
    // Dense random graph with random directions: very connected, little structure, no hierarchy.
    const n = 300;
    let s = 12345;
    const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    const files = Array.from({ length: n }, (_, i) => ({ id: `src/m${i % 5}/f${i}.ts`, loc: 10 }));
    const edges: RawGraph['edges'] = [];
    const seen = new Set<string>();
    for (let k = 0; k < n * 12; k++) {
      const a = files[Math.floor(rand() * n)].id;
      const b = files[Math.floor(rand() * n)].id;
      const id = `${a}>${b}:import`;
      if (a !== b && !seen.has(id)) {
        seen.add(id);
        edges.push({ id, source: a, target: b, kind: 'import', weight: 1 });
      }
    }
    const raw: RawGraph = { meta: { owner: 'o', name: 'dense', ref: 'main', treeSha: 't' }, files, edges, packages: [] };
    const r = classifyArchetype(rawFingerprint(raw), settings);
    expect(r.primary).toBeNull();
    expect(r.distances[0].distance).toBeGreaterThan(UNCLASSIFIED_DISTANCE);
    expect(combinedName(r)).toBe('Unclassified');
  });

  it('names a secondary type only when it is close to the first', () => {
    const between = Object.fromEntries(TRAITS.map((t) => [t, (PROTOTYPES['Hub City'][t] + PROTOTYPES['Modular Metropolis'][t]) / 2])) as typeof PROTOTYPES['Hub City'];
    const wide = { ...settings, unclassifiedDistance: 1000 };
    const r = classifyArchetype(between, wide);
    expect(r.distances[1].distance).toBeLessThanOrEqual(1.2 * r.distances[0].distance);
    expect(r.secondary).not.toBeNull();
    expect(combinedName(r)).toMatch(/^The \w+ \w+$/);
    const pure = classifyArchetype(PROTOTYPES['Hub City'], settings);
    expect(pure.primary).toBe('Hub City');
    expect(pure.secondary).toBeNull();
    expect(combinedName(pure)).toBe('Hub City');
  });

  it('every archetype has a prototype', () => {
    expect(Object.keys(PROTOTYPES).sort()).toEqual([...ARCHETYPES].sort());
  });
});

describe('urban structure and scale (LA6)', () => {
  it('scale thresholds', () => {
    expect([10, 49, 50, 299, 300, 1499, 1500].map(networkScale)).toEqual(['Village', 'Village', 'Town', 'Town', 'City', 'City', 'Metropolis']);
  });

  it('urban structure rules', () => {
    expect(urbanStructure(3, 0, [], ['L1', 'L2'])).toBe('Archipelago');
    expect(urbanStructure(2, 4, [], ['L1', 'L2'])).toBe('Intercity Network');
    const hubPairs: [string, string][] = [['L1', 'L2'], ['L1', 'L3'], ['L1', 'L4']];
    expect(urbanStructure(1, 0, hubPairs, ['L1', 'L2', 'L3', 'L4', 'L5'])).toBe('Metropolitan Area');
    expect(urbanStructure(1, 0, [['L1', 'L2'], ['L3', 'L4']], ['L1', 'L2', 'L3', 'L4', 'L5'])).toBe('Single City');
    expect(urbanStructure(1, 0, hubPairs.slice(0, 2), ['L1', 'L2', 'L3'])).toBe('Single City');
    // A mesh where every line meets every other has no centre.
    const L = ['L1', 'L2', 'L3', 'L4', 'L5'];
    const mesh = L.flatMap((a, i) => L.slice(i + 1).map((b) => [a, b] as [string, string]));
    expect(urbanStructure(1, 0, mesh, L)).toBe('Single City');
  });
});

describe('identity in the result, not on the map image (LA6; v3 PRD R12)', () => {
  it('the result names the archetype, urban structure and scale; the map image head has no type line', () => {
    const res = generate(synthetic('star', 600), withConfig({}));
    expect(res.identity.archetype.primary).toBe('Hub City');
    expect(res.identity.scale).toBe('City');
    expect(res.svg).not.toContain('Hub City');
    expect(res.svg).not.toContain(res.identity.urban);
    expect(res.svg).not.toContain('class="identity"');
  });
});
