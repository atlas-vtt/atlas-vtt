import React from 'react';
import { ListChecks, X } from 'lucide-react';
import type { SchemaCorrection } from '../../../bookSchema/schemaTypes';
import { t, type MessageKey } from '../../../i18n';
import type { NumberedRole } from '../../../ownSchema/tokenFields';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { statblockAt } from '../../../scanJob/book/ground';
import { statblockName } from '../../../scanJob/scanJobTypes';
import type { BoxedStatblock } from '../../../textReader/teach/boxes/boxTypes';
import type { FieldFix } from '../../../textReader/teach/fixes/fixTypes';
import { Dialog } from '../../common/Dialog';
import { Button, LabelTooltip } from '../../common/primitives';
import { useExtraction, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';
import { TOKEN_LABELS } from './TokenLine';
import { templateFields } from './useTemplateFields';

/** The fixes the user made, as a list names them: confirmations are no fixes. */
export function listedFixes(fixes: readonly FieldFix[]): FieldFix[] {
  return fixes.filter((fix) => fix.value.kind !== 'right');
}

/** One thing taught, with the way to take it out. */
interface Taught {
  readonly key: string;
  readonly label: string;
  /** Its statblock is no longer found. */
  readonly lost: boolean;
  readonly remove: () => void;
}

const SAID: Readonly<Record<SchemaCorrection['kind'], MessageKey>> = { name: 'mark.name', value: 'mark.value', entry: 'mark.entry', joined: 'mark.joined', printed: 'mark.printed', role: 'token.title', typed: 'mark.value' };
const saidWord = (correction: SchemaCorrection): string => t(correction.kind === 'role' ? TOKEN_LABELS[correction.role as NumberedRole] : SAID[correction.kind]);

/** The fixes taught the book, or for a book read by its own print what the user said of its words. */
function useTaught(): readonly Taught[] {
  const { teacher } = useExtraction();
  const draft = useDraft();
  const fixes = listedFixes(useExtractionState((state) => state.teach.fixes));
  const corrections = useExtractionState((state) => state.teach.corrections);
  const book = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const row = (at: number, frame: BoxedStatblock, field: (statblock: DraftStatblock | null) => string, remove: () => void): Taught => {
    const statblock = statblockAt(draft.statblocks, frame);
    const name = statblock ? statblockName(statblock) ?? t('scan.unnamed') : t('fix.lost');
    return { key: `${at}`, label: t('fix.row', { field: field(statblock), name, page: (frame.parts[0]?.page ?? 0) + 1 }), lost: statblock === null, remove };
  };
  if (draft.schema) return corrections.map((each, at) => row(at, each.statblock, () => saidWord(each.correction), () => void teacher?.uncorrect(each)));
  return fixes.map((fix, at) => row(at, fix.statblock, (statblock) => templateFields(statblock, book, kinds).find((each) => each.key === fix.key)?.label ?? fix.key, () => void teacher?.unfix((each) => each === fix)));
}

/**
 * Every fix or correction taught the book, one row each (what, statblock, page) with a way to take it out of the teaching;
 * one whose statblock the reading no longer finds says so, and acts again once a statblock pairs with it.
 */
export function FixesDialog({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const taught = useTaught();
  const remove = t('fix.remove');
  return (
    <Dialog open={open} className="asi-book-fixes-dialog" title={t('fix.listTitle')} icon={ListChecks} onClose={onClose}>
      {taught.length === 0 ? <p className="asi-dialog__message asi-muted">{t('fix.none')}</p> : (
        <ul className="asi-book-fixes">
          {taught.map((each) => (
            <li key={each.key} className="asi-book-fixes__row" data-lost={each.lost || undefined}>
              <span className="asi-book-fixes__label">{each.label}</span>
              <LabelTooltip label={remove}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={remove}
                  onClick={(event) => {
                    // The row goes with its button: the dialog keeps the focus, so Escape still closes the dialog and not the book.
                    event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
                    each.remove();
                  }}
                >
                  <X aria-hidden />
                </Button>
              </LabelTooltip>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
