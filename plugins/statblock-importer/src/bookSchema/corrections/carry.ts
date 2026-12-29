import { cellsOf, keyOf, textOf } from '../printedLines';
import type { Word } from '../frameWords';
import type { Draft } from '../drafts';
import { endingOf, shapeOfWords, spelledIn, upTo } from './likeness';
import { styleOfAll, wordsOf } from './markedWords';
import { isNamed, numberAt, numbersBeside, rowPlaceOf } from './numberRow';
import { enteredBy, joinedBy, namedBy, valuedBy, type MarkedValue } from './recut';

/**
 * What a correction says of the statblocks set alike. Each `carry…` looks at the statblock as it was read before the
 * correction, tells what recurs there, and gives a function that finds the same mistake in another statblock and mends
 * it from that one's own words. It gives null wherever the other does not show the same mistake beyond doubt.
 */

export type Carry = (drafts: readonly Draft[]) => Draft[] | null;

const nameOf = (drafts: readonly Draft[]): Draft | undefined => drafts.find((draft) => draft.kind === 'name');
const labelKey = (draft: Draft | undefined): string => (draft ? keyOf(draft.typed ?? textOf(draft.label)) : '');
const NEAR_THE_HEAD = 40;

/** Neighbouring words of one line in one style. */
function runsOf(words: readonly Word[]): Word[][] {
  const runs: Word[][] = [];
  for (const word of words) {
    const last = runs.at(-1);
    if (last && last.at(-1)?.line === word.line && styleOfAll(last) === styleOfAll([word])) last.push(word);
    else runs.push([word]);
  }
  return runs;
}

/** Another statblock whose name was missed in the same way: its name is what stands near its head in the style of the one marked. */
export function carryName(before: readonly Draft[], name: readonly Word[]): Carry {
  const style = styleOfAll(name);
  const wrong = styleOfAll(nameOf(before)?.value ?? []);
  return (drafts) => {
    if (style === wrong || styleOfAll(nameOf(drafts)?.value ?? []) !== wrong) return null;
    const runs = runsOf(drafts.flatMap(wordsOf).slice(0, NEAR_THE_HEAD)).filter((run) => styleOfAll(run) === style && /\p{L}{2}/u.test(textOf(run)));
    const [run] = runs;
    return run && runs.length === 1 ? namedBy(drafts, run) : null;
  };
}

/** The words from a value's first on, through the text drafts that follow its own. */
function onwards(drafts: readonly Draft[], first: Word): Word[] {
  const at = drafts.findIndex((draft) => wordsOf(draft).includes(first));
  const own = drafts[at];
  if (!own) return [];
  const words = wordsOf(own);
  const next = drafts.slice(at + 1);
  const end = next.findIndex((draft) => draft.kind !== 'text');
  return [...words.slice(words.indexOf(first)), ...next.slice(0, end < 0 ? next.length : end).flatMap(wordsOf)];
}

/** A value under a printed label: the same label in another statblock, with what follows it up to the same ending. */
function carryLabelled(before: readonly Draft[], { value, label }: MarkedValue): Carry {
  const [key, style, shape] = [keyOf(textOf(label)), styleOfAll(label), shapeOfWords(value)];
  const [first, last] = [value[0], value.at(-1)];
  if (!first || !last) return () => null;
  const ending = endingOf(onwards(before, first), last);
  const behind = (label[0]?.line === first.line && (label[0]?.x0 ?? 0) > first.x0) || (label[0]?.line ?? 0) > last.line;
  return (drafts) => {
    if (behind) return null;
    const found = spelledIn(drafts.flatMap(wordsOf), key, label.length, style);
    const [own] = found;
    const labelled = own?.at(-1);
    if (!own || !labelled || found.length > 1) return null;
    const mended = upTo(ending, onwards(drafts, labelled).slice(1));
    const already = drafts.find((draft) => draft.kind === 'value' && draft.label.length === own.length && draft.label.every((word) => own.includes(word)));
    // A list may run over more lines here than there: only other print or a mark shows where a value already read ends.
    if (already && (ending === 'line' || ending === 'comma')) return null;
    if (mended.length === 0 || shapeOfWords(mended) !== shape || (already?.value.length === mended.length && already.value.every((word) => mended.includes(word)))) return null;
    return valuedBy(drafts, { label: own, value: mended }, false);
  };
}

/** Where a value without a printed label stands: after which label, how many lines on, and which piece of that line. */
export interface Spot { readonly after: string; readonly nth: number; readonly from: number; readonly ending: Ending; readonly fromEnd: boolean; /** How many bare numbers stand apart on its line: with fewer or more there, no place says which is which. */ readonly numbers: number }
type Ending = ReturnType<typeof endingOf>;

function draftAt(drafts: readonly Draft[], after: string, nth: number): Draft | undefined {
  const at = drafts.findIndex((draft) => (after === 'name' ? draft.kind === 'name' : draft.kind !== 'name' && labelKey(draft) === after));
  const next = drafts[at + 1 + nth];
  return at >= 0 && drafts.slice(at + 1, at + 2 + nth).every((draft) => draft.kind === 'text') ? next : undefined;
}

