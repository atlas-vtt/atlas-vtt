import { useMemo } from 'react';
import type { FieldValue, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import type { DraftAction } from '../../../scanJob/book/draftReducer';
import { flagsOn, shownDoubts } from '../../../scanJob/book/doubts';
import { changedKeys } from '../../../scanJob/book/fieldChanges';
import { boxesOf } from '../../../scanJob/book/ground';
import type { StatblockFields } from '../../../scanJob/scanJobTypes';
import type { BookWork } from '../../../book/bookWork';
import type { FieldFix, FixValue } from '../../../textReader/teach/fixes/fixTypes';
import { valueAsMarkdown } from '../../../scanJob/bookText';
import { typedRead, typedValue } from '../../../textReader/teach/fixes/fixedValues';
import { useBookWork, useOwnPrint, useTeaches } from '../useExtraction';
import { useBookView } from './BookContext';
import { inOneStep, ownActions, type OwnActions } from './ownActions';
import { insideStatblock, withoutLabel, type Pointed } from './pointWords';
import { templateFields } from './useTemplateFields';
import type { FollowUp } from './viewerState';

/**
 * What the user does to check and fix a statblock's values, as the book takes it. A value typed is that statblock's
 * alone. One pointed at on the page of a book that is taught, or found right, is taught (`BookTeacher`), so it may reach
 * every statblock of the kind. A pointing the page cannot settle by itself (no text there, words outside the statblock,
 * words that read badly) asks on the value's card.
 */

/** How the words a drag took fit the value: none taken, outside the statblock, unfit for the field, or fit. */
export type PointFit = 'no-text' | 'outside' | 'bad-text' | 'fits';

export function pointFit(pointed: Pointed, statblock: Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'>, field: TemplateField | undefined): PointFit {
  if (pointed.words.length === 0) return 'no-text';
  if (!insideStatblock(pointed, boxesOf(statblock).parts)) return 'outside';
  if (field && field.type !== 'entries' && typedRead(field, pointed.text).misfit !== undefined) return 'bad-text';
  return 'fits';
}

export interface FixActions {
  right(statblock: DraftStatblock, key: string): void;
  empty(statblock: DraftStatblock, key: string): void;
  /** The value typed, which is this statblock's alone; words of the page that fit no field teach nothing either. */
  typed(statblock: DraftStatblock, key: string, text: string): void;
  /**
   * Words taken on the page; what it could not settle comes back as the card's follow-up.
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
  const { dispatch } = useBookView();
  const teaches = useTeaches();
  const own = useOwnActions();
  return useMemo((): FixActions => {
    if (own) return own;
    const teacher = teaches ? work.teacher : null;
    const fix = (statblock: DraftStatblock, key: string, value: FixValue): FieldFix => ({ statblock: boxesOf(statblock), key, value });
    const edit = (action: DraftAction): void => work.book.edit(action);
    /** A value typed or taken away is that statblock's alone; on a book that is not taught, where no fix is anything else, the line says so. */
    const setHere = (statblock: DraftStatblock, key: string, value: FieldValue | undefined): void => {
      answered(statblock, key);
      edit({ type: 'setField', id: statblock.id, key, value });
      if (!teacher) dispatch({ type: 'fixedHere', statblockId: statblock.id, key });
    };
    /** Words typed on the card or taken on the page, as the statblock holds them. */
    const typedHere = (statblock: DraftStatblock, key: string, text: string): FieldValue => valueAsMarkdown(typedValue(fieldOf(work, statblock, key), text) ?? text);
    /** Every answer, by any path, of a value or of every value (`null`): the screen's subject goes with it (`subject.ts`). */
    const answered = (statblock: DraftStatblock, key: string | null): void => dispatch({ type: 'answered', statblockId: statblock.id, key });
    const actions: FixActions = {
      right: (statblock, key) => {
        answered(statblock, key);
        const flags = flagsOn(shownDoubts(statblock), key);
        inOneStep(work, statblock, () => {
          void teacher?.fix(fix(statblock, key, { kind: 'right' }));
          if (flags.length > 0) edit({ type: 'acceptDoubts', id: statblock.id, flags });
        });
      },
      empty: (statblock, key) => setHere(statblock, key, undefined),
      typed: (statblock, key, text) => setHere(statblock, key, typedHere(statblock, key, text)),
      pointed: (statblock, key, taken) => {
        const field = fieldOf(work, statblock, key);
        const pointed = withoutLabel(taken, taken.parts[0]?.page ?? statblock.page, field?.label);
        const fit = pointFit(pointed, statblock, field);
        if (fit === 'no-text') return { kind: 'no-text' };
        const [first] = pointed.parts;
        if (fit === 'outside' && first) return { kind: 'outside', part: { page: first.page, rect: pointed.parts.reduce((box, part) => [Math.min(box[0], part.rect[0]), Math.min(box[1], part.rect[1]), Math.max(box[2], part.rect[2]), Math.max(box[3], part.rect[3])] as const, first.rect) }, words: pointed.words };
        if (fit === 'bad-text') return { kind: 'bad-text', text: pointed.text };
        if (!teacher) {
          setHere(statblock, key, typedHere(statblock, key, pointed.text));
          return null;
        }
        answered(statblock, key);
        inOneStep(work, statblock, () => {
          // Taught first: what it changed is told against the values the statblock shows now, those typed too.
          void teacher.fix(fix(statblock, key, { kind: 'region', words: pointed.words }));
          // A step over the scan reader's reading may not find the statblock: it takes the words as they were pointed at.
          if (work.teachesOverScan) edit({ type: 'setField', id: statblock.id, key, value: typedHere(statblock, key, pointed.text) });
          else {
            edit({ type: 'workedOn', id: statblock.id });
            edit({ type: 'resetField', id: statblock.id, key });
          }
        });
        return null;
      },
      addPart: (statblock, key, followUp) => {
        answered(statblock, key);
        if (teacher) work.frames?.addPart(statblock.id, followUp.part, (whole) => void teacher.fix(fix(whole, key, { kind: 'region', words: followUp.words })));
      },
      allRight: (statblock) => {
        answered(statblock, null);
        const keys = templateFields(statblock, work.store.getState().template, work.store.getState().kindTemplates).map((field) => field.key);
        const flags = shownDoubts(statblock).map((doubt) => doubt.flag);
        inOneStep(work, statblock, () => {
          void teacher?.fixAll(keys.map((key) => fix(statblock, key, { kind: 'right' })));
          if (flags.length > 0) edit({ type: 'acceptDoubts', id: statblock.id, flags });
        });
      },
      edited: (statblock, values) => {
        edit({ type: 'setFields', id: statblock.id, values });
        for (const key of changedKeys({ read: statblock.fields, fields: values })) answered(statblock, key);
      },
    };
    return actions;
  }, [work, teaches, dispatch, own]);
}
