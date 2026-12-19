import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { FitTemplate } from '../../src/scanJob/templateFit';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { sameValue } from './sameValue';
import { loadTemplate } from './scoreFields';
import { folderTemplates } from './textReading';
import { FAILURES, frameOf, matchFrames, type Failure, type Matching } from './unknownMatch';
import { onCovered, UNKNOWN_TEMPLATES, type UnknownBook, type UnknownStatblock } from './unknownTruth';

/**
 * What one reading of a book no profile knows gives the user, against the outside truth: the
 * statblocks the user wants that its frames find, framed whole and named right, and their values.
 * A value counts as right only on a statblock found, so fields of statblocks not found are wrong;
 * the name is one of the values. A frame on no statblock is junk and is charged as a statblock with
 * every value wrong (a fixed count of values the suite sets, so a book without statblocks
 * is charged too), so finding more is not bought with junk. A frame on a look-alike costs nothing.
 * Where the truth covers only some pages, a frame wholly off them is not shown to the scoring at all.
 */

export interface ReadScore {
  /** Statblocks the user wants, and of them: found, framed whole, named right. */
  truths: number;
  found: number;
  whole: number;
  names: number;
  /** Values the truth gives (names included), those found and right, and those of found statblocks. */
  fields: number;
  right: number;
  foundFields: number;
  /** Values of found statblocks read wrong with no doubt on them: they reach a note unchecked. */
  wrongNoDoubt: number;
  /** Values read on found statblocks into a field their truth holds empty (`emptyKeys`): each is one more value the user must take out. */
  overfilled: number;
  /** Values on found statblocks a fix brought (read otherwise than before the first fix) that differ from the truth's value (`carriedWrong`); 0 outside the fix curve. */
  carriedWrong: number;
  frames: number;
  junk: number;
  lookAlikes: number;
  /** What junk is charged, in values. */
  junkFields: number;
  failures: Record<Failure, number>;
  /** Per key: values wrong on found statblocks. */
  misses: Record<string, number>;
  /** Each statblock wrong, and each wrong value of a found one, as a line for the report (book text: never committed). */
  notes: string[];
  /** Each value read into an empty field, as a line for the fix report. */
  overfilledNotes: string[];
  /** Each wrong value a fix brought, as a line for the fix report. */
  carriedWrongNotes: string[];
}

export function emptyReadScore(): ReadScore {
  return { truths: 0, found: 0, whole: 0, names: 0, fields: 0, right: 0, foundFields: 0, wrongNoDoubt: 0, overfilled: 0, carriedWrong: 0, frames: 0, junk: 0, lookAlikes: 0, junkFields: 0, failures: Object.fromEntries(FAILURES.map((kind) => [kind, 0])) as Record<Failure, number>, misses: {}, notes: [], overfilledNotes: [], carriedWrongNotes: [] };
}

export function addReadScore(into: ReadScore, from: ReadScore): void {
  for (const key of ['truths', 'found', 'whole', 'names', 'fields', 'right', 'foundFields', 'wrongNoDoubt', 'overfilled', 'carriedWrong', 'frames', 'junk', 'lookAlikes', 'junkFields'] as const) into[key] += from[key];
  for (const kind of FAILURES) into.failures[kind] += from.failures[kind];
  for (const [key, count] of Object.entries(from.misses)) into.misses[key] = (into.misses[key] ?? 0) + count;
}

/** The share of all values right, junk charged: the number a step is judged by. */
export function fieldShare(score: ReadScore): number {
  const all = score.fields + score.junkFields;
  return all > 0 ? score.right / all : 0;
}

/** The share of all values right, junk charged and every value read into an empty field charged as one more wrong: the fix curve's number, where a value spread to a statblock that prints none is a loss. */
export function fixShare(score: ReadScore): number {
  const all = score.fields + score.junkFields + score.overfilled;
  return all > 0 ? score.right / all : 0;
}

