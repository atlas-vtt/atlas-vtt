import { isEmptyValue } from '../../../src/atlasModel/statblocks/values/emptyValue';
import { sheetTexts } from '../../../src/bookSchema/sheetWords';
import { asAtlasFile } from '../../../src/ownSchema/tokenFields';
import type { BookDraft, DraftStatblock } from '../../../src/scanJob/book/bookDraft';
import { changedKeys, sameValue } from '../../../src/scanJob/book/fieldChanges';
import { boxesOf, sameParts } from '../../../src/scanJob/book/ground';
import { keepsReading, worked } from '../../../src/scanJob/book/ownWork';
import { plain } from './walkRules';
import type { Kind } from './walkSteps';

/** What one step may change of a draft, and what it may not: each rule says what is wrong, or nothing. `on` is the statblock the step was about. */

const TOKEN = ['hp', 'ac', 'initiative'];
const FRAMING: ReadonlySet<Kind> = new Set(['boxes', 'boxesTwo', 'boxesOverWork', 'adjusts', 'addsPart', 'takesOffer', 'removesPart', 'removes']);
const VAULT: ReadonlySet<Kind> = new Set(['imports', 'importsTwice', 'undoesImport', 'editsNote', 'movesNote']);

export interface Deed {
  readonly before: BookDraft;
  readonly after: BookDraft;
  readonly kind: Kind;
  readonly on: string | null;
}

const pairsOf = ({ before, after }: Deed): (readonly [was: DraftStatblock, now: DraftStatblock | undefined])[] => before.statblocks.map((was) => [was, after.statblocks.find((each) => each.id === was.id)]);

/** What the user made of a statblock is where they left it, but on the one the step was about. */
export function workLost(deed: Deed): string | null {
  const { before, kind, on } = deed;
  if (kind === 'undoes' || kind === 'redoes') return null;
  for (const [was, now] of pairsOf(deed)) {
    if (!worked(was, before)) continue;
    if (!now) {
      if (kind === 'removes' && on === was.id) continue;
      return `${was.id}, which the user worked on, is gone`;
    }
    if (on === was.id && kind !== 'pointsAtNumber' && kind !== 'saysNone' && kind !== 'ticks') continue;
    if (plain(was.art) !== plain(now.art) && !VAULT.has(kind)) return `${was.id} lost its art`;
    if (on === was.id) continue;
    if (!was.drawn && !sameParts(boxesOf(was), boxesOf(now))) return `the frame of ${was.id} moved from ${plain(boxesOf(was).parts)} to ${plain(boxesOf(now).parts)}`;
    if (VAULT.has(kind)) continue;
    const lost = changedKeys(was).filter((key) => !sameValue(was.fields[key], now.fields[key]));
    if (lost.length > 0) return `${was.id} lost what was typed under ${lost.join()}: ${plain(lost.map((key) => [was.fields[key], now.fields[key]]))}`;
    if (kind !== 'ticksAll' && was.included !== now.included) return `the tick of ${was.id} changed`;
  }
  return null;
}

/** One the user has looked at stays as it was read when another is framed. */
export function readingLost(deed: Deed): string | null {
  if (!FRAMING.has(deed.kind)) return null;
  const lost = pairsOf(deed).find(([was, now]) => was.id !== deed.on && now && keepsReading(was, deed.before) && plain([was.read, was.fields]) !== plain([now.read, now.fields]));
  return lost ? `${lost[0].id} is read otherwise once ${String(deed.on)} was framed` : null;
}

/** What is read of a statblock just boxed stands on the page of that box, in one frame. */
export function reachesOut({ before, after, kind, on }: Deed): string | null {
  const [was, now] = [before, after].map((draft) => draft.statblocks.find((each) => each.id === on));
  if ((kind !== 'boxes' && kind !== 'boxesTwo') || !now || was) return null;
  const { parts } = boxesOf(now);
  const beyond = Object.keys(now.regionsBeyond ?? {});
  return parts.length > 1 || beyond.length > 0 ? `the box drawn for ${now.id} took ${plain(parts.slice(1))}, and words of the pages ${beyond.join()}` : null;
}

