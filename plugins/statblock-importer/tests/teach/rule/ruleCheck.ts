import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { boxesOf } from '../../../src/scanJob/book/teachMerge';
import type { ReadStatblock } from '../../../src/scanJob/scanJobTypes';
import type { BoxedStatblock } from '../../../src/textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../../src/textReader/teach/boxes/recordParts';
import type { InventedBook, TruthKind } from './inventedBooks';

/**
 * The rule an answer, a box or a fix keeps, checked on one step from the readings before and after it, in exact terms:
 * a value of a statblock the step was not about stays as it was or goes from what the book does not print to exactly
 * what it prints (the same words in the same order, the same sign, the shape the template wants), and nothing else; no
 * statblock found before is lost unless the step was about it, and none is read twice; in the statblock a fix is about,
 * the field fixed holds what the user meant and every other field changes only as another statblock's may; what the
 * fresh reading got right stays right while nothing taught is about that statblock; a statblock of a kind the layout
 * passes over is found only while something taught is about a statblock of that kind; and a truthful fix of a field the
 * book promises to carry (`InventedBook.promised`) leaves every other statblock of its kind read holding what it prints
 * there. A read statblock is the one of the truth it shares the most ground with.
 */

/** Read statblocks share at least this much ground with the truth's box to be found. */
const FOUND = 0.4;

/** A value as compared: keys of a map in their order, everything else as it is. */
function stable(value: FieldValue | undefined): string {
  return JSON.stringify(value ?? null, (_key, each: unknown) => (each && typeof each === 'object' && !Array.isArray(each) ? Object.fromEntries(Object.entries(each).sort(([a], [b]) => a.localeCompare(b))) : each));
}

/** Two values alike: the same words in the same order, numbers as numbers with their sign, lists and maps of the same shape. */
export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  return stable(a) === stable(b);
}

/** The truth statblock (by index) each frame shares the most ground with, at least `FOUND`; `null` for none. */
function bestOf(book: InventedBook, frames: readonly BoxedStatblock[]): { readonly best: number | null; readonly most: number }[] {
  return frames.map((frame) => {
    let best: number | null = null;
    let most = FOUND;
    book.truth.forEach((truth, at) => {
      const overlap = statblockOverlap(frame, { parts: [{ page: truth.page, rect: truth.box }] });
      if (overlap >= most) [best, most] = [at, overlap];
    });
    return { best, most };
  });
}

/** The truth's statblock (by index) each frame reads as, `null` for none; one frame per truth statblock, the closest. */
export function pairs(book: InventedBook, frames: readonly BoxedStatblock[]): (number | null)[] {
  const scored = bestOf(book, frames);
  return scored.map(({ best, most }, at) => (best !== null && scored.every((other, before) => other.best !== best || other.most < most || (other.most === most && before >= at)) ? best : null));
}

/** The truth statblock (by index) a frame is about: the one it shares the most ground with, if any. */
export function aboutOf(book: InventedBook, frame: BoxedStatblock): number | null {
  return pairs(book, [frame])[0] ?? null;
}

/** Each truth statblock found in the reading, by index, and what was read of it. */
export function foundIn(book: InventedBook, statblocks: readonly ReadStatblock[]): Map<number, ReadStatblock> {
  const paired = pairs(book, statblocks.map(boxesOf));
  const found = new Map<number, ReadStatblock>();
  paired.forEach((truth, at) => {
    const statblock = statblocks[at];
    if (truth !== null && statblock) found.set(truth, statblock);
  });
  return found;
}

/** The truth statblocks the reading frames more than once. */
export function readTwice(book: InventedBook, statblocks: readonly ReadStatblock[]): number[] {
  const counts = new Map<number, number>();
  for (const { best } of bestOf(book, statblocks.map(boxesOf))) if (best !== null) counts.set(best, (counts.get(best) ?? 0) + 1);
  return [...counts].flatMap(([at, count]) => (count > 1 ? [at] : []));
}