/**
 * The keys a wanted statblock's truth holds empty: those it lacks that another wanted statblock of the
 * book holds (one template keys them all). A truth leaves a field out where nothing is printed, and
 * also where its maker did not score what is printed, which the truth brief has them name in the
 * statblock's notes; so a statblock whose notes say something it prints went unscored holds none
 * empty, and a key the book-level notes leave unscored (`UnknownBook.unscoredKeys`) is empty on none.
 * The fix curve's simulated user takes the same keys for read where the truth holds none
 * (`unknownFixUser`), so what the user empties is what the score charges.
 */
export function emptyKeys(book: UnknownBook): ReadonlyMap<string, ReadonlySet<string>> {
  const truths = book.statblocks.filter((truth) => truth.optional === null);
  const scored = new Set(truths.flatMap(keysOf));
  return new Map(truths.map((truth) => {
    const holds = new Set(keysOf(truth));
    return [truth.id, new Set(truth.unscored ? [] : [...scored].filter((key) => !holds.has(key) && !book.unscoredKeys.has(key)))];
  }));
}

const filled = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);

/** The keys a statblock's truth scores: its name and every value it holds. */
export function keysOf(truth: UnknownStatblock): string[] {
  return ['name', ...Object.keys(truth.fields), ...Object.keys(truth.anyOf)];
}

export function valuesOf(truths: readonly UnknownStatblock[]): number {
  return truths.reduce((sum, truth) => sum + (truth.optional === null ? keysOf(truth).length : 0), 0);
}

export function accepted(truth: UnknownStatblock, key: string): readonly unknown[] {
  if (key === 'name') return truth.names;
  return truth.anyOf[key] ?? [truth.fields[key]];
}

function doubted(statblock: ReadStatblock, key: string): boolean {
  return statblock.doubts.some((doubt) => doubt.paths.some((path) => path === key || path.startsWith(`${key}.`)));
}

let extraTemplates: readonly FitTemplate[] | null = null;

/** A corpus or built-in template, else one of this suite's own user templates, by id. */
export function templateOf(id: string): StatblockTemplate | null {
  extraTemplates ??= folderTemplates(UNKNOWN_TEMPLATES).filter((template) => !template.builtIn);
  return loadTemplate(id) ?? extraTemplates.find((template) => template.id === id)?.template ?? null;
}

/** A reading paired with the truth: the statblocks the scoring sees, which of them find which statblock, and whether a value is right. */
export interface ReadMatch {
  readonly statblocks: readonly ReadStatblock[];
  readonly matching: Matching;
  readonly right: (truth: UnknownStatblock, statblock: ReadStatblock, key: string) => boolean;
}

/** Values are compared as the corpus compares them (`sameValue`), by the type the truth's template gives the key. */
export function matchRead(read: readonly ReadStatblock[], book: UnknownBook): ReadMatch {
  const template = templateOf(book.template);
  const statblocks = read.filter((statblock) => onCovered(book, frameOf(statblock).parts));
  const typeOf = (key: string): Parameters<typeof sameValue>[2] => (key === 'name' ? 'text' : template?.fields.find((field) => field.key === key)?.type ?? 'text');
  const right = (truth: UnknownStatblock, statblock: ReadStatblock, key: string): boolean => accepted(truth, key).some((value) => sameValue(value, statblock.fields[key], typeOf(key), key));
  const unread = (frame: number): boolean => Object.keys(statblocks[frame]?.fields ?? {}).length === 0;
  const matching = matchFrames(statblocks.map(frameOf), book.statblocks, (at, frame) => {
    const truth = book.statblocks[at];
    const statblock = statblocks[frame];
    return unread(frame) || (truth !== undefined && statblock !== undefined && right(truth, statblock, 'name'));
  });
  return { statblocks, matching, right };
}

