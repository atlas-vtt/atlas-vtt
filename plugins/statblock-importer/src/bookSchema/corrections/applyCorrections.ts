import { textOf } from '../printedLines';
import type { Row, Word } from '../frameWords';
import { openingNumber } from '../numberText';
import type { Draft } from '../drafts';
import type { FrameCorrection, SchemaCorrection } from '../schemaTypes';
import { printedBy } from './asPrinted';
import { carryEntry, carryJoined, carryName, carryValue, type Carry } from './carry';
import { markedBy, wordsOf } from './markedWords';
import { enteredBy, joinedBy, namedBy, valuedBy, type MarkedValue } from './recut';

/**
 * The user's corrections on the drafts of a kind's statblocks. The statblock a correction was made on obeys it to the
 * letter; the ones set alike follow it where they show the same mistake, and never against a correction of their own.
 */

export interface Corrected {
  readonly drafts: readonly (readonly Draft[])[];
  /** Per correction, the statblocks it changed. */
  readonly changed: readonly (readonly number[])[];
}

interface Step { readonly own: (drafts: readonly Draft[]) => Draft[]; readonly carry: (before: readonly Draft[]) => Carry }

function stepOf(correction: SchemaCorrection, drafts: readonly Draft[], rows: readonly Row[]): Step | null {
  if (correction.kind === 'typed' || !correction.at) return null;
  const { at } = correction;
  const words = markedBy(drafts, at);
  const [first] = words;
  if (!first) return null;
  const valued = (marked: MarkedValue): Step => ({ own: (own) => valuedBy(own, marked, true), carry: (before) => carryValue(before, marked) });
  switch (correction.kind) {
    case 'printed': return { own: (own) => printedBy(own, rows, at), carry: () => () => null };
    // The number a token takes is a value of its own; where a value opens with it, or it stands in a line as printed, nothing is cut anew.
    case 'role': return drafts.some((draft) => wordsOf(draft).includes(first) && (draft.printed === true || opensWith(draft, words))) ? null : valued({ value: words, label: labelBeside(drafts, words) });
    case 'name': return { own: (own) => namedBy(own, words), carry: (before) => carryName(before, words) };
    case 'entry': return { own: (own) => enteredBy(own, words, true), carry: (before) => carryEntry(before, words) };
    case 'joined': return { own: (own) => joinedBy(cutAt(own, words), new Set(words), true), carry: (before) => carryJoined(before, new Set(words)) };
    case 'value': {
      const { label } = correction;
      const said = typeof label === 'string' ? [] : markedBy(drafts, label);
      return valued({ value: words.filter((word) => !said.includes(word)), label: said, ...(typeof label === 'string' ? { typed: label } : {}) });
    }
  }
}

/** The number a token would take from the draft is the one meant: it is among these words, or they have none, as its label. */
function opensWith(draft: Draft, words: readonly Word[]): boolean {
  const isNumber = (word: Word): boolean => /\d/.test(word.text);
  const number = draft.value.find(isNumber);
  return openingNumber(textOf(draft.value)) !== null && number !== undefined && (words.includes(number) || !words.some(isNumber));
}

/** The words on the value's line that name it: those before it back to the last number or mark, else those behind it ("6 HP"). */
function labelBeside(drafts: readonly Draft[], value: readonly Word[]): Word[] {
  const line = drafts.flatMap(wordsOf).filter((word) => word.page === value[0]?.page && word.line === value[0].line);
  const [from, to] = [line.indexOf(value[0] as Word), line.indexOf(value.at(-1) as Word)];
  const letters = (words: readonly Word[]): number => {
    const end = words.findIndex((word) => !/^\p{L}\D*$/u.test(word.text) || /[,;.]$/.test(word.text));
    return end < 0 ? words.length : end;
  };
  const before = line.slice(0, from).reverse();
  const named = before.slice(0, letters(before)).reverse();
  return named.length > 0 ? named : line.slice(to + 1, to + 1 + letters(line.slice(to + 1)));
}

/** Marked words inside a draft that is not theirs alone stand by themselves first, so only they are joined. */
function cutAt(drafts: readonly Draft[], words: readonly Word[]): Draft[] {
  return drafts.flatMap((draft): Draft[] => {
    const own = wordsOf(draft);
    const first = own.findIndex((word) => words.includes(word));
    if (first <= 0) return [draft];
    return [{ ...draft, value: draft.value.filter((word) => !own.slice(first).includes(word)) }, { kind: 'text', label: [], value: own.slice(first), heading: draft.heading }];
  });
}

/** `rows` are the statblocks' lines as printed. */
export function corrected(given: readonly (readonly Draft[])[], rows: readonly (readonly Row[])[], corrections: readonly FrameCorrection[]): Corrected {
  const drafts = given.map((own) => [...own]);
  // Words the user has spoken of are not touched by what was said of another statblock.
  const spoken = new Map<number, Set<Word>>();
  for (const { frame, correction } of corrections) {
    if (correction.kind === 'typed' || !correction.at) continue;
    const own = given[frame] ?? [];
    const label = correction.kind === 'value' && typeof correction.label !== 'string' ? markedBy(own, correction.label) : [];
    spoken.set(frame, new Set([...(spoken.get(frame) ?? []), ...markedBy(own, correction.at), ...label]));
  }
  const untouched = (frame: number, after: readonly Draft[]): boolean => {
    const words = spoken.get(frame);
    if (!words) return true;
    const homeOf = (own: readonly Draft[], word: Word): Draft | undefined => own.find((draft) => wordsOf(draft).includes(word));
    return [...words].every((word) => homeOf(drafts[frame] ?? [], word) === homeOf(after, word));
  };
  const byCarry = new Set<Draft>();
  const changed = corrections.map(({ frame, correction }): number[] => {
    const before = drafts[frame];
    const step = before && stepOf(correction, before, rows[frame] ?? []);
    if (!step) return [];
    // Said of what another correction brought here, or would have brought: the two statblocks differ, so this one speaks for itself alone.
    const differs = before.some((draft) => byCarry.has(draft) && wordsOf(draft).some((word) => spoken.get(frame)?.has(word)));
    const carry = differs ? (): null => null : step.carry(before);
    drafts[frame] = step.own(before);
    const carried = drafts.flatMap((own, at) => {
      const after = at === frame ? null : carry(own);
      if (!after) return [];
      const kept = untouched(at, after);
      for (const draft of kept ? after : own) if (!(kept ? own : after).includes(draft)) byCarry.add(draft);
      if (kept) drafts[at] = after;
      return kept ? [at] : [];
    });
    return [frame, ...carried].sort((a, b) => a - b);
  });
  return { drafts, changed };
}
