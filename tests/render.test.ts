import { describe, expect, it } from 'vitest';
import { withConfig } from '../src/ir/config';
import { generate } from '../src/pipeline/generate';
import { synthetic } from '../src/synthetic/graphs';

describe('line tags for hover highlighting', () => {
  const res = generate(synthetic('sbm', 900), withConfig({}));
  const svg = res.svg;

  it('tags each line path with its line id and name', () => {
    for (const l of res.network.lines) {
      if (l.segments.length === 0) continue;
      expect(svg).toContain(`<path class="ln" data-line="${l.id}"`);
    }
    expect((svg.match(/class="ln"/g) ?? []).length).toBe(res.network.lines.filter((l) => l.segments.length).length);
    expect(svg).toMatch(/<path class="ln" data-line="L01"[^>]*><title>[^<]+<\/title><\/path>/);
  });

  it('tags stations and labels with every line they sit on', () => {
    for (const s of res.network.stations) {
      const p = res.layout.positions[s.id];
      const lines = [...s.lines].sort().join(' ');
      expect(svg).toMatch(new RegExp(`<circle class="st(-x)?" data-lines="${lines}" cx="${Math.round(p.x * 10) / 10}"`));
    }
    expect((svg.match(/<text class="lb" data-lines="/g) ?? []).length).toBe(res.layout.labels.length);
  });

  it('tags transfer passages with both lines and legend rows with their line', () => {
    expect((svg.match(/<path class="tr" data-lines="/g) ?? []).length).toBe(2 * res.network.transfers.length);
    expect((svg.match(/<g class="lg" data-line="/g) ?? []).length).toBe(res.network.lines.length);
  });
});