/** The values of `after` that changed from `before` otherwise than to the truth, as sentences; `skip` is left out. */
export function changedWrongly(truth: Readonly<Record<string, FieldValue>>, before: ReadStatblock['fields'], after: ReadStatblock['fields'], skip?: string): string[] {
  const keys = [...new Set([...Object.keys(truth), ...Object.keys(before), ...Object.keys(after)])].filter((key) => key !== skip);
  return keys.flatMap((key) => {
    const [was, now, right] = [before[key], after[key], truth[key]];
    if (sameValue(was, now) || (!sameValue(was, right) && sameValue(now, right))) return [];
    return [`${key}: ${JSON.stringify(was)} -> ${JSON.stringify(now)} (the book prints ${JSON.stringify(right)})`];
  });
}

/** The values of `now` that the fresh reading had right and `now` has not. */
export function lostRight(truth: Readonly<Record<string, FieldValue>>, fresh: ReadStatblock['fields'], now: ReadStatblock['fields']): string[] {
  const keys = [...new Set([...Object.keys(truth), ...Object.keys(fresh)])];
  return keys.flatMap((key) => (sameValue(fresh[key], truth[key]) && !sameValue(now[key], truth[key]) ? [`${key}: ${JSON.stringify(fresh[key])} -> ${JSON.stringify(now[key])}`] : []));
}

export interface Reading {
  readonly found: ReadonlyMap<number, ReadStatblock>;
  /** The truth statblocks framed more than once. */
  readonly twice: readonly number[];
}

/** What a step that fixes values says: the field and what the user meant it to hold (`undefined`: nothing), and whether a drag showed the place the book prints it; or every field confirmed as shown. */
export type Fixed = { readonly key: string; readonly value: FieldValue | undefined; readonly truthful: boolean } | { readonly all: true };

export interface StepFacts {
  readonly book: InventedBook;
  readonly fresh: Reading;
  readonly before: Reading;
  readonly after: Reading;
  /** The truth statblock the step was about; `null` for none (a frame around no statblock). */
  readonly about: number | null;
  /** The step took something back: what it undoes may have helped the others; it is held to a fresh teaching of what remains instead (`ruleRun`). */
  readonly takenBack: boolean;
  /** The truth statblocks what is still taught after the step is about. */
  readonly taught: ReadonlySet<number>;
  /** The fix the step adds. */
  readonly fixed?: Fixed;
  /** Per truth statblock, the fields a fix still taught sets on it. */
  readonly fixedOn: ReadonlyMap<number, ReadonlySet<string>>;
}

/** The fix's own statblock: the field fixed holds what the user meant, every other changes only to the truth. */
function ownBroken({ book, before, after, about, fixed }: StepFacts, named: (at: number) => string): string[] {
  if (!fixed || about === null) return [];
  const [was, now] = [before.found.get(about), after.found.get(about)];
  if (!now) return [`the fix lost ${named(about)}`];
  const key = 'key' in fixed ? fixed.key : undefined;
  const own = key !== undefined && 'value' in fixed && !sameValue(now.fields[key], fixed.value) ? [`the fix set ${key} of ${named(about)} to ${JSON.stringify(now.fields[key])}, not ${JSON.stringify(fixed.value)}`] : [];
  const others = was ? changedWrongly(book.truth[about]?.values ?? {}, was.fields, now.fields, key).map((change) => `the fix of ${key ?? 'every field'} changed ${named(about)}'s ${change}`) : [];
  return [...own, ...others];
}

/** The statblock was read as the book prints it but for `key`: a reading a rule can be learnt from, and carried to. */
function readButFor(book: InventedBook, reading: Reading, at: number, key: string): boolean {
  const [truth, read] = [book.truth[at]?.values ?? {}, reading.found.get(at)?.fields];
  return read !== undefined && Object.keys(truth).every((each) => each === key || sameValue(read[each], truth[each]));
}

