// Ledger diff DF27: the screen identity card and the first-screen example cards never break a line inside a type
// name; the line breaks before the name instead, in both screen languages, as the poster's Type cell does (DF26,
// src/render/poster.ts `wrap` with `keep`). The copy strings stay as they are: at render time each type name becomes a
// span the style sheet keeps on one line (`.keep`, white-space: nowrap), so the text of the line is unchanged.
import { ARCHETYPES } from '../identity/archetypes';
import { scoreUnits } from '../render/poster';

/** A piece of a line: `keep` marks a phrase that must stay on one line. The pieces' texts join back to the line. */
export interface KeepRun {
  readonly text: string;
  readonly keep: boolean;
}

/**
 * `text` cut at each occurrence of a `keep` phrase (the six type names by default, both names of the mixed form
 * included). Where two phrases start at the same place the longer wins; text between phrases is a run of its own.
 */
export function keepRuns(text: string, keep: readonly string[] = ARCHETYPES): KeepRun[] {
  const runs: KeepRun[] = [];
  let from = 0;
  for (;;) {
    let at = -1;
    let phrase = '';
    for (const p of keep) {
      const i = p ? text.indexOf(p, from) : -1;
      if (i >= 0 && (at < 0 || i < at || (i === at && p.length > phrase.length))) [at, phrase] = [i, p];
    }
    if (at < 0) break;
    if (at > from) runs.push({ text: text.slice(from, at), keep: false });
    runs.push({ text: phrase, keep: true });
    from = at + phrase.length;
  }
  if (from < text.length || runs.length === 0) runs.push({ text: text.slice(from), keep: false });
  return runs;
}

/** `text` as nodes for a line element: each kept phrase is a `span.keep`, the rest plain text (same textContent). */
export function keepNodes(text: string, keep: readonly string[] = ARCHETYPES): (string | HTMLSpanElement)[] {
  return keepRuns(text, keep).map((run) => {
    if (!run.keep) return run.text;
    const span = document.createElement('span');
    span.className = 'keep';
    span.textContent = run.text;
    return span;
  });
}

/**
 * Diff DF40: a score value as nodes that break only between its units (`scoreUnits`: 「22:」, 「역 80개,」, 「노선 12개」):
 * each unit is a `span.phrase` (inline-block, at most the line's width), so the value fills a line greedily and moves a
 * count to the next line with its noun; a unit breaks inside only when it alone is wider than its box. Same
 * textContent.
 */
export function phraseNodes(text: string): (string | HTMLSpanElement)[] {
  return scoreUnits(text).flatMap((unit, i) => {
    const span = document.createElement('span');
    span.className = 'phrase';
    span.textContent = unit;
    return i === 0 ? [span] : [' ', span];
  });
}
