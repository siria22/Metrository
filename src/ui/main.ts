import './style.css';
import { copy, formatNumber } from '../design/copy';
import { withConfig, type MetroConfig } from '../ir/config';
import type { RawGraph } from '../ir/types';
import { createEngine } from '../pipeline/engine';
import { complexityReport } from '../pipeline/metrics';
import { CollectError, type CollectStats } from '../source/github';
import { fetchRepository } from './collect';
import type { MetroResult } from '../pipeline/generate';
import { SelectionError } from '../pipeline/select';
import { synthetic } from '../synthetic/graphs';

type Attrs = Record<string, string | number | boolean | EventListener>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (typeof v === 'boolean') {
      if (v) el.setAttribute(k, '');
    } else el.setAttribute(k, String(v));
  }
  el.append(...children);
  return el;
}

// ---- state ----
let raw: RawGraph | null = null;
/** Remembers stage results, so changing one setting reruns only the stages after it. */
const engine = createEngine();
let result: MetroResult | null = null;
let busy = false;
/** Where the current graph came from; tests are downloaded only when the user asks for them. */
let source: { kind: 'github'; input: string; tests: boolean } | { kind: 'sample' } | null = null;

// ---- view ----
const repoInput = h('input', { type: 'text', id: 'repo', placeholder: copy.form.repoPlaceholder, autocomplete: 'off', spellcheck: false, 'aria-describedby': 'repo-help' });
const generateBtn = h('button', { class: 'primary', type: 'submit' }, copy.form.generate);
const sampleBtn = h('button', { type: 'button', onclick: () => void runSample() }, copy.form.sample);
const status = h('div', { class: 'status', role: 'status', 'aria-live': 'polite' }, copy.status.idle);

const linesRange = h('input', { type: 'range', id: 'lines', min: 2, max: 12, step: 1, value: 10 });
const linesOut = h('output', { for: 'lines' }, '10');
const stationsRange = h('input', { type: 'range', id: 'stations', min: 20, max: 150, step: 5, value: 70 });
const stationsOut = h('output', { for: 'stations' }, '70');
const testsCheck = h('input', { type: 'checkbox', id: 'tests' });
const themeCheck = h('input', { type: 'checkbox', id: 'theme' });
const labelsCheck = h('input', { type: 'checkbox', id: 'labels', checked: true });
const pinnedArea = h('textarea', { id: 'pinned', spellcheck: false, 'aria-describedby': 'path-help' });
const excludedArea = h('textarea', { id: 'excluded', spellcheck: false, 'aria-describedby': 'path-help' });
const applyBtn = h('button', { type: 'button', onclick: () => redraw() }, copy.controls.apply);
const controls = h(
  'fieldset',
  { disabled: true },
  h('div', { class: 'section-title' }, copy.controls.title),
  h('div', { class: 'slider' }, h('label', { for: 'lines' }, copy.controls.lines), linesRange, linesOut),
  h('div', { class: 'slider' }, h('label', { for: 'stations' }, copy.controls.stations), stationsRange, stationsOut),
  h('label', { class: 'check' }, testsCheck, copy.controls.tests),
  h('label', { class: 'check' }, labelsCheck, copy.controls.labels),
  h('label', { class: 'check' }, themeCheck, copy.controls.theme),
  h('div', { class: 'field' }, h('label', { for: 'pinned' }, copy.controls.pinned), pinnedArea),
  h('div', { class: 'field' }, h('label', { for: 'excluded' }, copy.controls.excluded), excludedArea, h('div', { class: 'help', id: 'path-help' }, copy.controls.pathHelp)),
  h('div', { class: 'row' }, applyBtn),
);

const svgBtn = h('button', { type: 'button', disabled: true, onclick: () => downloadSvg() }, copy.export.svg);
const pngBtn = h('button', { type: 'button', disabled: true, onclick: () => void downloadPng() }, copy.export.png);
const reportList = h('dl');
const report = h('div', { class: 'report', hidden: true }, h('div', { class: 'section-title' }, copy.report.title), reportList);

