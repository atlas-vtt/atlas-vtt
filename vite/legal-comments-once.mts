import type { Plugin } from 'vite';
import { parseSync } from 'vite';

/** What rolldown keeps as a legal comment (`output.comments.legal`). */
function isLegal(comment: string): boolean {
  return comment.startsWith('/*!') || comment.startsWith('//!') || /@license|@preserve/.test(comment);
}

const LINE_BREAK = /[\n\r\u2028\u2029]/;
const SPACE = /\s/;

/**
 * `code` with every legal comment that repeats an earlier one word for word left out. The licence stays
 * once in the file. lucide-react puts its notice in each icon's module, and rolldown keeps every copy:
 * 251 of them, 42 kB. A comment that held a line break leaves one where none stands beside it, so
 * automatic semicolon insertion and the tokens on either side read as before.
 */
export function withLegalCommentsOnce(code: string): string {
  const seen = new Set<string>();
  let kept = '';
  let at = 0;
  for (const { start, end } of parseSync('bundle.js', code).comments) {
    const comment = code.slice(start, end);
    if (!isLegal(comment)) continue;
    if (!seen.has(comment)) {
      seen.add(comment);
      continue;
    }
    const breaks = LINE_BREAK.test(comment);
    const beside = (char: string | undefined): boolean => char !== undefined && (breaks ? LINE_BREAK : SPACE).test(char);
    const before = beside(code[start - 1]);
    const after = beside(code[end]);
    kept += code.slice(at, start) + (before || after ? '' : breaks ? '\n' : ' ');
    at = before && after ? end + 1 : end;
  }
  return kept + code.slice(at);
}

/** Keeps each legal comment of a chunk once. A chunk with a source map keeps its comments, which the map points past. */
export function legalCommentsOnce(): Plugin {
  return {
    name: 'atlas-legal-comments-once',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk' && !output.map) output.code = withLegalCommentsOnce(output.code);
      }
    },
  };
}