/** `meanValues` is what one junk frame is charged. */
export function scoreRead(read: readonly ReadStatblock[], book: UnknownBook, meanValues: number): ReadScore {
  const { statblocks, matching, right } = matchRead(read, book);
  const { statblocks: truths } = book;
  const frames = statblocks.map(frameOf);
  const unread = (frame: number): boolean => Object.keys(statblocks[frame]?.fields ?? {}).length === 0;
  const failuresOf = (at: number): Failure[] => {
    const frame = matching.found.get(at);
    return [...(matching.failures.get(at) ?? []), ...(frame !== undefined && unread(frame) ? ['unread' as const] : [])];
  };
  const score = emptyReadScore();
  const empties = emptyKeys(book);
  score.frames = frames.length;
  score.junk = matching.junk.length;
  score.lookAlikes = matching.lookAlikes;
  score.junkFields = score.junk * meanValues;
  score.whole = matching.whole.size;
  for (const at of truths.keys()) {
    const failures = failuresOf(at);
    if (failures.length === 0) continue;
    for (const kind of failures) score.failures[kind]++;
    const truth = truths[at];
    const frame = matching.found.get(at);
    const name = frame === undefined ? '' : ` (read as ${JSON.stringify(statblocks[frame]?.fields.name ?? null)})`;
    if (truth) score.notes.push(`${truth.id} ${truth.names[0] ?? ''}: ${failures.join(', ')}${failures.includes('name') ? name : ''}`);
  }
  truths.forEach((truth, at) => {
    if (truth.optional !== null) return;
    const keys = keysOf(truth);
    score.truths++;
    score.fields += keys.length;
    const frame = matching.found.get(at);
    const statblock = frame === undefined ? undefined : statblocks[frame];
    if (!statblock) return;
    score.found++;
    score.foundFields += keys.length;
    for (const key of keys) {
      if (right(truth, statblock, key)) {
        score.right++;
        if (key === 'name') score.names++;
        continue;
      }
      score.misses[key] = (score.misses[key] ?? 0) + 1;
      if (key !== 'name') score.notes.push(`${truth.id} ${truth.names[0] ?? ''} ${key}: ${JSON.stringify(statblock.fields[key] ?? null).slice(0, 90)}`);
      if (statblock.fields[key] !== undefined && !doubted(statblock, key)) score.wrongNoDoubt++;
    }
    for (const key of empties.get(truth.id) ?? []) {
      if (!filled(statblock.fields[key])) continue;
      score.overfilled++;
      score.overfilledNotes.push(`${truth.id} ${truth.names[0] ?? ''} ${key}: ${JSON.stringify(statblock.fields[key]).slice(0, 90)}`);
    }
  });
  return score;
}

const frameKey = (statblock: ReadStatblock): string => JSON.stringify(frameOf(statblock).parts);

/**
 * The wrong values fixes brought: on each found statblock, a value the truth holds that is read now,
 * not as the truth gives it, and otherwise than the same frame read before the first fix (`before`).
 * A fix's own value counts as well as one a learner carried, so the baseline that sets each fix's own
 * value alone counts the values the simulated user itself set wrong.
 */
export function carriedWrong(read: readonly ReadStatblock[], before: readonly ReadStatblock[], book: UnknownBook): { count: number; notes: string[] } {
  const { statblocks, matching, right } = matchRead(read, book);
  const earlier = new Map(before.map((statblock) => [frameKey(statblock), statblock]));
  const notes: string[] = [];
  for (const [at, frame] of matching.found) {
    const truth = book.statblocks[at];
    const statblock = statblocks[frame];
    if (!truth || truth.optional !== null || !statblock) continue;
    const was = earlier.get(frameKey(statblock));
    for (const key of keysOf(truth)) {
      const value = statblock.fields[key];
      if (!filled(value) || right(truth, statblock, key) || JSON.stringify(value) === JSON.stringify(was?.fields[key])) continue;
      notes.push(`${truth.id} ${truth.names[0] ?? ''} ${key}: ${JSON.stringify(value).slice(0, 90)} (before: ${JSON.stringify(was?.fields[key] ?? null).slice(0, 60)})`);
    }
  }
  return { count: notes.length, notes };
}
