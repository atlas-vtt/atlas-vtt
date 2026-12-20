import type { TextLine } from './pageReferences';

/**
 * Unmistakable dice expressions in a page's text ("2d6 + 3", "1d8 − 1", "d20", "4d6kh3", "1d20+5 adv").
 * Requires at least one explicit die term with bounded count (1..100) and sides (2..1000, `%`, or `f`),
 * never matches bare signed modifiers ("+4", "-2") or expressions attached to letters/decimals, and only
 * crosses a line break when an arithmetic operator (`+`, `-`, `−`) cleanly continues onto the next line. Pure.
 */

export interface PageDiceHit {
  /** Normalized dice formula handed to Atlas (`−`/`–` -> `-`, `×` -> `*`, collapsed spaces except before `adv`/`dis`). */
  readonly formula: string;
  /** Matched text as printed on the page (wrapped lines joined by a single space). */
  readonly text: string;
  /** Character offsets as the page counts them (`from` inclusive, `to` exclusive). */
  readonly from: number;
  readonly to: number;
}

const MAX_COUNT = 100;
const MAX_SIDES = 1000;
const MAX_TERMS = 12;
const MAX_FORMULA_LENGTH = 100;

/** Characters that cannot stand immediately before an opening die term. */
const BEFORE_BLOCK = /[\p{L}\p{N}_]/u;
/** Characters that cannot stand immediately after a die term or constant term. */
const AFTER_BLOCK = /^[\p{L}\p{N}_]|^\.\d/u;

/** Candidate opening die term: optional digits, `d`/`D`, numeric sides or `%` or `f`/`F`, plus optional modifiers. */
const DIE_CANDIDATE = /(?<![\p{L}\p{N}_])(\d*)([dD])(\d+|%|[fF])(?:(r[or]?(?:(?:<=|>=|<|>)?\d{1,4})?)?(!!(?:\d{1,2}|i)?|!(?:\d{1,2}|i)|xo(?:>=?\d{1,4})?|x(?:>=|>)\d{1,4})?([kd](?:[hl]\d{0,3}|\d{1,3}))?(c[sf](?:>=|<=|>|<|=)\d{1,4})?)/giu;

/** Sticky die term for chained operands after an operator. */
const DIE_STICKY = /(\d*)([dD])(\d+|%|[fF])(?:(r[or]?(?:(?:<=|>=|<|>)?\d{1,4})?)?(!!(?:\d{1,2}|i)?|!(?:\d{1,2}|i)|xo(?:>=?\d{1,4})?|x(?:>=|>)\d{1,4})?([kd](?:[hl]\d{0,3}|\d{1,3}))?(c[sf](?:>=|<=|>|<|=)\d{1,4})?)/iy;

/** Sticky integer constant operand (0..9999, no leading zeros on multi-digit integers). */
const INT_STICKY = /(0|[1-9]\d{0,3})/y;

/** `+`/`-`/`−` continuing cleanly across a single line break, or a same-line arithmetic operator. */
const OPERATOR = /(?:[ \t\u00a0\u2009\u202f]*([+\-−])[ \t\u00a0\u2009\u202f]*\n[ \t\u00a0\u2009\u202f]*|[ \t\u00a0\u2009\u202f]*([+\-−–*/×])[ \t\u00a0\u2009\u202f]*)/y;

/** Trailing advantage or disadvantage word on the same line. */
const TRAILING_SIDE = /[ \t\u00a0\u2009\u202f]+(adv|dis)(?![\p{L}\p{N}_])/giu;

/** Page lines joined by `\n`, with each character's page index (`-1` for a joining newline). */
function joined(lines: readonly TextLine[]): { readonly text: string; readonly origin: readonly number[] } {
  let text = '';
  const origin: number[] = [];
  for (const line of lines) {
    if (text) {
      text += '\n';
      origin.push(-1);
    }
    text += line.text;
    for (let at = 0; at < line.text.length; at++) origin.push(line.first + at);
  }
  return { text, origin };
}

/** Whether the character before `index` blocks a die term (letter, digit, underscore, or decimal `1.2d6`). */
function blockedBefore(text: string, index: number): boolean {
  if (index <= 0) return false;
  const prev = text[index - 1] ?? '';
  if (BEFORE_BLOCK.test(prev)) return true;
  if ((prev === '.' || prev === ',') && index >= 2 && /\d/.test(text[index - 2] ?? '')) return true;
  return false;
}