/** A truthful fix of a promised field, on a statblock read as printed but for it: every other such statblock of its kind holds what the book prints there. */
function carryBroken({ book, before, after, about, fixed, fixedOn }: StepFacts, named: (at: number) => string): string[] {
  if (!fixed || !('key' in fixed) || !fixed.truthful || about === null || !readButFor(book, before, about, fixed.key)) return [];
  const kind = book.truth[about]?.kind;
  if (!kind || !book.promised.get(kind)?.has(fixed.key)) return [];
  return [...after.found].flatMap(([at, statblock]) => {
    const truth = book.truth[at];
    const right = truth?.values[fixed.key];
    if (at === about || truth?.kind !== kind || right === undefined || fixedOn.get(at)?.has(fixed.key) || !readButFor(book, before, at, fixed.key) || sameValue(statblock.fields[fixed.key], right)) return [];
    return [`the fix of ${fixed.key} of ${named(about)} did not carry to ${named(at)}: ${JSON.stringify(statblock.fields[fixed.key])}, the book prints ${JSON.stringify(right)}`];
  });
}

export function ruleBroken(facts: StepFacts): string[] {
  const { book, fresh, before, after, about, takenBack, taught } = facts;
  const named = (at: number): string => `${book.truth[at]?.name ?? at}`;
  const broken: string[] = [...ownBroken(facts, named), ...carryBroken(facts, named), ...after.twice.map((at) => `read ${named(at)} twice`)];
  for (const [at, was] of before.found) {
    if (at === about || takenBack) continue;
    const now = after.found.get(at);
    if (!now) broken.push(`lost ${named(at)}, found before the step`);
    else for (const change of changedWrongly(book.truth[at]?.values ?? {}, was.fields, now.fields)) broken.push(`${named(at)} changed: ${change}`);
  }
  for (const [at, first] of fresh.found) {
    if (taught.has(at)) continue;
    const now = after.found.get(at);
    if (!now) broken.push(`lost ${named(at)}, found in the fresh reading`);
    else for (const lost of lostRight(book.truth[at]?.values ?? {}, first.fields, now.fields)) broken.push(`${named(at)} lost what the fresh reading had right: ${lost}`);
  }
  const taughtKinds = new Set<TruthKind>([...taught].flatMap((at) => book.truth[at]?.kind ?? []));
  for (const at of after.found.keys()) {
    const kind = book.truth[at]?.kind;
    if (kind && book.skipped.has(kind) && !taughtKinds.has(kind)) broken.push(`found ${named(at)} of a kind the layout passes over, which nothing taught is about`);
  }
  return [...new Set(broken)];
}

/** The values a fresh reading by a layout that comes with the importer reads otherwise than its own kind of statblock prints them, but those only a fix can teach it. */
export function freshWrong(book: InventedBook, fresh: Reading): string[] {
  if (book.spec.layout !== 'shipped') return [];
  const missed = book.truth.flatMap((truth, at) => (truth.kind === 'a' && !fresh.found.has(at) ? [`the fresh reading misses ${truth.name}`] : []));
  const twice = fresh.twice.map((at) => `the fresh reading reads ${book.truth[at]?.name ?? at} twice`);
  const taughtOnly = book.taughtOnly.get('a') ?? new Set<string>();
  return [...missed, ...twice, ...[...fresh.found].flatMap(([at, statblock]) => {
    const truth = book.truth[at];
    if (truth?.kind !== 'a') return [];
    const keys = [...new Set([...Object.keys(truth.values), ...Object.keys(statblock.fields)])].filter((key) => !taughtOnly.has(key));
    return keys.flatMap((key) => (sameValue(statblock.fields[key], truth.values[key]) ? [] : [`the fresh reading has ${key} of ${truth.name} as ${JSON.stringify(statblock.fields[key])}, the book prints ${JSON.stringify(truth.values[key])}`]));
  })];
}
