import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { boldRuns, cut, NO_TEXT, placedText, type PlacedText } from './placedText';

/**
 * A statblock's lines as its items. Each opens with a name set bold at the start of a line ("Languages", "Melee", an
 * ability's own name); the words set bold inside one ("Damage", "Trigger", a spell's rank) are parts of it, also where a
 * line happens to start with them. What stands above the first item every statblock has is its head. Pure.
 */

export interface StatItem {
  readonly name: string;
  /** All that follows the name. */
  readonly body: PlacedText;
}

export interface StatblockItems {
  readonly head: readonly BookLine[];
  readonly items: readonly StatItem[];
}

/** The parts of an ability, which may follow its name in one run of bold. A font may leave the two f's of a word unsaid (U+FFFD). */
const INSIDE = String.raw`damage|e(?:ff|\ufffd)ect|triggers?|requirements?|frequency`;
/** The parts of an item, which start none. */
const PARTS = new RegExp(String.raw`^(?:${INSIDE}|(?:critical )?(?:success|failure)|saving(?: throw)?|throw|(?:maximum )?duration|maximum|onset|stage \d+|(?:cantrips?|constant)(?: \(.*)?|\(?\d+(?:st|nd|rd|th)\)?|fort|ref|will|dex|con|int|wis|cha|immunit(?:y|ies)|weakness(?:es)?|resistances?|special|attack|cost|range|area|targets?|defense|bt)$`, 'i');
const NAME_AND_PART = new RegExp(String.raw`^(.*\S)\s+(?:${INSIDE})$`, 'i');
const OUTCOME = /^(?:critical )?(?:success|failure)$/i;
/** The first item of a creature, and those a hazard may open with. */
const FIRST = /^(?:perception|stealth|complexity|description|disable|ac)$/i;

const firstOf = (line: BookLine): LineSpan | undefined => line.spans.find((span) => !span.symbol && span.text.trim() !== '');

/** The words a line opens with in bold; empty where it opens with none. */
function opening(line: BookLine): string {
  if (!firstOf(line)?.bold) return '';
  return (boldRuns(placedText([line]))[0]?.text ?? '').replace(/[:.;,]$/, '').trim();
}

/** A saving throw's outcome and a bulleted line stand on a line of their own. */
function breaksAt(line: BookLine): string | null {
  if (line.bullet) return '- ';
  return OUTCOME.test(opening(line)) ? '' : null;
}

function itemOf(lines: readonly BookLine[]): StatItem {
  const whole = placedText(lines, breaksAt);
  const run = boldRuns(whole)[0];
  if (!run) return { name: '', body: NO_TEXT };
  const name = NAME_AND_PART.exec(run.text)?.[1] ?? run.text;
  return { name: name.replace(/[:.;,]$/, '').trim(), body: cut(whole, run.from + name.length) };
}

/** The items of a statblock whose `lines` stand from top to bottom; `null` where none opens one as these do. */
export function statblockItems(lines: readonly BookLine[]): StatblockItems | null {
  const first = lines.findIndex((line) => FIRST.test(opening(line)));
  if (first < 0) return null;
  const items: BookLine[][] = [];
  for (const line of lines.slice(first)) {
    const name = opening(line);
    const last = items[items.length - 1];
    if (!last || (name !== '' && !PARTS.test(name))) items.push([line]);
    else last.push(line);
  }
  return { head: lines.slice(0, first), items: items.map(itemOf) };
}
