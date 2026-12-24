import type { FieldKey, FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { norm } from '../../../detect/textNorm';
import type { SpanId } from '../../../pipeline/analysisTypes';
import type { FieldCandidate, RecordResult } from '../../fill/fillTypes';

/**
 * The one gate every value a rule taught by a fix carries passes before it is written into another statblock: it is
 * read from that statblock's own words, the field's kind takes it, it is the field fixed, and it takes no words out of
 * another field's value. Where the field held a value, it may only be replaced where the last fix of the field put it
 * at another place than the one that value was read from, or the value did not fit the field, and only emptied where it
 * did not fit and its place no longer reads the field. Another field gives up words only where it had run on into the carried value, its label printed inside
 * it ("Fire Gear Reed Spear, Net (1)" giving up "Gear Reed Spear, Net (1)"). Whatever does not pass is left as read
 * before the fixes. Pure.
 */

/** A value as a statblock shows it: its printed words, and the spans they were read from. */
export interface Shown {
  readonly text: string;
  readonly sources: readonly SpanId[];
}

/**
 * A value a fix carries: `undefined` where it empties the field; `fits`: the field's kind takes it; `misnamed`: the label
 * it stands under names another field, or a label the book prints stands inside it, so it runs over another value.
 */
export interface Carried extends Shown {
  readonly value: FieldValue | undefined;
  readonly fits: boolean;
  readonly misnamed: boolean;
}

/** What the statblock held in the field before: whether it fit the field, and whether the last fix of the field put it at another place than the one it was read from. */
export interface Held {
  readonly fits: boolean;
  readonly unbound: boolean;
}

/** At most this many words name a field inside another's value. */
const LABEL_WORDS = 4;

/** A text's words, lower case, without the marks between them. */
const words = (text: string): string => norm(text).toLowerCase().replace(/[^\p{L}\p{N}/+\-\u2212]+/gu, ' ').trim();

/**
 * The carried words and another value's are the same words: one printed among the other's and read from its spans (a
 * value read from no span, by its words alone). A carried value inside another one takes its words; one holding
 * another runs over it.
 */
function takenFrom(carried: Shown, other: Shown): boolean {
  const [mine, theirs] = [words(carried.text), words(other.text)];
  if (mine === '' || theirs === '' || (!` ${theirs} `.includes(` ${mine} `) && !` ${mine} `.includes(` ${theirs} `))) return false;
  return carried.sources.length === 0 || carried.sources.some((span) => other.sources.includes(span));
}

export function mayCarry(carried: Carried, held: Held | null, others: readonly Shown[]): boolean {
  // Rules that still read the field where a value stood but read nothing of this statblock's text leave it as it was.
  if (carried.value === undefined) return held !== null && !held.fits && held.unbound;
  if (!carried.fits || carried.misnamed || (held !== null && held.fits && !held.unbound)) return false;
  return !others.some((other) => takenFrom(carried, other));
}

/** `before` gives up exactly a label and the carried value it had run on into, and keeps the rest as `after`. */
export function gaveUp(before: Shown, after: Shown | null, carried: Shown): boolean {
  const [was, now, value] = [words(before.text), after ? words(after.text) : '', words(carried.text)];
  if (value === '' || was === now) return false;
  const rest = now === '' ? null : was.startsWith(`${now} `) ? was.slice(now.length) : null;
  if (rest === null) return false;
  const label = rest.trim().endsWith(value) ? rest.trim().slice(0, -value.length).trim() : null;
  return label !== null && label !== '' && /^[\p{L}' ]+$/u.test(label) && label.split(/\s+/).length <= LABEL_WORDS;
}

/** What a record shows of a candidate: its printed words and spans. */
export function shownOf(candidate: FieldCandidate | undefined): Shown | null {
  if (!candidate || candidate.value === undefined) return null;
  return { text: typeof candidate.value === 'string' ? candidate.value : candidate.sourceText, sources: candidate.sources };
}

/**
 * How the fixes carry to one record: the fields their rules carry to its kind, whether a value read before was read
 * from a place they unbound, and whether one read now stands under a label that names another field.
 */
export interface RuleCarry {
  readonly keys: ReadonlySet<FieldKey>;
  readonly unbound: (key: FieldKey, held: FieldCandidate) => boolean;
  readonly misnamed: (key: FieldKey, read: FieldCandidate) => boolean;
}

const sameValue = (a: FieldCandidate | undefined, b: FieldCandidate | undefined): boolean => JSON.stringify(a?.value ?? null) === JSON.stringify(b?.value ?? null);
const fitting = (candidate: FieldCandidate): boolean => candidate.status !== 'misfit';

/**
 * The record as the fixes' rules may show it: read as before them (`before`), with each carried field as they read it
 * (`after`) where it passes the gate, and each other field as they read it where it gave up only a carried value.
 */
export function gatedResult(before: RecordResult, after: RecordResult, carry: RuleCarry): RecordResult {
  const changed = [...new Set([...Object.keys(before.fields), ...Object.keys(after.fields)])].filter((key) => !sameValue(before.fields[key], after.fields[key]));
  const carried = changed.filter((key) => carry.keys.has(key));
  const others = changed.filter((key) => !carry.keys.has(key));
  /** The carried fields another field gave its run-on words up to. */
  const givenTo = (key: FieldKey): FieldKey[] => {
    const [was, now] = [shownOf(before.fields[key]), shownOf(after.fields[key])];
    return was === null ? [] : carried.filter((into) => {
      const value = shownOf(after.fields[into]);
      return value !== null && gaveUp(was, now, value);
    });
  };
  const giving = new Map(others.map((key) => [key, givenTo(key)] as const).filter(([, into]) => into.length > 0));
  const fields: Record<FieldKey, FieldCandidate | undefined> = { ...before.fields };
  for (const key of giving.keys()) fields[key] = after.fields[key];
  const shownBeside = (key: FieldKey): Shown[] => Object.entries(fields).flatMap(([other, candidate]) => (other === key ? [] : shownOf(candidate) ?? []));
  const passed = new Set(carried.filter((key) => {
    const [held, now] = [before.fields[key], after.fields[key]];
    const value = shownOf(now);
    const holding = held?.value !== undefined ? { fits: fitting(held), unbound: carry.unbound(key, held) } : null;
    return mayCarry({ value: now?.value, text: value?.text ?? '', sources: value?.sources ?? [], fits: now ? fitting(now) : true, misnamed: now ? carry.misnamed(key, now) : false }, holding, shownBeside(key));
  }));
  for (const key of passed) fields[key] = after.fields[key];
  for (const [key, into] of giving) if (!into.some((each) => passed.has(each))) fields[key] = before.fields[key];
  // A value the fixes' rules read as before keeps how it was read, its doubt with it: a fix claims nothing it did not change.
  const unchanged = Object.fromEntries(Object.entries(before.fields).filter(([key]) => !changed.includes(key)));
  if (passed.size === carried.length && others.every((key) => giving.has(key) && fields[key] === after.fields[key])) return { ...after, fields: { ...after.fields, ...unchanged } };
  return { ...before, fields: Object.fromEntries(Object.entries(fields).flatMap(([key, candidate]) => (candidate ? [[key, candidate]] : []))) };
}
