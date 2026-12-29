import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { isEmptyValue } from '../../../atlasModel/statblocks/values/emptyValue';
import type { BookWork } from '../../../book/bookWork';
import { oneNumber, openingNumber } from '../../../bookSchema/numberText';
import { lettersApart } from '../../../bookSchema/labelKeys';
import { keyOf } from '../../../bookSchema/printedLines';
import type { PrintedPlace } from '../../../bookSchema/schemaTypes';
import { overlapArea } from '../../../geometry/rect';
import type { Said } from '../../../ownSchema/bookCorrection';
import { roleOfKey, TOKEN_FIELDS } from '../../../ownSchema/tokenFields';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { valueAsMarkdown } from '../../../scanJob/bookText';
import { flagsOn, shownDoubts, valueAt } from '../../../scanJob/book/doubts';
import type { DraftAction } from '../../../scanJob/book/draftReducer';
import { changedKeys, sameValue } from '../../../scanJob/book/fieldChanges';
import { boxesOf } from '../../../scanJob/book/ground';
import type { StatblockFields } from '../../../scanJob/scanJobTypes';
import { insideStatblock } from './pointWords';
import { textOf } from './fieldValues';
import type { FixActions } from './useFixActions';
import type { ViewerAction } from './viewerState';

/**
 * What the user does to the statblocks of a Book read by its own print. Words said to be something on the page are taught,
 * and the statblocks set alike follow; a value typed is that statblock's alone, and so is a number typed for its token.
 */
export interface OwnActions extends FixActions {
  /** Words of the page are what `correction` says. */
  said(statblock: DraftStatblock, correction: Said): void;
}

/** A number as a token's field holds it: dice and signs stay as typed. */
const tokenValue = (text: string): FieldValue => (/^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : text.trim());

/** The values after an edit in the sheet, a token's number following the printed value it was read from. */
export function withTokenNumbers(statblock: Pick<DraftStatblock, 'fields' | 'tokenSources'>, values: StatblockFields): StatblockFields {
  const next: Record<string, FieldValue> = { ...values };
  for (const { key } of TOKEN_FIELDS) {
    const path = statblock.tokenSources?.[key];
    if (path === undefined || !sameValue(values[key], statblock.fields[key])) continue;
    const [was, now] = [valueAt(statblock.fields, path), valueAt(values, path)];
    if (sameValue(was, now)) continue;
    const [before, printed] = [was, now].map((value) => textOf(typeof value === 'object' && value !== null && 'desc' in value ? value.desc : value));
    // The line may hold other numbers behind the token's own.
    if (openingNumber(before ?? '') === openingNumber(printed ?? '')) continue;
    const number = oneNumber(printed ?? '');
    if (number === null) delete next[key];
    else next[key] = tokenValue(number);
  }
  return next;
}

const touches = (at: PrintedPlace, statblock: DraftStatblock, path: string): boolean => {
  const regions = at.page === statblock.page ? statblock.regions : statblock.regionsBeyond?.[at.page];
  return (regions?.[path] ?? []).some((rect) => at.rects.some((own) => overlapArea(own, rect) > 0));
};

/**
 * What the user changed by hand whose words the correction is about: what the page says there counts again, of a list for
 * the entries it touches alone. A number typed for the token stays until a word is said of that number itself.
 */
function editsUnder(statblock: DraftStatblock, correction: Said): DraftAction[] {
  const { id, read, fields } = statblock;
  if (correction.kind === 'role') return TOKEN_FIELDS.flatMap(({ role, key }) => (role === correction.role ? [{ type: 'resetField', id, key }] : []));
  const paths = [...new Set([statblock.regions ?? {}, ...Object.values(statblock.regionsBeyond ?? {})].flatMap((regions) => Object.keys(regions)))].filter((path) => touches(correction.at, statblock, path));
  return changedKeys(statblock).flatMap((key): DraftAction[] => {
    const own = paths.filter((path) => path === key || path.startsWith(`${key}.`));
    if (own.length === 0 || roleOfKey(key)) return [];
    const [was, now] = [read[key], fields[key]];
    if (!Array.isArray(was) || !Array.isArray(now) || was.length !== now.length) return [{ type: 'resetField', id, key }];
    const value = now.map((entry, at) => (own.includes(`${key}.${at}`) ? was[at] ?? null : entry));
    return sameValue(value, was) ? [{ type: 'resetField', id, key }] : sameValue(value, now) ? [] : [{ type: 'setField', id, key, value }];
  });
}