/** Validates count/sides bounds and trailing boundary of a matched die term; returns normalized term or `null`. */
function validDieTerm(text: string, match: RegExpExecArray, end: number): string | null {
  if (AFTER_BLOCK.test(text.slice(end, end + 2))) return null;
  const countStr = match[1] ?? '';
  const sidesStr = match[3] ?? '';
  if (countStr) {
    if (countStr.startsWith('0')) return null;
    const count = Number(countStr);
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_COUNT) return null;
  }
  let sidesNorm: string;
  if (sidesStr === '%') {
    sidesNorm = '%';
  } else if (sidesStr === 'f' || sidesStr === 'F') {
    sidesNorm = 'f';
  } else {
    if (sidesStr.startsWith('0')) return null;
    const sides = Number(sidesStr);
    if (!Number.isSafeInteger(sides) || sides < 2 || sides > MAX_SIDES) return null;
    sidesNorm = String(sides);
  }
  const mods = `${match[4] ?? ''}${match[5] ?? ''}${match[6] ?? ''}${match[7] ?? ''}`.toLowerCase();
  return `${countStr}d${sidesNorm}${mods}`;
}

function normalizeOperator(op: string): string {
  if (op === '−' || op === '–') return '-';
  if (op === '×') return '*';
  return op;
}

export function pageDice(lines: readonly TextLine[]): PageDiceHit[] {
  const { text, origin } = joined(lines);
  const hits: PageDiceHit[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    DIE_CANDIDATE.lastIndex = cursor;
    const first = DIE_CANDIDATE.exec(text);
    if (!first) break;
    const start = first.index;
    const firstEnd = start + first[0].length;
    if (blockedBefore(text, start)) {
      cursor = firstEnd;
      continue;
    }
    const firstTerm = validDieTerm(text, first, firstEnd);
    if (!firstTerm) {
      cursor = firstEnd;
      continue;
    }

    let end = firstEnd;
    let formula = firstTerm;
    let terms = 1;

    while (terms < MAX_TERMS) {
      OPERATOR.lastIndex = end;
      const opMatch = OPERATOR.exec(text);
      if (!opMatch) break;
      const rawOp = opMatch[1] ?? opMatch[2] ?? '';
      const normOp = normalizeOperator(rawOp);
      const nextAt = end + opMatch[0].length;

      // Try a chained die term (never across `/`, since `1d8/1d10` is two alternative rolls, not division).
      let nextTerm: string | null = null;
      let nextEnd = nextAt;
      if (normOp !== '/') {
        DIE_STICKY.lastIndex = nextAt;
        const dieNext = DIE_STICKY.exec(text);
        if (dieNext) {
          const candidateEnd = nextAt + dieNext[0].length;
          const valid = validDieTerm(text, dieNext, candidateEnd);
          if (valid) {
            nextTerm = valid;
            nextEnd = candidateEnd;
          }
        }
      }

      if (nextTerm === null) {
        INT_STICKY.lastIndex = nextAt;
        const intNext = INT_STICKY.exec(text);
        if (intNext) {
          const candidateEnd = nextAt + intNext[0].length;
          const value = Number(intNext[0]);
          const validDivisor = normOp !== '/' || value !== 0;
          if (validDivisor && !AFTER_BLOCK.test(text.slice(candidateEnd, candidateEnd + 2))) {
            nextTerm = intNext[0];
            nextEnd = candidateEnd;
          }
        }
      }

      if (nextTerm === null) break;
      const candidateFormula = `${formula}${normOp}${nextTerm}`;
      if (candidateFormula.length > MAX_FORMULA_LENGTH) break;
      formula = candidateFormula;
      end = nextEnd;
      terms += 1;
    }

    // Optional trailing `adv` or `dis` on the same line.
    TRAILING_SIDE.lastIndex = end;
    const side = TRAILING_SIDE.exec(text);
    if (side && side.index === end) {
      const sideWord = (side[1] ?? '').toLowerCase();
      const candidateFormula = `${formula} ${sideWord}`;
      if (candidateFormula.length <= MAX_FORMULA_LENGTH) {
        formula = candidateFormula;
        end += side[0].length;
      }
    }

    const from = origin[start] ?? -1;
    const to = origin[end - 1] ?? -1;
    if (from >= 0 && to >= from) {
      const displayText = text.slice(start, end).replace(/\s+/g, ' ');
      hits.push({ formula, text: displayText, from, to: to + 1 });
    }
    cursor = end;
  }

  return hits;
}
