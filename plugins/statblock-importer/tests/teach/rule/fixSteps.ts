import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { containsPoint, rectCentre, type Rect } from '../../../src/geometry/rect';
import { boxesOf } from '../../../src/scanJob/book/ground';
import type { ReadStatblock } from '../../../src/scanJob/scanJobTypes';
import { withFix, withFixes, type BookTeaching } from '../../../src/teach/bookTeaching';
import type { BoxedStatblock } from '../../../src/textReader/teach/boxes/boxTypes';
import type { FieldFix, FixValue } from '../../../src/textReader/teach/fixes/fixTypes';
import { dragOver, dragsInside, dragsOverShown, pageWords } from './dragSteps';
import type { TruthStatblock } from './inventedBooks';
import { withLabel } from './inventedPages';
import { aboutOf, foundIn, sameValue, type Fixed } from './ruleCheck';
import { pick, type Random } from './seeded';
import type { Session, Step } from './userSteps';

/**
 * How a user fixes values, drawn from a seed: a wrong value by dragging over its words where they stand as one run
 * (alone, or with the label printed before them), by typing it, or by saying the field holds nothing; a value read
 * right by dragging over the place the importer shows for it, inside that place over its one word, or over where the
 * book prints it; a value read right confirmed, or a statblock whose every value is right; and the slips a user makes:
 * a drag over a word more than the type, or over the place shown for one field to fix another. Every fix says what
 * the user meant it to set (`Fixed`), and whether it tells the truth.
 */

/** The fields whose words a slip of the field may move into: text the template takes as it is. */
const TEXT_FIELDS = ['gear', 'senses', 'languages'];

interface Shown {
  readonly at: number;
  readonly truth: TruthStatblock;
  readonly statblock: ReadStatblock;
}

function shownStatblocks(session: Session): Shown[] {
  return [...foundIn(session.book, session.shown)].flatMap(([at, statblock]) => {
    const truth = session.book.truth[at];
    return truth ? [{ at, truth, statblock }] : [];
  });
}

/** The frame a statblock was read in, without its place among those read, which is no id. */
export const readFrame = ({ id: _id, ...frame }: ReadStatblock): BoxedStatblock => boxesOf(frame);

/** A fix of a field fixed before on the same statblock takes the earlier fix back, and what it carried with it. */
const replaces = (before: BookTeaching, after: BookTeaching): boolean => (before.fixes ?? []).some((fix) => !(after.fixes ?? []).includes(fix));

function fixOn(session: Session, shown: Shown, key: string, value: FixValue, label: string, fixed: Fixed): Step | null {
  const fix: FieldFix = { statblock: readFrame(shown.statblock), key, value };
  const teaching = withFix(session.teaching, fix);
  return teaching === session.teaching ? null : { label: `${label} ${key} of ${shown.truth.name}`, teaching, about: aboutOf(session.book, fix.statblock), takenBack: replaces(session.teaching, teaching), fixed };
}

/** A drag over where the book prints a value, as Extract takes it for the field `key`: the words there. */
function printed(session: Session, shown: Shown, spots: readonly Rect[], key: string): FixValue {
  return { kind: 'region', words: dragOver(pageWords(session.lines, shown.truth.page), shown.truth.page, spots, session.labels[key]).words };
}
/** A fix that tells the truth: `shows`, it drags over where the book prints the value, which shows its place. */
const truthful = (key: string, value: FieldValue | undefined, shows = true): Fixed => ({ key, value, truthful: shows });

/** A wrong value fixed: by dragging over its words where they stand as one run, alone or with its label, else by typing it; a field the truth leaves empty said to hold nothing. */
export function fixValue(session: Session, random: Random, how: 'drag' | 'labelled' | 'typed' | 'empty'): Step | null {
  const choices = shownStatblocks(session).flatMap((shown) => {
    const keys = how === 'empty' ? Object.keys(shown.statblock.fields).filter((key) => shown.truth.values[key] === undefined) : Object.keys(shown.truth.values).filter((key) => !sameValue(shown.statblock.fields[key], shown.truth.values[key]));
    return keys.flatMap((key) => {
      const right = shown.truth.values[key];
      if (how === 'drag') return shown.truth.spots[key] ? [{ shown, key }] : [];
      if (how === 'labelled') return shown.truth.spots[key] && shown.truth.labels[key] ? [{ shown, key }] : [];
      if (how === 'typed') return typeof right === 'string' || typeof right === 'number' ? [{ shown, key }] : [];
      return [{ shown, key }];
    });
  });
  const chosen = pick(random, choices);
  if (!chosen) return null;
  const { shown, key } = chosen;
  const spot = shown.truth.spots[key] ?? [];
  const right = shown.truth.values[key];
  if (how === 'drag') return fixOn(session, shown, key, printed(session, shown, spot, key), 'dragged over the words of', truthful(key, right));
  if (how === 'labelled') return fixOn(session, shown, key, printed(session, shown, withLabel(spot, shown.truth.labels[key]), key), 'dragged over the label and the words of', truthful(key, right));
  if (how === 'typed' && (typeof right === 'string' || typeof right === 'number')) return fixOn(session, shown, key, { kind: 'typed', text: String(right) }, 'typed', truthful(key, right, false));
  return fixOn(session, shown, key, { kind: 'none' }, 'said nothing is in', truthful(key, undefined, false));
}

