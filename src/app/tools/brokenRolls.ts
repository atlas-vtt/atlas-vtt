/**
 * Where a text holds an `@` reference still written, which names no number, and what is joined to it: a roll
 * there is part of one that cannot be made (`1d8 + (2 + 1d@luck)`), so none of it rolls. Pure.
 *
 * The text is read once, from its start: references, dice, numbers, what joins them, and words. What stands right
 * beside a reference belongs to it, whatever is between (`2d6 @int`); from there on only an operator on the same
 * line joins one term to the next. A slash before a die parts two rolls (`1d8 + 3 / 1d@luck`), as in `textRolls.ts`.
 */
import { DIE, DIE_BEFORE_REFERENCE, ENDS, LABEL, MODIFIERS, ONE_DIE, OPENS, REFERENCE, SIDE } from './rollSyntax';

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

/** A reference and those written against it: `@leveld@dex`. */
const REFERENCES = `${REFERENCE}(?:${REFERENCE})*`;
/** What a die may say after such a size: its path takes in the letters of a modifier (`1d@dexro<2`), so a comparison may stand alone. */
const AFTER_SIZE = String.raw`(?:(?:<=|>=|[<>=])\d+)?${MODIFIERS}${LABEL}`;
const TOKENS = new RegExp([
  // Written against a die or a bonus it names nothing either: `2d8@str`, `+4@str`.
  String.raw`(?<glued>(?:${OPENS}${DIE}|(?<=(?<![\p{L}_])[+\-−*/×])\d+)${LABEL}${SIDE}${REFERENCES})`,
  `(?<sized>${DIE_BEFORE_REFERENCE}${REFERENCES}${AFTER_SIZE})`,
  // The die it counts is part of its term: `@level d6`, `@level d@dex`.
  String.raw`(?<counted>(?<![\w.])${REFERENCES}[ \t]*(?:${ONE_DIE}${LABEL}${ENDS}|d${REFERENCES}${AFTER_SIZE}))`,
  String.raw`(?<bare>(?<![\w.])${REFERENCES}${LABEL})`,
  `(?<die>${OPENS}${DIE}${LABEL}${ENDS}${SIDE})`,
  String.raw`(?<number>${OPENS}\d+(?:\.\d+)?${LABEL}${ENDS}${SIDE})`,
  // A label after a bracket is the group's: `(1d6 + 2)[fire]`.
  String.raw`(?<join>(?:[\s()+\-−–*/×]|(?<=\))\[[\p{L}\p{N} '\-]{1,24}\])+)`,
  String.raw`[\p{L}\p{M}\p{N}_]+`,
  '[^]',
].join('|'), 'giu');

const OPERATOR_ON_LINE = /^[^\n\r]*[+\-−–*/×][^\n\r]*$/;
const ENDS_IN_SLASH = /\/[ \t]*$/;

function joinedBy(join: string, before: Term, now: Pick<Term, 'reference' | 'die'>): Term['joined'] {
  const partsRolls = now.die && (before.die || !before.reference);
  if (partsRolls && ENDS_IN_SLASH.test(join)) return null;
  if (OPERATOR_ON_LINE.test(join.replace(/\[[^\]]*\]/g, ''))) return 'operator';
  return before.reference || now.reference ? 'beside' : null;
}

function termsOf(text: string): Term[] {
  const terms: Term[] = [];
  // What stands between the last term and here; null once a word parted them.
  let join: string | null = null;
  for (const token of text.matchAll(TOKENS)) {
    const { glued, sized, counted, bare, die, number, join: between } = token.groups ?? {};
    if (between !== undefined) {
      if (join !== null) join += between;
      continue;
    }
    const sizes = glued ?? sized ?? counted;
    if ((sizes ?? bare ?? die ?? number) === undefined) {
      join = null;
      continue;
    }
    const now = { reference: (sizes ?? bare) !== undefined, die: (sizes ?? die) !== undefined };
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