const emptyIcon = new DOMParser().parseFromString(
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><path d="M8 48 L32 24 L88 24 L112 48" stroke="#E3242B" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M60 6 L60 54" stroke="#0067B1" stroke-width="6" stroke-linecap="round"/><circle cx="60" cy="24" r="8" fill="#fff" stroke="#1D1D1F" stroke-width="3"/><circle cx="32" cy="24" r="4.5" fill="#fff" stroke="#E3242B" stroke-width="2.6"/><circle cx="88" cy="24" r="4.5" fill="#fff" stroke="#E3242B" stroke-width="2.6"/></svg>`,
  'image/svg+xml',
).documentElement;
const preview = h('div', { class: 'preview', 'aria-label': copy.report.title }, h('div', { class: 'empty' }, emptyIcon, copy.emptyPreview));

const form = h(
  'form',
  { class: 'field', onsubmit: (e: Event) => (e.preventDefault(), void runRepo()) },
  h('label', { for: 'repo' }, copy.form.repoLabel),
  repoInput,
  h('div', { class: 'help', id: 'repo-help' }, copy.form.repoHelp),
  h('div', { class: 'row' }, generateBtn, sampleBtn),
);

const rails = h('span', { class: 'rails', 'aria-hidden': 'true' });
for (const c of ['var(--red)', 'var(--blue)', 'var(--green)', 'var(--orange)']) rails.append(h('i', { style: `background:${c}` }));

document.getElementById('app')!.append(
  h(
    'div',
    { class: 'shell' },
    h(
      'aside',
      { class: 'side' },
      h(
        'div',
        { class: 'brand' },
        h('div', { class: 'mark' }, rails, copy.brand),
        h('div', { class: 'slogan' }, copy.slogan),
        h('div', { class: 'intro' }, copy.intro),
      ),
      form,
      status,
      controls,
      h('div', { class: 'row' }, svgBtn, pngBtn),
      report,
    ),
    h('main', { class: 'stage' }, preview),
  ),
);

// ---- behaviour ----
function setStatus(text: string, kind: '' | 'busy' | 'ok' | 'error' = '') {
  status.textContent = text;
  status.className = `status ${kind}`.trim();
}

function setBusy(on: boolean) {
  busy = on;
  generateBtn.disabled = on;
  sampleBtn.disabled = on;
}

function readConfig(): MetroConfig {
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  return withConfig({
    preprocess: { includeTests: testsCheck.checked },
    clustering: { maxLines: Number(linesRange.value) },
    selection: { maxStations: Number(stationsRange.value), pinned: lines(pinnedArea.value), excluded: lines(excludedArea.value) },
    render: { theme: themeCheck.checked ? 'night' : 'paper', showLabels: labelsCheck.checked },
  });
}

function errorText(e: unknown): string {
  if (e instanceof CollectError) return copy.errors[e.code];
  if (e instanceof SelectionError) {
    if (e.code === 'conflict' || e.code === 'unknown-file') return copy.errors[e.code](e.files);
    return copy.errors[e.code](e.need);
  }
  console.error(e);
  return copy.errors.unknown;
}

function redraw(capped = 0): boolean {
  if (!raw) return false;
  const config = readConfig();
  try {
    result = engine.run(raw, config);
  } catch (e) {
    setStatus(errorText(e), 'error');
    return false;
  }
  preview.innerHTML = result.svg;
  attachHover(preview.querySelector('svg')!);
  const r = result.reduced.report;
  const rows: [string, string][] = [
    [copy.report.files, formatNumber(r.files)],
    [copy.report.stations, formatNumber(r.stations)],
    [copy.report.modules, formatNumber(r.modules)],
    [copy.report.lines, formatNumber(r.lines)],
    [copy.report.edges, formatNumber(r.edges)],
    [copy.report.direct, formatNumber(r.directKept)],
    [copy.report.indirect, formatNumber(r.indirectAdded)],
    [copy.report.pairs, copy.report.pairsValue(r.interLinePairsKept, r.interLinePairs)],
  ];
  if (r.isolatedFiles > 0) rows.push([copy.report.isolated, formatNumber(r.isolatedFiles)]);
  const id = result.identity;
  const complexity = complexityReport(result);
  rows.push(
    [
      copy.report.archetype,
      copy.report.archetypeValue(id.combined, id.archetype.primary, id.archetype.secondary, id.archetype.distances[0].archetype),
    ],
    [copy.report.urban, copy.report.urbanValue(id.urban)],
    [copy.report.scale, copy.report.scaleValue(id.scale)],
    [copy.report.ncs, copy.report.ncsValue(complexity.representation.ncs)],
    [copy.report.cycles, copy.report.cyclesValue(complexity.structural.sccCount, complexity.structural.largestScc)],
  );
  reportList.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  report.hidden = false;
  controls.disabled = false;
  svgBtn.disabled = false;
  pngBtn.disabled = false;
  const done = copy.status.done(r.stations, r.lines);
  setStatus(capped > 0 ? `${done} ${copy.status.capped(capped)}` : done, 'ok');
  return true;
}

