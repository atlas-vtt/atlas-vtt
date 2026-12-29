import { useMemo } from 'react';
import type { FieldValue, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import type { DraftAction } from '../../../scanJob/book/draftReducer';
import { flagsOn, shownDoubts } from '../../../scanJob/book/doubts';
import { sameValue } from '../../../scanJob/book/fieldChanges';
import { boxesOf } from '../../../scanJob/book/ground';
import type { StatblockFields } from '../../../scanJob/scanJobTypes';
import type { BookWork } from '../../../book/bookWork';
import type { FieldFix, FixValue } from '../../../textReader/teach/fixes/fixTypes';
import { typedRead, typedValue } from '../../../textReader/teach/fixes/fixedValues';
import { useBookWork, useOwnPrint, useTeaches } from '../useExtraction';
import { useBookView } from './BookContext';
import { ownActions, type OwnActions } from './ownActions';
import { insideStatblock, onlyPlace, withoutLabel, type Pointed } from './pointWords';
import { templateFields } from './useTemplateFields';
import type { FollowUp } from './viewerState';

/**
 * What the user does to check and fix a statblock's values, as the book takes it. On a book with
 * text each is taught (`BookTeacher`), so a fix may reach every statblock of the kind; on a book of
 * scanned pages it changes that one value. A pointing the page cannot settle by itself (no text
 * there, words outside the statblock, words that read badly) asks on the value's card.
 */

/** How the words a drag took fit the value: none taken, outside the statblock, unfit for the field, or fit. */
export type PointFit = 'no-text' | 'outside' | 'bad-text' | 'fits';

export function pointFit(pointed: Pointed, statblock: Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'>, field: TemplateField | undefined): PointFit {
  if (pointed.words.length === 0) return 'no-text';
  if (!insideStatblock(pointed, boxesOf(statblock).parts)) return 'outside';
  if (field && field.type !== 'entries' && typedRead(field, pointed.text).misfit !== undefined) return 'bad-text';
  return 'fits';
}

/**
 * The fix a value changed in the sheet teaches: a value cleared holds nothing; text standing exactly once among the
 * statblock's own words is the place it was printed; other text is typed. A value of another shape teaches nothing.
 */
export function editedFix(statblock: DraftStatblock, key: string, value: FieldValue | undefined, place: (text: string) => Pointed | null): FixValue | null {
  if (value === undefined || value === '') return { kind: 'none' };
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  const found = place(text);
  return found ? { kind: 'region', words: found.words } : { kind: 'typed', text };
}

export interface FixActions {
  right(statblock: DraftStatblock, key: string): void;
  empty(statblock: DraftStatblock, key: string): void;
  typed(statblock: DraftStatblock, key: string, text: string): void;
  /**
   * Words taken on the page; what it could not settle comes back as the card's follow-up. Words unfit for the field teach
   * no rule and set nothing: the value typed over them on the card is the fix (`typed`).
   */
  pointed(statblock: DraftStatblock, key: string, pointed: Pointed): FollowUp | null;
  /** The words taken outside the statblock become a part of it, then its value. */
  addPart(statblock: DraftStatblock, key: string, followUp: Extract<FollowUp, { kind: 'outside' }>): void;
  /** Every value of the statblock as it shows them, empty ones empty. */
  allRight(statblock: DraftStatblock): void;
  /** Every value after an edit in the sheet. */
  edited(statblock: DraftStatblock, values: StatblockFields): void;
}

function fieldOf(work: BookWork, statblock: DraftStatblock, key: string): TemplateField | undefined {
  const { template, kindTemplates } = work.store.getState();
  return templateFields(statblock, template, kindTemplates).find((field) => field.key === key);
}

/** What the user does to the values of a Book read by its own print; `null` for any other. */
export function useOwnActions(): OwnActions | null {
  const work = useBookWork();
  const { dispatch } = useBookView();
  const own = useOwnPrint();
  return useMemo(() => (own ? ownActions(work, dispatch) : null), [work, dispatch, own]);
}

export function useFixActions(): FixActions {
  const work = useBookWork();
  const { words, dispatch } = useBookView();
  const teaches = useTeaches();
  const own = useOwnActions();
  return useMemo((): FixActions => {
    if (own) return own;
    const teacher = teaches ? work.teacher : null;
    const fix = (statblock: DraftStatblock, key: string, value: FixValue): FieldFix => ({ statblock: boxesOf(statblock), key, value });
    const edit = (action: DraftAction): void => work.book.edit(action);
    const setValue = (statblock: DraftStatblock, key: string, value: FieldValue | undefined): void => {
      if (value === undefined) {
        const { [key]: _gone, ...rest } = statblock.fields;
        edit({ type: 'setFields', id: statblock.id, values: rest });
      } else edit({ type: 'setField', id: statblock.id, key, value });
    };
    /** On a book of scanned pages nothing teaches yet: a fix sets that value only, and the line says so. */
    const setHere = (statblock: DraftStatblock, key: string, value: FieldValue | undefined): void => {
      setValue(statblock, key, value);
      dispatch({ type: 'fixedHere', statblockId: statblock.id, key });
    };
    /** Teaching over the scan reader's reading keeps its statblocks, which a step may not find: the fix sets its own value too. */
    const teach = (statblock: DraftStatblock, key: string, value: FixValue, own: () => FieldValue | undefined): void => {
      if (!teacher) return;
      work.history?.step({ page: statblock.page, statblockId: statblock.id }, () => {
        edit({ type: 'workedOn', id: statblock.id });
        void teacher.fix(fix(statblock, key, value), work.teachesOverScan ? () => setValue(statblock, key, own()) : undefined);
      });
    };
    const typedHere = (statblock: DraftStatblock, key: string, text: string): FieldValue => typedValue(fieldOf(work, statblock, key), text) ?? text;
    const inOneStep = (statblock: DraftStatblock, run: () => void): void => {
      if (work.history) work.history.step({ page: statblock.page, statblockId: statblock.id }, run);
      else run();
    };
    /** Every answer, by any path, of a value or of every value (`null`): the screen's subject goes with it (`subject.ts`). */
    const answered = (statblock: DraftStatblock, key: string | null): void => dispatch({ type: 'answered', statblockId: statblock.id, key });
    const actions: FixActions = {
      right: (statblock, key) => {
        answered(statblock, key);
        const flags = flagsOn(shownDoubts(statblock), key);
        inOneStep(statblock, () => {
          void teacher?.fix(fix(statblock, key, { kind: 'right' }));
          if (flags.length > 0) edit({ type: 'acceptDoubts', id: statblock.id, flags });
        });
      },
      empty: (statblock, key) => {
        answered(statblock, key);
        if (teacher) teach(statblock, key, { kind: 'none' }, () => undefined);
        else setHere(statblock, key, undefined);
      },
      typed: (statblock, key, text) => {
        answered(statblock, key);
        if (teacher) teach(statblock, key, { kind: 'typed', text }, () => typedHere(statblock, key, text));
        else setHere(statblock, key, typedHere(statblock, key, text));
      },
      pointed: (statblock, key, taken) => {
        const field = fieldOf(work, statblock, key);
        const pointed = withoutLabel(taken, taken.parts[0]?.page ?? statblock.page, field?.label);
        const fit = pointFit(pointed, statblock, field);
        if (fit === 'no-text') return { kind: 'no-text' };
        const [first] = pointed.parts;
        if (fit === 'outside' && first) return { kind: 'outside', part: { page: first.page, rect: pointed.parts.reduce((box, part) => [Math.min(box[0], part.rect[0]), Math.min(box[1], part.rect[1]), Math.max(box[2], part.rect[2]), Math.max(box[3], part.rect[3])] as const, first.rect) }, words: pointed.words };
        if (fit === 'bad-text') return { kind: 'bad-text', text: pointed.text };
        answered(statblock, key);
        if (teacher) teach(statblock, key, { kind: 'region', words: pointed.words }, () => typedHere(statblock, key, pointed.text));
        else setHere(statblock, key, typedHere(statblock, key, pointed.text));
        return null;
      },
      addPart: (statblock, key, followUp) => {
        answered(statblock, key);
        if (teacher) work.frames?.addPartWith(statblock.id, followUp.part, key, { kind: 'region', words: followUp.words });
      },
      allRight: (statblock) => {
        answered(statblock, null);
        const keys = templateFields(statblock, work.store.getState().template, work.store.getState().kindTemplates).map((field) => field.key);
        const flags = shownDoubts(statblock).map((doubt) => doubt.flag);
        inOneStep(statblock, () => {
          void teacher?.fixAll(keys.map((key) => fix(statblock, key, { kind: 'right' })));
          if (flags.length > 0) edit({ type: 'acceptDoubts', id: statblock.id, flags });
        });
      },
      edited: (statblock, values) => {
        edit({ type: 'setFields', id: statblock.id, values });
        const keys = [...new Set([...Object.keys(statblock.fields), ...Object.keys(values)])].filter((key) => !sameValue(values[key], statblock.fields[key]));
        for (const key of keys) answered(statblock, key);
        if (!teacher || keys.length === 0) return;
        // The words are looked up first; what they teach still belongs to the edit just made, one step back with it.
        void words.of(statblock.page).then((page) => work.history?.quietly(() => {
          for (const key of keys) {
            const value = editedFix(statblock, key, values[key], (text) => onlyPlace(page, statblock.page, boxesOf(statblock).parts, text));
            if (value) void teacher.fix(fix(statblock, key, value));
          }
        }));
      },
    };
    return actions;
  }, [work, teaches, words, dispatch, own]);
}