/** Letters to change in a name for it to be another: fewer mend one that was misread. */
const OTHER_NAME = 0.4;

/** The words read as the name, where the user typed another over them: they are something else the page prints, and are not lost. */
function wordsUnnamed({ page, regions, read, fields }: DraftStatblock, values: StatblockFields): PrintedPlace | null {
  const [printed, typed] = [read.name, values.name].map((name) => keyOf(textOf(name)));
  const rects = regions?.name;
  if (!rects || rects.length === 0 || !printed || !typed || sameValue(values.name, fields.name) || lettersApart(printed, typed, Infinity) < OTHER_NAME * Math.max(printed.length, typed.length)) return null;
  return { page, rects };
}

/** What `run` does about the statblock is one step back. */
export function inOneStep(work: BookWork, statblock: DraftStatblock, run: () => void): void {
  if (work.history) work.history.step({ page: statblock.page, statblockId: statblock.id }, run);
  else run();
}

export function ownActions(work: BookWork, dispatch: React.Dispatch<ViewerAction>): OwnActions {
  const { teacher, frames } = work;
  const edit = (action: DraftAction): void => work.book.edit(action);
  const answered = (statblock: DraftStatblock, key: string | null): void => dispatch({ type: 'answered', statblockId: statblock.id, key });
  const said = (statblock: DraftStatblock, correction: Said): void => {
    dispatch({ type: 'marked', mark: null });
    inOneStep(work, statblock, () => {
      edit({ type: 'workedOn', id: statblock.id });
      // Taught first: what it changed is told against the values the statblock shows now, those typed too.
      void teacher?.correct({ statblock: boxesOf(statblock), correction });
      for (const action of editsUnder(statblock, correction)) edit(action);
    });
  };
  const setHere = (statblock: DraftStatblock, key: string, value: FieldValue | undefined): void => {
    answered(statblock, key);
    edit({ type: 'setField', id: statblock.id, key, value });
  };
  const accept = (statblock: DraftStatblock, flags: readonly string[]): void => {
    if (flags.length > 0) edit({ type: 'acceptDoubts', id: statblock.id, flags });
  };
  const right = (statblock: DraftStatblock, key: string): void => {
    answered(statblock, key);
    accept(statblock, flagsOn(shownDoubts(statblock), key));
  };
  return {
    said,
    right,
    empty: (statblock, key) => (isEmptyValue(statblock.fields[key]) ? right(statblock, key) : setHere(statblock, key, undefined)),
    typed: (statblock, key, text) => setHere(statblock, key, valueAsMarkdown(tokenValue(text))),
    pointed: (statblock, key, pointed) => {
      const role = roleOfKey(key);
      const [first] = pointed.parts;
      if (!role || !first) return { kind: 'no-text' };
      const rects = pointed.parts.map((part) => part.rect);
      if (!insideStatblock(pointed, boxesOf(statblock).parts)) return { kind: 'outside', part: { page: first.page, rect: rects.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) }, words: pointed.words };
      answered(statblock, key);
      said(statblock, { kind: 'role', role, at: { page: first.page, rects } });
      return null;
    },
    addPart: (statblock, key, { part }) => {
      const role = roleOfKey(key);
      answered(statblock, key);
      frames?.addPart(statblock.id, part, (whole) => {
        if (role) said(whole, { kind: 'role', role, at: { page: part.page, rects: [part.rect] } });
      });
    },
    allRight: (statblock) => {
      answered(statblock, null);
      accept(statblock, shownDoubts(statblock).map((doubt) => doubt.flag));
    },
    edited: (statblock, values) => {
      const at = wordsUnnamed(statblock, values);
      inOneStep(work, statblock, () => {
        edit({ type: 'setFields', id: statblock.id, values: withTokenNumbers(statblock, values) });
        if (at) void teacher?.correct({ statblock: boxesOf(statblock), correction: { kind: 'unnamed', at } });
      });
    },
  };
}