/** A number pointed at gives the others that number or none, and takes nothing. */
export function numbersLost(deed: Deed, key: string): string | null {
  for (const [was, now] of pairsOf(deed)) {
    if (was.id === deed.on || !now) continue;
    const lost = TOKEN.filter((each) => !isEmptyValue(was.fields[each]) && isEmptyValue(now.fields[each]));
    if (lost.length > 0) return `${was.id} lost its ${lost.join()}`;
    // One that stood open beside it says one number now that the other is known.
    const [tokens, lines] = [true, false].map((is) => changedKeys({ read: was.fields, fields: now.fields }).filter((each) => TOKEN.includes(each) === is));
    // Its lines may stand under other keys now: what the sheet says is the same.
    const changed = [...(tokens ?? []).filter((each) => each !== key && !isEmptyValue(was.fields[each])), ...(plain([...shownOn(deed.before, was)].sort()) === plain([...shownOn(deed.after, now)].sort()) ? [] : lines ?? [])];
    if (changed.length > 0) return `${was.id} changed under ${changed.join()} when its ${key} was pointed at`;
  }
  return null;
}

const wordsOf = (text: string): string[] => text.normalize('NFKC').toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];

/** The words of the statblock's sheet and its name, each as often as it stands there. */
function shownOn({ schema }: BookDraft, { fields, templateId }: DraftStatblock): Map<string, number> {
  const template = schema?.templates.find(({ id }) => id === templateId);
  const words = new Map<string, number>();
  for (const word of [...(template ? sheetTexts(asAtlasFile(template), fields) : []), String(fields.name ?? '')].flatMap(wordsOf)) words.set(word, (words.get(word) ?? 0) + 1);
  return words;
}

const isTable = (value: unknown): boolean => (Array.isArray(value) ? value.some((row) => Array.isArray(row)) : typeof value === 'object' && value !== null && 'rows' in value);

/** The tables marked before that the last mark does not hold whole, which it leaves as they were. */
function tablesTouched({ after }: Deed, was: DraftStatblock, now: DraftStatblock): string[] {
  const at = after.through?.at(-1)?.correction.at;
  const isInside = (key: string): boolean => (was.regions?.[key] ?? []).every(([x0, y0, x1, y1]) => at?.rects.some((rect) => (x0 + x1) / 2 >= rect[0] && (x0 + x1) / 2 <= rect[2] && (y0 + y1) / 2 >= rect[1] && (y0 + y1) / 2 <= rect[3]));
  const left = new Set(Object.values(now.fields).map(plain));
  return Object.keys(was.fields).filter((key) => isTable(was.fields[key]) && !isInside(key) && !left.has(plain(was.fields[key])));
}

/** Lines set as printed change that statblock alone, which shows every word it did, but for a label the user typed, and keeps its token's numbers. */
export function printedWrong(deed: Deed): string | null {
  const { before, after, on } = deed;
  const typed = new Set((before.through ?? []).flatMap(({ correction }) => (correction.kind === 'value' && typeof correction.label === 'string' ? wordsOf(correction.label) : [])));
  for (const [was, now] of pairsOf(deed)) {
    // One nobody worked on is part of the statblock on whose ground it starts, once that one holds work.
    if (!now) {
      if (worked(was, before)) return `${was.id} is gone`;
      continue;
    }
    if (was.id !== on) {
      if (plain([was.fields, was.doubts, was.regions]) !== plain([now.fields, now.doubts, now.regions])) return `${was.id} changed: ${plain(changedKeys({ read: was.fields, fields: now.fields }).map((key) => [key, was.fields[key], now.fields[key]]))}`;
      const [then, today] = [before, after].map((draft, at) => plain([...shownOn(draft, at === 0 ? was : now)].sort()));
      if (then !== today) return `the sheet of ${was.id} shows otherwise`;
      continue;
    }
    const lost = TOKEN.filter((key) => !sameValue(was.fields[key], now.fields[key]));
    if (lost.length > 0) return `${was.id} lost its ${lost.join()}`;
    // One the book reads otherwise by now is read anew where the word finds no place in what it was read as.
    if (changedKeys(was).length > 0 || was.otherwise) continue;
    const touched = tablesTouched(deed, was, now);
    if (touched.length > 0) return `${was.id} has another table under ${touched.join()} once other lines were marked: ${plain(touched.map((key) => was.fields[key]))}`;
    const [then, today] = [shownOn(before, was), shownOn(after, now)];
    const gone = [...then.keys()].filter((word) => !today.has(word) && !typed.has(word) && ![...today.keys()].some((each) => each.includes(word)));
    if (gone.length > 0) return `${was.id} lost the words ${gone.join()}`;
    const doubled = [...today].filter(([word, count]) => count > (then.get(word) ?? count));
    if (doubled.length > 0) return `${was.id} says twice ${doubled.map(([word]) => word).join()}`;
  }
  return null;
}