export function spotOf(drafts: readonly Draft[], value: readonly Word[]): Spot | null {
  const at = drafts.findIndex((draft) => value[0] !== undefined && wordsOf(draft).includes(value[0]));
  const anchor = drafts.slice(0, at).findLastIndex((draft) => draft.kind === 'name' || draft.label.length > 0);
  const own = drafts[at];
  const last = value.at(-1);
  if (at < 0 || anchor < 0 || !own || !last || !value[0]) return null;
  const words = wordsOf(own);
  const pieces = piecesOf(words);
  const piece = pieces.findIndex((each) => value[0] !== undefined && each.includes(value[0]));
  return { after: drafts[anchor]?.kind === 'name' ? 'name' : labelKey(drafts[anchor]), nth: at - anchor - 1, from: piece, ending: endingOf(words, last), fromEnd: piece > 0 && last === words.at(-1), numbers: numbersBeside(drafts, value[0]) };
}

/** A line cut at its commas, and where its cells stand apart: numbers beside or under pictures have nothing else between them. */
function piecesOf(words: readonly Word[]): Word[][] {
  return cellsOf(words).flatMap((cell) => {
    const pieces: Word[][] = [[]];
    for (const word of cell) {
      pieces.at(-1)?.push(word);
      if (/[,;]$/.test(word.text)) pieces.push([]);
    }
    return pieces.filter((piece) => piece.length > 0);
  });
}

/** The piece of a line that stands at the spot in these drafts, on a line with as many numbers. */
export function pieceAt(drafts: readonly Draft[], spot: Spot): Word[] | undefined {
  const line = draftAt(drafts, spot.after, spot.nth);
  if (line?.kind !== 'text' || numbersBeside(drafts, wordsOf(line)[0]) !== spot.numbers) return undefined;
  const pieces = piecesOf(wordsOf(line));
  return spot.fromEnd ? pieces.at(-1) : pieces[spot.from];
}

function carryPlaced(before: readonly Draft[], { value, typed }: MarkedValue): Carry {
  const spot = spotOf(before, value);
  const shape = shapeOfWords(value);
  const whole = spot !== null && piecesOf(wordsOf(before.find((draft) => value[0] !== undefined && wordsOf(draft).includes(value[0])) ?? { kind: 'text', label: [], value: [], heading: null }))[spot.from]?.[0] === value[0];
  const place = rowPlaceOf(before, value);
  const said = (drafts: readonly Draft[], own: readonly Word[]): Draft[] => valuedBy(drafts, { label: [], value: own, ...(typed === undefined ? {} : { typed }) }, false);
  return (drafts) => {
    const number = place && numberAt(drafts, place);
    if (number && !isNamed(drafts, number)) return said(drafts, number);
    const piece = whole ? pieceAt(drafts, spot) : undefined;
    const own = spot && piece && (spot.ending === 'comma' || spot.fromEnd ? piece : upTo(spot.ending, piece));
    return own && shapeOfWords(own) === shape ? said(drafts, own) : null;
  };
}

export const carryValue = (before: readonly Draft[], marked: MarkedValue): Carry => (marked.typed === undefined && marked.label.length > 0 ? carryLabelled(before, marked) : carryPlaced(before, marked));

const closedBy = (words: readonly Word[]): string => /[.:]$/.exec(textOf(words))?.[0] ?? '';

/** Entries whose names are set as this one: every line that opens in that style, where the text around it is set otherwise; else the same name again. */
export function carryEntry(before: readonly Draft[], name: readonly Word[]): Carry {
  const words = before.flatMap(wordsOf);
  const next = words[words.indexOf(name.at(-1) as Word) + 1];
  const [style, close, key] = [styleOfAll(name), closedBy(name), keyOf(textOf(name))];
  const apart = next !== undefined && styleOfAll([next]) !== style;
  return (drafts) => {
    let out = [...drafts];
    let changed = false;
    for (const draft of drafts) {
      if (draft.kind !== 'text' && draft.kind !== 'entry') continue;
      const own = draft.kind === 'entry' ? draft.value : draft.value;
      own.forEach((word, at) => {
        if (at > 0 && own[at - 1]?.line === word.line) return;
        const run = apart ? upTo('style', own.slice(at)) : spelledIn(own.slice(at), key, name.length, style)[0] ?? [];
        if (run[0] !== word || styleOfAll(run) !== style || run.length > 8 || closedBy(run) !== close || !/^\p{Lu}/u.test(word.text)) return;
        out = enteredBy(out, run, false);
        changed = true;
      });
    }
    return changed ? out : null;
  };
}

/** What stands under a label, or in a style behind the same kind of draft, was cut off in the others as well. */
export function carryJoined(before: readonly Draft[], marked: ReadonlySet<Word>): Carry {
  const at = before.findIndex((draft) => marked.has(wordsOf(draft)[0] as Word));
  const [last, cut] = [before[at - 1], before[at]];
  if (!last || !cut) return () => null;
  const alike = (draft: Draft, previous: Draft | undefined): boolean => previous !== undefined && draft.sure !== true && draft.kind === cut.kind && previous.kind === last.kind && labelKey(draft) === labelKey(cut)
    && styleOfAll(wordsOf(draft)) === styleOfAll(wordsOf(cut)) && (cut.label.length > 0 || labelKey(previous) === labelKey(last) || (last.kind === 'entry' && cut.kind === 'text'));
  return (drafts) => {
    const others = drafts.filter((draft, index) => alike(draft, drafts[index - 1]));
    return others.length > 0 ? joinedBy(drafts, new Set(others.flatMap((draft) => wordsOf(draft).slice(0, 1))), false) : null;
  };
}