/** A drag over where the book prints the value, each part's middle on it: a drag elsewhere shows no place of it, though the value is the same (Challenge and Threat printing one number). */
const onSpots = (parts: readonly { readonly rect: Rect }[], spots: readonly Rect[] | undefined): boolean => parts.length > 0 && parts.every((part) => (spots ?? []).some((spot) => containsPoint(spot, ...rectCentre(part.rect))));

/** A value read right fixed by dragging over the place the importer shows for it, inside that place over its one word, or over where the book prints it. */
export function dragRight(session: Session, random: Random, where: 'shown' | 'inside' | 'printed'): Step | null {
  const drags = shownStatblocks(session).flatMap((shown) => {
    if (where === 'printed') return Object.entries(shown.truth.spots).filter(([key]) => key !== 'name' && sameValue(shown.statblock.fields[key], shown.truth.values[key])).map(([key, spot]) => ({ shown, key, value: printed(session, shown, spot, key), right: shown.truth.values[key], shows: true }));
    const found = (where === 'inside' ? dragsInside : dragsOverShown)(shown.statblock, shown.truth, session.lines, session.labels, sameValue);
    return found.map((drag) => ({ shown, key: drag.key, value: { kind: 'region', words: drag.words } as FixValue, right: drag.value, shows: onSpots(drag.parts, shown.truth.spots[drag.key]) }));
  });
  const chosen = pick(random, drags);
  const label = { shown: 'dragged over the place shown for', inside: 'dragged inside the place shown for', printed: 'dragged over where the book prints' }[where];
  return chosen ? fixOn(session, chosen.shown, chosen.key, chosen.value, label, truthful(chosen.key, chosen.right, chosen.shows)) : null;
}

/** A slip: the type dragged with the word before it, or the place shown for one text field dragged to fix another; the field fixed holds the words dragged. */
export function slip(session: Session, random: Random, how: 'word-more' | 'other-field'): Step | null {
  const choices = shownStatblocks(session).flatMap((shown) => {
    if (how === 'word-more') {
      const [size, type] = [shown.truth.spots.size?.[0], shown.truth.spots.type?.[0]];
      return size && type ? [{ shown, key: 'type', rect: [size[0], size[1], type[2], type[3]] as Rect }] : [];
    }
    return Object.entries(shown.statblock.regions ?? {}).flatMap(([from, rects]) => {
      const [first, ...rest] = rects;
      if (!TEXT_FIELDS.includes(from) || !first || rest.length > 0) return [];
      return TEXT_FIELDS.filter((key) => key !== from).map((key) => ({ shown, key, rect: first }));
    });
  });
  const chosen = pick(random, choices);
  if (!chosen) return null;
  const dragged = dragOver(pageWords(session.lines, chosen.shown.truth.page), chosen.shown.truth.page, [chosen.rect], session.labels[chosen.key]);
  if (dragged.words.length === 0) return null;
  return fixOn(session, chosen.shown, chosen.key, { kind: 'region', words: dragged.words }, how === 'word-more' ? 'dragged a word too many over' : 'dragged another field\'s words for', { key: chosen.key, value: dragged.text, truthful: false });
}

export function right(session: Session, random: Random): Step | null {
  const choices = shownStatblocks(session).flatMap((shown) => Object.keys(shown.truth.values).filter((key) => sameValue(shown.statblock.fields[key], shown.truth.values[key])).map((key) => ({ shown, key })));
  const chosen = pick(random, choices);
  return chosen ? fixOn(session, chosen.shown, chosen.key, { kind: 'right' }, '"right" on', truthful(chosen.key, chosen.shown.truth.values[chosen.key], false)) : null;
}

/** "All right" on a statblock whose every value is the truth's: every field of the template confirmed as shown. */
export function allRight(session: Session, random: Random): Step | null {
  const choices = shownStatblocks(session).filter((shown) => session.keys.every((key) => sameValue(shown.statblock.fields[key], shown.truth.values[key])));
  const chosen = pick(random, choices);
  if (!chosen) return null;
  const frame = readFrame(chosen.statblock);
  const teaching = withFixes(session.teaching, session.keys.map((key) => ({ statblock: frame, key, value: { kind: 'right' } })));
  return teaching === session.teaching ? null : { label: `"All right" on ${chosen.truth.name}`, teaching, about: chosen.at, takenBack: replaces(session.teaching, teaching), fixed: { all: true } };
}
