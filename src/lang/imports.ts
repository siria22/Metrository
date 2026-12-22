import type { EdgeKind } from '../ir/types';

export interface Specifier {
  spec: string;
  kind: EdgeKind;
}

/** Replaces comments with spaces and keeps string literals intact, so offsets stay stable. */
export function stripComments(code: string): string {
  const out: string[] = [];
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }
    if (c === '/' && next === '*') {
      out.push('  ');
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        out.push(code[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (i < n) {
        out.push('  ');
        i += 2;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      out.push(c);
      i++;
      while (i < n && code[i] !== quote) {
        if (code[i] === '\\' && i + 1 < n) {
          out.push(code[i], code[i + 1]);
          i += 2;
          continue;
        }
        if (quote !== '`' && code[i] === '\n') break;
        out.push(code[i]);
        i++;
      }
      if (i < n && code[i] === quote) {
        out.push(quote);
        i++;
      }
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join('');
}

const PATTERNS: { re: RegExp; kind: (m: RegExpExecArray) => EdgeKind; spec: number }[] = [
  {
    re: /\b(import|export)\s+(?:type\s+)?(?:[^'"`;()]*?\s)?from\s*(['"])([^'"\n]+)\2/g,
    kind: (m) => (m[1] === 'export' ? 'reexport' : 'import'),
    spec: 3,
  },
  { re: /\bimport\s*(['"])([^'"\n]+)\1/g, kind: () => 'import', spec: 2 },
  { re: /\bimport\s*\(\s*(['"`])([^'"`\n$]+)\1\s*\)/g, kind: () => 'dynamic', spec: 2 },
  { re: /\brequire\s*\(\s*(['"`])([^'"`\n$]+)\1\s*\)/g, kind: () => 'require', spec: 2 },
];

/** Module specifiers in source order. Resolution happens elsewhere. */
export function extractSpecifiers(code: string): Specifier[] {
  const text = stripComments(code);
  const found: { index: number; spec: string; kind: EdgeKind }[] = [];
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(text))) {
      if (m.index > 0 && /[.$\w]/.test(text[m.index - 1])) continue;
      found.push({ index: m.index, spec: m[p.spec], kind: p.kind(m) });
    }
  }
  found.sort((a, b) => a.index - b.index);
  return found.map(({ spec, kind }) => ({ spec, kind }));
}

export function countLoc(code: string): number {
  let n = 0;
  for (const line of code.split('\n')) if (line.trim() !== '') n++;
  return n;
}
