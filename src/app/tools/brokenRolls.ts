/**
 * Where a text holds an `@` reference still written, which names no number, and what is joined to it: a roll
 * there is part of one that cannot be made (`1d8 + (2 + 1d@luck)`), so none of it rolls. Pure.
 *
 * The text is read once, from its start: references, dice, numbers, what joins them, and words. What stands right
 * beside a reference belongs to it, whatever is between (`@level d6`); from there on only an operator on the same
 * line joins one term to the next. A slash between two dice parts two rolls (`1d8/1d@luck`), as in `textRolls.ts`.
 */
import { DIE, DIE_BEFORE_REFERENCE, DIE_OPENS, ENDS, LABEL, MODIFIERS } from './rollSyntax';

export interface TextSpan {
  readonly from: number;
  readonly to: number;
}

interface Term extends TextSpan {
  readonly reference: boolean;
  readonly die: boolean;
  /** How it hangs on the term before it: by an operator, by standing right beside it, or not at all. */
  readonly joined: 'operator' | 'beside' | null;
}

const PATH = String.raw`@[a-z_][\w.-]*`;
const TOKENS = new RegExp([
  // A reference written against a die or number (`2d8@str`) names nothing either.
  String.raw`(?<glued>${DIE_OPENS}(?:${DIE}|\d+)${LABEL}${PATH})`,
  String.raw`(?<sized>${DIE_BEFORE_REFERENCE})${PATH}${MODIFIERS}${LABEL}`,
  String.raw`(?<bare>(?<![\w.])${PATH})${LABEL}`,
  String.raw`(?<die>${DIE_OPENS}${DIE}${LABEL}${ENDS})`,
  String.raw`(?<number>${DIE_OPENS}\d+(?:\.\d+)?${LABEL}${ENDS})`,
  String.raw`(?<join>[\s()+\-−–*/×]+)`,
  String.raw`[\p{L}\p{M}\p{N}_]+`,
  String.raw`[^]`,
].join('|'), 'giu');

const OPERATOR_ON_LINE = /^[^\n\r]*[+\-−–*/×][^\n\r]*$/;
const ENDS_IN_SLASH = /\/[ \t]*$/;

function joinedBy(join: string, before: Term, now: Pick<Term, 'reference' | 'die'>): Term['joined'] {
  if (ENDS_IN_SLASH.test(join) && before.die && now.die) return null;
  if (OPERATOR_ON_LINE.test(join)) return 'operator';
  return before.reference || now.reference ? 'beside' : null;
}

function termsOf(text: string): Term[] {
  const terms: Term[] = [];
  // What stands between the last term and here; null once a word parted them.
  let join: string | null = null;
  for (const token of text.matchAll(TOKENS)) {
    const { glued, sized, bare, die, number, join: between } = token.groups ?? {};
    if (between !== undefined) {
      if (join !== null) join += between;
      continue;
    }
    const reference = glued ?? sized ?? bare;
    if (reference === undefined && die === undefined && number === undefined) {
      join = null;
      continue;
    }
    const now = { reference: reference !== undefined, die: (glued ?? sized ?? die) !== undefined };
    const before = terms[terms.length - 1];
    terms.push({ ...now, from: token.index, to: token.index + token[0].length, joined: before && join !== null ? joinedBy(join, before, now) : null });
    join = '';
  }
  return terms;
}

/** The terms of `text` that are a reference still written or hang on one, in order. */
export function brokenSpans(text: string): TextSpan[] {
  if (!text.includes('@')) return [];
  const terms = termsOf(text);
  // Operators lead from a reference to every term of its formula, on both sides.
  const hangs = terms.map((term) => term.reference);
  for (let at = 1; at < terms.length; at++) {
    if (hangs[at - 1] && terms[at]!.joined === 'operator') hangs[at] = true;
  }
  for (let at = terms.length - 2; at >= 0; at--) {
    if (hangs[at + 1] && terms[at + 1]!.joined === 'operator') hangs[at] = true;
  }
  const isBeside = (at: number): boolean =>
    (terms[at]!.joined === 'beside' && terms[at - 1]!.reference) || (terms[at + 1]?.joined === 'beside' && terms[at + 1]!.reference);
  return terms.filter((_, at) => hangs[at] || isBeside(at));
}
