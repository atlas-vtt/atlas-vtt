/** The parts a roll written in a text is made of, as sources for the expressions that find them (flags `giu`). Pure. */

/** What ends a die or number: no more of a word or a number right after it ("2d6.5"). */
export const ENDS = String.raw`(?![\p{L}\p{N}_]|\.\d)`;

/** Dice with their modifiers, in the order the parser reads them: reroll, explode (not a single bare `!`), keep or drop, count. */
export const MODIFIERS = [
  String.raw`(?:r[or]?(?:(?:<=|>=|<|>)?\d+)?)?`,
  String.raw`(?:!!(?:\d+|i)?|!(?:\d+|i)|xo?(?:>=?\d+)?)?`,
  String.raw`(?:[kd][hl]?\d*)?`,
  String.raw`(?:(?:c[sf](?:>=|<=|[<>=])|>=|<=)\d+)?`,
].join('');
export const DIE = String.raw`\d*d(?:\d+|%|f)${MODIFIERS}`;
export const LABEL = String.raw`(?:\[[\p{L}\p{N} '\-]{1,24}\])?`;

/**
 * What stands before a die that opens a term, its count included: nothing of a word, an address or a number
 * (`mid@x`, `mail1d@x`, `jo-d@x`, `1.5d@x`).
 */
export const DIE_OPENS = String.raw`(?<![\p{L}\p{M}\p{N}_.]|[\p{L}\p{M}_]-)`;
/** A die whose size is a reference, up to its `@`: `1d@dex`. */
export const DIE_BEFORE_REFERENCE = String.raw`${DIE_OPENS}\d*d`;
