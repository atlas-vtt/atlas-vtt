import React from 'react';
import { ListChecks, X } from 'lucide-react';
import { t } from '../../../i18n';
import { statblockAt } from '../../../scanJob/book/teachMerge';
import { statblockName } from '../../../scanJob/scanJobTypes';
import type { FieldFix } from '../../../textReader/teach/fixes/fixTypes';
import { Dialog } from '../../common/Dialog';
import { Button, LabelTooltip } from '../../common/primitives';
import { useExtraction, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';
import { templateFields } from './useTemplateFields';

/** The fixes the user made, as a list names them: confirmations are no fixes. */
export function listedFixes(fixes: readonly FieldFix[]): FieldFix[] {
  return fixes.filter((fix) => fix.value.kind !== 'right');
}

/**
 * Every fix taught the book, one row each (field, statblock, page) with a way to take it out of the teaching; a fix
 * whose statblock the reading no longer finds says so, and acts again once a statblock pairs with it.
 */
export function FixesDialog({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const { teacher } = useExtraction();
  const draft = useDraft();
  const fixes = listedFixes(useExtractionState((state) => state.teach.fixes));
  const book = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const remove = t('fix.remove');
  return (
    <Dialog open={open} className="asi-book-fixes-dialog" title={t('fix.listTitle')} icon={ListChecks} onClose={onClose}>
      {fixes.length === 0 ? <p className="asi-dialog__message asi-muted">{t('fix.none')}</p> : (
        <ul className="asi-book-fixes">
          {fixes.map((fix, at) => {
            const statblock = statblockAt(draft.statblocks, fix.statblock);
            const field = templateFields(statblock, book, kinds).find((each) => each.key === fix.key)?.label ?? fix.key;
            const name = statblock ? statblockName(statblock) ?? t('scan.unnamed') : t('fix.lost');
            return (
              <li key={`${fix.key}-${at}`} className="asi-book-fixes__row" data-lost={statblock ? undefined : true}>
                <span className="asi-book-fixes__label">{t('fix.row', { field, name, page: (fix.statblock.parts[0]?.page ?? 0) + 1 })}</span>
                <LabelTooltip label={remove}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={remove}
                    onClick={(event) => {
                      // The row goes with its button: the dialog keeps the focus, so Escape still closes the dialog and not the book.
                      event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
                      void teacher?.unfix((each) => each === fix);
                    }}
                  >
                    <X aria-hidden />
                  </Button>
                </LabelTooltip>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
