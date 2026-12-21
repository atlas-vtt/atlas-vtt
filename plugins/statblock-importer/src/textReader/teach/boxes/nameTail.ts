import type { BookLine } from '../../../detect/detectTypes';
import { FIELD_GAP_EM } from '../../../detect/recordNames';
import { HAS_WORD, normKey } from '../../../detect/textNorm';

/**
 * A name line's slot tail: what a book prints on a creature's name line after its name, a bracketed
 * group ("(Medium undead)", "(450 XP)", "[Level 3]") or a run set off past a gap no word space makes.
 * A recurring label there ("XP", "Level") tells a rating, not a field line: the line still starts a
 * statblock where the user's own statblocks carry that label the same way.
 */

const NO_LABELS: ReadonlySet<string> = new Set();
const TRAILING_GROUP = /\s*[([][^()[\]]*[)\]]\s*$/;

/** The line's leading run: its text up to the first gap wider than a word space, trailing bracketed groups taken off. */
export function leadingRun(line: Pick<BookLine, 'spans'>): string {
  let text = '';
  let end: number | null = null;
  for (const span of line.spans) {
    if (span.symbol) continue;
    if (end !== null && span.text.trim() && span.bbox[0] - end > FIELD_GAP_EM * span.size) break;
    if (span.text.trim()) end = span.bbox[2];
    text += span.text;
  }
  let lead = text.trim();
  for (let cut = lead.replace(TRAILING_GROUP, ''); cut !== lead; cut = lead.replace(TRAILING_GROUP, '')) lead = cut.trim();
  return lead;
}

function holds(key: string, label: string): boolean {
  return ` ${key} `.includes(` ${label} `);
}

/**
 * The labels that stand in the line's tail: its own labels, every one of them there and none in its
 * leading run, and the words of the tail that are among `known` (a long name line holds no label of
 * its own, its rating set among too many words). Null where a label stands in the run or none in a tail.
 */
export function tailLabels(line: Pick<BookLine, 'spans' | 'text'>, labels: readonly string[], known: ReadonlySet<string> = NO_LABELS): string[] | null {
  const lead = leadingRun(line);
  const whole = normKey(line.text);
  const leadKey = normKey(lead);
  if (!HAS_WORD.test(lead) || leadKey === whole || !whole.startsWith(leadKey)) return null;
  const tail = whole.slice(leadKey.length);
  if (labels.some((label) => !holds(tail, label) || holds(leadKey, label))) return null;
  const found = [...new Set([...labels, ...tail.split(' ').filter((word) => known.has(word))])];
  return found.length > 0 ? found : null;
}

const vocabularies = new WeakMap<readonly (readonly string[])[], ReadonlySet<string>>();

/** Every label the Book's lines hold. */
export function labelVocabulary(labels: readonly (readonly string[])[]): ReadonlySet<string> {
  let known = vocabularies.get(labels);
  if (!known) {
    known = new Set(labels.flat());
    vocabularies.set(labels, known);
  }
  return known;
}
