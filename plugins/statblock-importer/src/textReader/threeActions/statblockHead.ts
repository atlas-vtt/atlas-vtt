import type { BookLine } from '../../detect/detectTypes';
import { printed, titleCase } from '../../detect/textNorm';
import { numberOf } from './printedNumbers';
import { cut, NO_TEXT, placedText, type PlacedText } from './placedText';

/** The head of a statblock: its name with its kind and level at the line's end ("ARBITER … CREATURE 1"), and its traits in capitals under it. Pure. */

export interface StatblockHead {
  readonly name: PlacedText;
  /** The word before the level: "creature", "hazard" or another. */
  readonly kind: string | null;
  readonly level: number | null;
  readonly levelText: PlacedText;
  readonly rarity: string | null;
  readonly size: string | null;
  readonly traits: readonly string[];
  readonly traitText: PlacedText;
  /** What a hazard says of itself without a name in bold: its complexity, or its whole text. */
  readonly prose: PlacedText;
}

/** What a statblock is, with its level, at the end of its name's line. */
export const KIND_AND_LEVEL = /(?:^|\s)(creature|hazard|haunt|trap)\s*([-\u2013\u2212]?\s*\d+)$/i;
const SIZES = new Set(['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']);
const RARITIES = new Set(['Common', 'Uncommon', 'Rare', 'Unique']);

/** A trait each span; where a line is one span, a trait each word. */
function traitsOf(lines: readonly BookLine[]): string[] {
  return lines.flatMap(({ spans }) => {
    const own = spans.filter((span) => !span.symbol && span.text.trim() !== '');
    return own.length === 1 ? printed(own[0]?.text ?? '').split(/\s+/) : own.flatMap((span) => span.text.trim().split(/\s{2,}/));
    // An alignment stays as it is printed ("LE").
  }).map((trait) => printed(trait)).map((trait) => (trait.length > 2 ? titleCase(trait) : trait)).filter((trait) => /\p{L}/u.test(trait));
}

export function readHead(lines: readonly BookLine[]): StatblockHead {
  let ends = 0;
  let title = NO_TEXT;
  let found: RegExpExecArray | null = null;
  while (ends < lines.length && !found) {
    ends++;
    title = placedText(lines.slice(0, ends));
    found = KIND_AND_LEVEL.exec(title.text);
  }
  if (!found) {
    // A box that starts under the line's end, or a print without a level: the first line is the name.
    title = placedText(lines.slice(0, 1));
    ends = 1;
  }
  const under = lines.slice(ends);
  const said = under.findIndex(({ text }) => /\p{Ll}/u.test(text));
  const rest = under.slice(0, said < 0 ? under.length : said);
  const traits = traitsOf(rest);
  const at = found?.index ?? title.text.length;
  return {
    name: cut(title, 0, at),
    kind: found?.[1]?.toLowerCase() ?? null,
    level: found ? numberOf(found[2] ?? '') : null,
    levelText: found ? cut(title, title.text.length - (found[2]?.length ?? 0)) : NO_TEXT,
    rarity: traits.find((trait) => RARITIES.has(trait)) ?? null,
    size: traits.find((trait) => SIZES.has(trait)) ?? null,
    traits: traits.filter((trait) => !RARITIES.has(trait) && !SIZES.has(trait)),
    traitText: placedText(rest),
    prose: placedText(under.slice(rest.length)),
  };
}
