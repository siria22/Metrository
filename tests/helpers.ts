import type { MetroResult } from '../src/pipeline/generate';

/** Throws on the first provenance break. Returns how many items were checked. */
export function checkProvenance(res: MetroResult): number {
  let checked = 0;
  const fail = (msg: string) => {
    throw new Error(`provenance: ${msg}`);
  };
  const files = new Set(res.clean.files.map((f) => f.id));
  const edges = new Map(res.clean.edges.map((e) => [e.id, e]));

  const checkChain = (source: string, target: string, via: string[], prov: string[]) => {
    if (prov.length !== via.length + 1) fail(`chain length ${source}->${target}`);
    const nodes = [source, ...via, target];
    prov.forEach((id, i) => {
      const e = edges.get(id);
      if (!e) fail(`unknown edge ${id}`);
      if (e!.source !== nodes[i] || e!.target !== nodes[i + 1]) fail(`edge ${id} does not join ${nodes[i]}->${nodes[i + 1]}`);
    });
  };

  const reducedByPair = new Map<string, string[][]>();
  const provOf = (fa: string, fb: string) => [...(reducedByPair.get(`${fa}|${fb}`) ?? []), ...(reducedByPair.get(`${fb}|${fa}`) ?? [])].map((p) => p.join());
  for (const r of res.reduced.edges) {
    if (r.kind === 'direct' && r.via.length !== 0) fail(`direct edge with via ${r.id}`);
    if (r.kind === 'indirect' && r.via.length === 0) fail(`indirect edge without via ${r.id}`);
    checkChain(r.source, r.target, r.via, r.provenance);
    const key = `${r.source}|${r.target}`;
    reducedByPair.set(key, [...(reducedByPair.get(key) ?? []), r.provenance]);
    checked++;
  }

  const stations = new Map(res.network.stations.map((s) => [s.id, s]));
  for (const s of res.network.stations) {
    if (!files.has(s.file)) fail(`station ${s.id} has no source file`);
    if (res.clustered.fileLine[s.file] !== s.homeLine) fail(`station ${s.id} home line mismatch`);
    checked++;
  }
  for (const line of res.network.lines) {
    for (const sid of line.stations) if (!stations.get(sid)!.lines.includes(line.id)) fail(`${sid} not marked on ${line.id}`);
    for (const seg of line.segments) {
      const a = stations.get(seg.a)!;
      const b = stations.get(seg.b)!;
      if (seg.kind === 'membership') {
        if (seg.provenance.length !== 0) fail('membership segment with provenance');
      } else {
        if (!provOf(a.file, b.file).includes(seg.provenance.join())) fail(`segment ${seg.a}-${seg.b} provenance`);
      }
      checked++;
    }
  }
  for (const t of res.network.transfers) {
    const a = stations.get(t.a)!;
    const b = stations.get(t.b)!;
    if (!provOf(a.file, b.file).includes(t.provenance.join())) fail(`transfer ${t.a}-${t.b} provenance`);
    if (a.homeLine === b.homeLine) fail(`transfer inside one line ${t.a}-${t.b}`);
    checked++;
  }
  return checked;
}

export function shuffled<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const isOctilinear = (dx: number, dy: number) =>
  (dx !== 0 || dy !== 0) && (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy));

/** Route cells (bends and interior points) that sit on a station the edge does not connect. */
export function passThroughs(res: MetroResult): number {
  const cell = new Map(Object.entries(res.layout.positions).map(([id, p]) => [`${p.x / res.layout.cell},${p.y / res.layout.cell}`, id]));
  let n = 0;
  for (const e of res.layout.edges) {
    for (let i = 0; i + 1 < e.grid.length; i++) {
      const a = e.grid[i];
      const b = e.grid[i + 1];
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      const sx = Math.sign(b.x - a.x);
      const sy = Math.sign(b.y - a.y);
      for (let k = i === 0 ? 1 : 0; k < steps; k++) {
        const id = cell.get(`${a.x + sx * k},${a.y + sy * k}`);
        if (id && id !== e.a && id !== e.b) n++;
      }
    }
  }
  return n;
}