/**
 * Hovering a line, a station or a legend row brings its line(s) forward and fades the rest.
 * The wide transparent hit paths exist only on the page, never in the downloaded SVG.
 */
function attachHover(svg: SVGSVGElement) {
  for (const path of svg.querySelectorAll<SVGPathElement>('path.ln')) {
    const hit = path.cloneNode(true) as SVGPathElement;
    hit.setAttribute('class', 'hit');
    hit.setAttribute('stroke', 'transparent');
    hit.setAttribute('stroke-width', '18');
    path.after(hit);
  }
  const tagged = [...svg.querySelectorAll<SVGElement>('[data-line], [data-lines]')];
  const linesOf = (el: SVGElement) => (el.dataset.line ?? el.dataset.lines ?? '').split(' ').filter(Boolean);
  let current = '';
  const focus = (ids: string[]) => {
    const key = ids.join(' ');
    if (key === current) return;
    current = key;
    svg.classList.toggle('focusing', ids.length > 0);
    for (const el of tagged) el.classList.toggle('on', ids.length > 0 && linesOf(el).some((x) => ids.includes(x)));
  };
  svg.addEventListener('pointerover', (e) => {
    const el = (e.target as Element).closest<SVGElement>('[data-line], [data-lines]');
    focus(el ? linesOf(el) : []);
  });
  svg.addEventListener('pointerleave', () => focus([]));
}

function loadRaw(next: RawGraph, stats?: CollectStats) {
  raw = next;
  setStatus(copy.status.drawing, 'busy');
  requestAnimationFrame(() => redraw(stats?.cappedFiles ?? 0));
}

async function runRepo(input = repoInput.value) {
  if (busy) return;
  setBusy(true);
  const tests = testsCheck.checked;
  try {
    const { raw: next, stats } = await fetchRepository(input, {
      includeTests: tests,
      onProgress: (p) => {
        if (p.phase === 'repo') setStatus(copy.status.repo, 'busy');
        else if (p.phase === 'tree') setStatus(copy.status.tree, 'busy');
        else setStatus(copy.status.files(p.done, p.total), 'busy');
      },
    });
    source = { kind: 'github', input, tests };
    loadRaw(next, stats);
  } catch (e) {
    setStatus(errorText(e), 'error');
  } finally {
    setBusy(false);
  }
}

async function runSample() {
  if (busy) return;
  const sample = synthetic('sbm', 900, 1);
  sample.meta = { ...sample.meta, owner: 'example', name: 'metro-sample' };
  source = { kind: 'sample' };
  loadRaw(sample);
}

for (const [range, out] of [
  [linesRange, linesOut],
  [stationsRange, stationsOut],
] as const) {
  range.addEventListener('input', () => (out.textContent = range.value));
  range.addEventListener('change', () => redraw());
}
for (const c of [themeCheck, labelsCheck]) c.addEventListener('change', () => redraw());
testsCheck.addEventListener('change', () => {
  if (source?.kind === 'github' && source.tests !== testsCheck.checked) void runRepo(source.input);
  else redraw();
});

function fileBase(): string {
  const m = result?.network.meta;
  return m ? `${m.owner}-${m.name}-metro`.replace(/[^\w.-]+/g, '-') : 'metro';
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadSvg() {
  if (!result) return;
  save(new Blob([result.svg], { type: 'image/svg+xml' }), `${fileBase()}.svg`);
}

async function downloadPng() {
  if (!result) return;
  const svg = result.svg;
  const w = Number(/width="(\d+)"/.exec(svg)?.[1] ?? 1200);
  const hgt = Number(/height="(\d+)"/.exec(svg)?.[1] ?? 800);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
  const scale = 2;
  const canvas = h('canvas', { width: w * scale, height: hgt * scale });
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  canvas.toBlob((blob) => blob && save(blob, `${fileBase()}.png`), 'image/png');
}

// Shareable links: ?repo=owner/name draws that repository on load, ?sample draws the example.
const params = new URLSearchParams(location.search);
const linked = params.get('repo');
if (linked) {
  repoInput.value = linked;
  void runRepo(linked);
} else if (params.has('sample')) {
  void runSample();
}
